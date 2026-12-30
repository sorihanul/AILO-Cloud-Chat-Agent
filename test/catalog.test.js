const test=require('node:test')
const assert=require('node:assert/strict')
const cca=require('../cca')
const connect=require('../cloud-agent')
const Fake=require('./drive-fake')

async function setup(pageSize=1000) {
  const io=new Fake(pageSize),folder=io.mkdir('root','private'),project='문헌'
  const run=r=>cca({folder,allowWrite:true,...r},io)
  const a=await run({op:'init',layout:'partitioned',data:{name:'모래',role:'검증'}})
  const p=await run({op:'create',project,guard:a.guard,data:{goal:'분석'}})
  assert.equal(p.index.status,'built')
  const dir=io.find(folder,'CCA1.history.p.문헌').id
  const create=(task,extra={})=>run({op:'create',project,task,guard:p.guard,
    data:{goal:'자료 검토',status:'active',next:'표 확인',...extra}})
  const browse=(opts={})=>run({op:'browse',project,...opts})
  const update=(op,opts={})=>run({op,project,guard:p.guard,...opts})
  return {io,folder,project,run,a,p,dir,create,browse,update}
}

test('directions from query and AILO stay candidates until a pinned source boot',async()=>{
  const {run,project,create,browse}=await setup()
  await create('음악',{goal:'첼로 잔향 분석',pending:'확인'})
  await create('자료',{goal:'기타'})
  const view=await browse({query:'첼로의 잔향 작업 찾아줘',ailo:true})
  assert.deepEqual(view.tasks.items,['음악'])
  assert.equal(view.authority,false)
  assert.equal(view.tasks.verification,'index-only')
  assert.match(view.ailo,/Memory.candidates/)
  const target=view.selection.candidates[0]
  const source=await run({op:'boot',project,...target})
  assert.equal(source.task.goal,'첼로 잔향 분석')
  const saved=await run({op:'save',project,task:target.task,guard:source.guard,data:{next:'변경'}})
  assert.equal(saved.index.status,'updated')
  await assert.rejects(run({op:'boot',project,...target}),/STALE_CANDIDATE/)
  await assert.rejects(browse({query:'첼로의 잔향 작업 찾아줘',cursor:view.tasks.cursor}),/INDEX_PAGE_CHANGED/)
})

test('recent, active, pending, experience, archive and recovery retain distinct states',async()=>{
  const {run,create,project,browse,update}=await setup(2)
  const a=await create('가',{status:'blocked',failure:'측정 실패',correction:'재측정'})
  await create('나',{status:'done'})
  await create('다',{status:'cancelled'})
  await create('라',{status:'open',pending:'대기'})
  for (const op of [null,'compact','reindex']){
    if(op) assert.equal((await update(op)).index.count,4)
    for(const [view,names] of [['active',['가','라']],['pending',['가','라']],
      ['experience',['가']],['archived',['나','다']],['recent',['가','나','다','라']]]) {
      const r=await browse({view})
      assert.deepEqual(r.tasks.items.sort(),names)
      assert.equal(r.tasks.total,names.length)
    }
  }
  const b=await run({op:'save',project,task:'가',guard:a.guard,data:{status:'done'},unset:['failure','correction']})
  assert.deepEqual((await browse({view:'experience'})).tasks.items,[])
  await run({op:'restore',project,task:'가',guard:b.guard,revision:1})
  assert.deepEqual((await browse({view:'experience'})).tasks.items,['가'])
  assert.equal((await browse({query:'재측정'})).tasks.candidates[0].rev,3)
})

