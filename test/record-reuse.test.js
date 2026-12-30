const test=require('node:test'),assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const connect=require('../cloud-agent-portable')
const project='sample',task='item0',thread='c',focus={project,thread}
async function fixture(){
  const x=await lab([{goal:'one',status:'active',next:'A',evidence:['one']}],project)
  const {io}=x
  const t=await x.run({op:'boot',project,task})
  const pin=await x.write({op:'pin',...focus,task,guard:t.guard,data:{quote:'original'}})
  const meta=io.meta.bind(io)
  io.meta=id=>{
    const m=meta(id),raw=io.files.get(id)?.raw
    if(raw)m.sha256_checksum=io.sha256(raw)
    return m
  }
  const api=io.connector()
  return {...x,api,reader:connect(api,x.folder),pin,t}
}
const req={op:'resume',...focus,format:'json'}
for(const scope of [focus,{project,task}])test('reuse requires current metadata '+Object.keys(scope)[1],async()=>{
  const {io,reader,api,folder}=await fixture(),query={...req,thread:undefined,...scope}
  if(!scope.thread)delete query.thread
  const n=scope.thread?4:3
  const a=await reader(query),r=io.stats.reads
  a.modelInput.memory.task.evidence.push('tamper')
  r.length=0
  const coldMetas=io.stats.metas,b=await reader(query)
  assert.equal(r.length,0)
  assert.ok(io.stats.metas-coldMetas>=n)
  assert.deepEqual(b.modelInput.memory.task.evidence,['one'])
  assert.deepEqual(b.guard,a.guard)
  reader.clearRecords()
  assert.deepEqual(await reader(query),b)
  assert.equal(r.length,n)
  const other=connect(api,folder,{reuseRecords:false})
  await other(query);await other(query)
  assert.equal(r.length,n*3)
  const plain=connect(api,folder,{write:true})
  await plain(query);await plain(query)
  assert.equal(r.length,n*5)
})
for(const change of ['permission','body','parent','checksum-missing','stale','linked','nonowner']){
  test('reuse rechecks '+change,async()=>{
    const {reader,io,write,pin,t,folder}=await fixture()
    await reader(req)
    const m=io.find(folder,'CCA1.live.profile.')
    if(change==='permission')m.shared=true
    if(change==='nonowner')m.permissions.push({type:'user',role:'reader'})
    if(change==='body')m.raw+=' '
    if(change==='parent')m.parent_ids=['other']
    if(change==='checksum-missing'){
      const meta=io.meta
      io.meta=id=>{const out=meta(id);delete out.sha256_checksum;return out}
      io.stats.reads.length=0
      await reader(req)
      assert.equal(io.stats.reads.length,4)
      m.raw+=' '
    }
    if(change==='stale')await write({op:'save',project,task,guard:t.guard,data:{next:'B'}})
    if(change==='linked'){
      const update=await write({op:'saveLinked',...focus,task,guard:pin.guard,data:{next:'B'}})
      io.stats.reads.length=0
      const result=await reader(req)
      assert.equal(result.candidate,'B')
      assert.deepEqual(result.guard,update.guard)
      assert.equal(io.stats.reads.length,2)
      return
    }
    await assert.rejects(reader(req),/STALE_CONTEXT|CORRUPT_RECORD|PRIVATE_ITEM_REQUIRED|NON_OWNER_ACCESS|WRONG_PARENT/)
  })
}
test('an interrupted or superseded link cannot be hidden by old bytes',async()=>{
  const {reader,io,write,pin}=await fixture()
  await reader(req)
  const up=io.upload.bind(io)
  io.upload=(p,k,s)=>{if(k.includes('.p.sample.c.'))throw Error('CUT');return up(p,k,s)}
  const q={op:'saveLinked',...focus,task,guard:pin.guard,data:{next:'new'}}
  assert.equal((await write(q)).confirmed,false)
  await assert.rejects(reader(req),/STALE_CONTEXT/)
  io.upload=up
  assert.ok((await write({...q,resume:true})).confirmed)
  assert.equal((await reader(req)).candidate,'new')
})

test('two connections cannot share verified payloads or mutable address hints',async()=>{
  const {io,api,folder,reader}=await fixture()
  await reader(req)
  const loc=reader.locations()
  const r=connect(api,folder,{locations:loc})
  io.stats.reads.length=0
  await r(req)
  assert.equal(io.stats.reads.length,4)
  const addr=r.locations()
  addr[0].parent='wrong'
  assert.deepEqual(reader.locations(),loc)
  assert.deepEqual(r.locations(),loc)
  let metas=0
  const meta=io.meta
  io.meta=id=>{const v=meta(id);if(v.title.startsWith('CCA1.live.'))metas++;return v}
  await r(req)
  assert.ok(metas>=4)
  assert.equal(io.stats.reads.length,4)
})
test('a current access revocation in metadata blocks a hit even when the listing is unchanged',async()=>{
  const {io,reader}=await fixture()
  await reader(req)
  const meta=io.meta
  io.meta=id=>{const m=meta(id);if(m.title.startsWith('CCA1.live.profile.'))m.shared=true;return m}
  await assert.rejects(reader(req),/PRIVATE_ITEM_REQUIRED/)
})
test('a fresh checksum disagreeing with the head blocks a hit even for equal raw bytes',async()=>{
  const {io,reader}=await fixture()
  await reader(req)
  const meta=io.meta
  io.meta=id=>{const m=meta(id);if(m.title.startsWith('CCA1.live.profile.'))m.sha256_checksum='0'.repeat(64);return m}
  await assert.rejects(reader(req),/CORRUPT_RECORD/)
})
test('the fifth record evicts the oldest, and history never reads from the cache',async()=>{
  const {io,reader,write,pin}=await fixture()
  await reader(req)
  const task2='another'
  await write({op:'create',project,task:task2,guard:pin.guard,data:{goal:'second',status:'open',next:'check'}})
  await reader({op:'resume',project,task:task2})
  io.stats.reads.length=0
  await reader(req)
  assert.ok(io.stats.reads.length>0)
  await write({op:'saveLinked',project,thread,task,guard:pin.guard,data:{next:'new'}})
  assert.equal((await reader(req)).candidate,'new')
  io.stats.reads.length=0
  const old=await reader({op:'inspect',project,task,revision:1})
  assert.equal(old.historical.next,'A')
  assert.equal(old.historicalHash,pin.guard.task)
  assert.equal(io.stats.reads.length,4)
})