test('repeated and unrelated changes merge without duplicate rows or stale pages',async()=>{
  const {run,create,project,browse,update,io}=await setup()
  for(let i=0;i<25;i++) await create('w'+i)
  await update('reindex')
  const old=await browse()
  const chosen=old.tasks.items[0]
  const state=await run({op:'boot',project,task:chosen})
  await run({op:'save',project,task:chosen,guard:state.guard,data:{status:'done'}})
  await Promise.all([create('new1'),create('new2')])
  const names=[]
  let cursor
  for(let i=0;i<30;i+=10){
    const v=await browse({offset:i,cursor})
    names.push(...v.tasks.items)
    cursor=v.tasks.cursor
  }
  assert.equal(names.length,27)
  assert.equal(new Set(names).size,27)
  io.stats.reads=[]
  const c=await update('compact')
  assert.equal(c.index.count,27)
  assert(!io.stats.reads.some(id=>io.files.get(id).title.startsWith('CCA1.live.p.문헌.t.')))
  assert.equal((await browse({view:'active'})).tasks.total,26)
  await assert.rejects(browse({cursor}),/INDEX_PAGE_CHANGED/)
})
test('an interrupted source update does not advertise the unconfirmed head',async()=>{
  const {run,create,project,browse,io}=await setup()
  const a=await create('x')
  const move=io.move
  io.move=()=>{throw Error('INTERRUPT')}
  await assert.rejects(run({op:'save',project,task:'x',guard:a.guard,data:{next:'rev2'}}),/INTERRUPT/)
  assert.equal((await browse()).tasks.candidates[0].rev,1)
  await assert.rejects(run({op:'boot',project,task:'x'}),/CONFLICT/)
  io.move=move
  const plan=await run({op:'recovery',project,task:'x'})
  const fixed=await run({op:'repair',project,task:'x',guard:plan.guard})
  assert.equal(fixed.index.status,'updated')
  assert.equal((await browse()).tasks.candidates[0].rev,2)
})
test('metadata damage is isolated and reindex repairs only the derived store',async()=>{
  const {io,dir,create,project,run,browse,update}=await setup()
  const a=await create('x')
  io.find(dir,'CCA3.base.').raw+=' '
  await assert.rejects(browse(),/INDEX_CORRUPT/)
  const cold=await run({op:'boot',project})
  assert.equal(cold.tasks,null)
  assert.equal(cold.index.status,'rebuild-required')
  const old=await run({op:'boot',project,task:'x',guard:a.guard})
  assert.deepEqual((await run({op:'boot',project,scan:true})).tasks.items,['x'])
  const all=await update('reindex')
  assert.equal(all.index.count,1)
  assert.deepEqual((await browse()).tasks.items,['x'])
  assert.deepEqual((await run({op:'boot',project,task:'x'})).task,old.task)
})
test('index upload failure leaves a confirmed task, never a false save failure',async()=>{
  const {run,create,project,io,browse,update}=await setup()
  const a=await create('x')
  const prev=(await browse()).tasks.candidates[0]
  const upload=io.upload
  io.upload=function(d,t,b){
    if(t.startsWith('CCA3.change.')) throw Error('NETWORK')
    return upload.call(this,d,t,b)
  }
  const saved=await run({op:'save',project,task:'x',guard:a.guard,data:{next:'new'}})
  assert.equal(saved.confirmed,true)
  assert.equal(saved.index.status,'rebuild-required')
  await assert.rejects(run({op:'boot',project,task:'x',expectedHash:prev.hash}),/STALE_CANDIDATE/)
  io.upload=upload
  await update('reindex')
  assert.equal((await browse()).tasks.candidates[0].hash,saved.guard.task)
})
test('legacy split folders can be scanned read-only, then indexed explicitly',async()=>{
  const {io,dir,project,create,browse,run,update}=await setup()
  await create('x')
  const before=io.stats.uploads
  // Simulate a folder with no derived records.
  io.children.set(dir,new Set())
  await assert.rejects(browse(),/INDEX_NOT_BUILT/)
  const result=await run({op:'boot',project})
  assert.deepEqual(result.tasks.items,['x'])
  assert.equal(result.index.status,'source-scan')
  await assert.rejects(update('reindex',{allowWrite:false}),/WRITE_NOT_ENABLED/)
  assert.equal(io.stats.uploads,before)
  await update('reindex')
  assert.deepEqual((await browse()).tasks.items,['x'])
})
test('interrupted publication retains old and new heads, then safely rebuilds',async()=>{
  const {io,dir,project,create,browse,run,update}=await setup()
  const a=await create('가')
  const move=io.move
  io.move=()=>{throw Error('CUT')}
  await assert.rejects(update('compact'),/CUT/)
  io.move=move
  assert.equal([...io.children.get(dir)].filter(id=>io.files.get(id).title.startsWith('CCA3.base.')).length,2)
  await assert.rejects(browse(),/INDEX_REBUILD_REQUIRED/)
  assert.equal((await run({op:'boot',project,task:'가',guard:a.guard})).task.rev,1)
  await update('reindex')
  assert.deepEqual((await browse()).tasks.items,['가'])
})
test('foreign project, invalid paging, stale owner and bad state are rejected',async()=>{
  const {io,run,project,create,browse,update,a,p}=await setup()
  await create('x')
  const other=await run({op:'create',project:'없음',guard:a.guard,data:{goal:'test'}})
  assert.equal((await run({op:'boot',project:'없음'})).tasks.total,0)
  await assert.rejects(update('compact',{guard:other.guard}),/STALE_CONTEXT/)
  await assert.rejects(browse({offset:-1}),/BAD_OFFSET/)
  await assert.rejects(browse({maxPages:0}),/BAD_PAGE_LIMIT/)
  await assert.rejects(browse({view:'invalid'}),/BAD_VIEW/)
  await assert.rejects(run({op:'browse'}),/PROJECT_REQUIRED/)
  await assert.rejects(run({op:'boot',project,task:'x',expectedHash:'bad'}),/BAD_EXPECTATION/)
  await run({op:'save',project,guard:p.guard,data:{goal:'new goal'}})
  await assert.rejects(update('reindex'),/STALE_CONTEXT/)
  io.writable=false
  await assert.rejects(update('compact'),/WRITE_NOT_ENABLED/)
})
test('search budget exhaustion never means no matches',async()=>{
  const {create,browse}=await setup()
  for(let i=0;i<5;i++) await create('w'+i)
  const r=await browse({query:'unrelated',maxPages:2})
  assert.equal(r.tasks.partial,true)
  assert.equal(r.tasks.total,null)
  assert.equal(r.tasks.blocksRead,2)
})
test('discard rebuild if a different client writes while blocks are staged',async()=>{
  const {io,create,browse,update}=await setup()
  await create('old')
  const upload=io.upload
  let raced=false
  io.upload=async function(d,t,b){
    if(!raced && t.startsWith('CCA3.block.')) {raced=true; await create('concurrent')}
    return upload.call(this,d,t,b)
  }
  await assert.rejects(update('reindex'),/REBUILD_STALE/)
  assert.deepEqual((await browse()).tasks.items.sort(),['concurrent','old'])
})
test('single-file read path handles the derived memory tree with the real host shim',async()=>{
  const {folder,io,project,create,update}=await setup()
  await create('검증',{goal:'음향 분석'})
  await update('reindex')
  const read=connect(io.connector(),'https://drive.google.com/open?id='+folder)
  const v=await read({op:'browse',project,query:'음향'})
  assert.deepEqual(v.tasks.items,['검증'])
  assert.equal(v.authority,false)
})

test('recall handles an unknown project, limits fan-out and pins all three levels',async()=>{
  const {run,project,create,a,p,io,dir}=await setup()
  await create('원본',{goal:'첼로 잔향'})
  for(const other of ['테스트a','테스트b','테스트c'])
    await run({op:'create',project:other,guard:a.guard,data:{goal:'new'}})
  const r=await run({op:'recall',query:'첼로 잔향',ailo:true})
  assert.equal(r.partial,true)
  assert.equal(r.coverage.length,3)
  assert.equal(r.nextProjectOffset,3)
  assert.equal(r.candidates[0].project,project)
  assert.equal((await run(r.candidates[0].open)).task.goal,'첼로 잔향')
  assert.match(r.ailo,/Memory.candidates/)
  const q=await run({op:'recall',projectOffset:3})
  assert.equal(q.coverage.length,1)
  assert.equal(q.nextProjectOffset,null)
  await run({op:'save',project,guard:p.guard,data:{goal:'changed'}})
  await assert.rejects(run(r.candidates[0].open),/STALE_CONTEXT/)
  io.find(dir,'CCA3.base.').raw+=' '
  const v=await run({op:'recall',maxProjects:4})
  assert.equal(v.coverage.filter(x=>x.status==='indexed').length,3)
  assert.equal(v.partial,true)
  await assert.rejects(run({op:'recall',maxProjects:100}),/BAD_PROJECT_PAGE/)
})
test('a missing or corrupt page cannot become a fabricated empty result',async()=>{
  const {io,dir,create,browse,run,project,update}=await setup()
  await create('표')
  await update('reindex')
  const store=JSON.parse(io.find(dir,'CCA3.base.').raw).body.store
  io.find(store,'CCA3.block.').raw+=' '
  await assert.rejects(browse(),/INDEX_CORRUPT/)
  await assert.rejects(update('compact'),/INDEX_CORRUPT/)
  assert.equal((await run({op:'boot',project,task:'표'})).task.rev,1)
  await update('reindex')
  assert.equal((await browse()).tasks.total,1)
})
