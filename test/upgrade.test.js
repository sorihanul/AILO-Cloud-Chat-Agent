const test = require('node:test')
const assert = require('node:assert/strict')
const cca = require('../cca')
const drive = require('../drive')
const Fake = require('./drive-fake')

const profile={name:'모래',role:'연구',preferences:['출처 우선'],style:'간결'}
const project='과제', task='확인', where={project,task}
const job={goal:'첫 검증',status:'active',next:'판독',evidence:['표'],pending:'검토',decision:'원문 대조'}
const reader=(io,folder)=>opts=>cca({...opts,folder},io)
const writer=(io,folder)=>opts=>cca({...opts,folder,allowWrite:true},io)
async function fixture(layout='partitioned',io=new Fake()) {
  const folder=io.mkdir('root','test'), read=reader(io,folder), write=writer(io,folder)
  const a=await write({op:'init',layout,data:profile})
  const p=await write({op:'create',project,guard:a.guard,data:{goal:'연구',constraints:['공개자료']}})
  const t=await write({op:'create',...where,guard:p.guard,data:job})
  const parent=layout==='partitioned'?io.find(folder,'CCA2.tasks.').id:folder
  return {io,folder,read,write,a,p,t,parent}
}
for (const layout of ['flat','partitioned']) {
  test(layout+' saves only changed fields in all three scopes',async()=>{
    const {io,folder,write,read,a}=await fixture(layout)
    await write({op:'save',guard:a.guard,data:{name:'바다'}})
    const x=await read({op:'boot',project})
    assert.deepEqual(x.profile,{...profile,name:'바다',rev:2,at:x.profile.at})
    await write({op:'save',project,guard:x.guard,data:{decision:'표'}})
    const y=await read({op:'boot',...where})
    assert.deepEqual(y.project.constraints,['공개자료'])
    const r=await write({op:'save',...where,guard:y.guard,data:{next:'완료 확인'}})
    const z=await reader(io,folder)({op:'boot',...where,guard:r.guard})
    assert.equal(z.layout,layout)
    assert.deepEqual(z.task,{...job,rev:2,at:z.task.at,next:'완료 확인'})
    const v=await write({op:'save',...where,guard:r.guard,data:{},unset:['pending']})
    const q=await read({op:'boot',...where})
    assert.equal(Object.hasOwn(q.task,'pending'),false)
    assert.deepEqual(q.task.evidence,job.evidence)
    const older=await read({op:'inspect',...where,revision:1})
    assert.deepEqual(older.historical,job)
    await write({op:'restore',...where,guard:v.guard,revision:1})
    assert.equal((await read({op:'boot',...where})).task.pending,job.pending)
    const raw=io.find(folder,'CCA1.live.profile.').raw
    assert.equal(JSON.parse(raw).version,layout==='flat'?'0.1.0':'0.2.0')
  })
  test(layout+' new caller recovers interruption with no pre-save receipt',async()=>{
    const {io,folder,write,t}=await fixture(layout)
    const move=io.move
    io.move=()=>{throw Error('INTERRUPT')}
    await assert.rejects(write({op:'save',...where,guard:t.guard,data:{next:'대조'}}),/INTERRUPT/)
    io.move=move
    io.writable=false
    const r=await reader(io,folder)({op:'recovery',...where})
    assert.deepEqual([r.action,r.from,r.to,r.proposed.next,r.authority],['repair',1,2,'대조',false])
    assert.equal(io.stats.moves,0)
    await assert.rejects(write({op:r.action,...where,guard:r.guard}),/WRITE_NOT_ENABLED/)
    io.writable=true
    const changed=structuredClone(r.guard)
    changed.successor.id='other'
    await assert.rejects(write({op:'repair',...where,guard:changed}),/STALE_RECOVERY/)
    const receipt=await writer(io,folder)({op:r.action,...where,guard:r.guard})
    assert.equal(receipt.revision,2)
    assert.equal(io.stats.moves,1)
    assert.equal((await reader(io,folder)({op:'inspect',...where,revision:1})).historical.next,job.next)
    await assert.rejects(write({op:r.action,...where,guard:r.guard}),/NOT_REPAIRABLE/)
  })
}
test('reject ambiguous edits, empty patches and deletion of required fields',async()=>{
  const {write,t,io}=await fixture()
  const start=io.stats.uploads
  for (const diff of [{data:{}},{data:{next:null}},{data:{rev:99}},{data:{},unset:['next']},
    {data:{},unset:['unknown']},{data:{},unset:['pending','pending']},{data:{pending:'a'},unset:['pending']},
    {data:{decision:undefined}},{data:{style:'x'}},{data:{status:'unknown'}}])
    await assert.rejects(write({op:'save',...where,guard:t.guard,...diff}),/BAD_|EMPTY_PATCH/)
  assert.equal(io.stats.uploads,start)
  assert.equal(io.stats.moves,0)
})
test('initial stage stops after mkdir, resumes only with explicit receipt and original empty directory',async()=>{
  const io=new Fake(),folder=io.mkdir('root','empty')
  const upload=io.upload
  io.upload=()=>{throw Error('STOP')}
  const write=writer(io,folder),read=reader(io,folder)
  await assert.rejects(write({op:'init',layout:'partitioned',data:profile}),/STOP/)
  io.upload=upload
  const r=await read({op:'recovery'})
  assert.equal(r.action,'resumeCreate')
  const retry={op:r.action,guard:r.guard,data:profile}
  await assert.rejects(write(retry),/EMPTY_CONFIRMATION/)
  await assert.rejects(write({...retry,confirmEmpty:true,guard:{...r.guard,empty:'wrong'}}),/EMPTY_CONFIRMATION/)
  const result=await write({...retry,confirmEmpty:true})
  assert.equal(result.guard.agent,r.guard.empty)
  assert.equal((await read({op:'boot'})).layout,'partitioned')
  await assert.rejects(write({...retry,confirmEmpty:true}),/NOT_EMPTY/)
})
test('existing history cannot be reinitialized when a latest file is missing',async()=>{
  const {io,parent,write,read,t}=await fixture()
  await write({op:'save',...where,guard:t.guard,data:{next:'다음'}})
  io.children.get(parent).delete(io.find(parent,'CCA1.live.').id)
  await assert.rejects(read({op:'recovery',...where}),/HISTORY_PRESENT/)
  assert.deepEqual((await read({op:'audit'})).problems,[['p.과제.t.확인','MISSING_HEAD_OR_HISTORY']])
})
test('project or profile with dependents cannot be recreated',async()=>{
  const {io,folder,read}=await fixture()
  io.children.get(folder).delete(io.find(folder,'CCA1.live.p.과제.').id)
  await assert.rejects(read({op:'recovery',project}),/DEPENDENTS_PRESENT/)
  io.children.get(folder).delete(io.find(folder,'CCA1.live.profile.').id)
  await assert.rejects(read({op:'recovery'}),/DEPENDENTS_PRESENT/)
})
test('bucket identity, misrouting and visibility are validated',async()=>{
  for (const mode of ['shared','misplaced','root']) {
    const {io,folder,parent,read}=await fixture()
    if (mode==='shared') io.files.get(parent).shared=true
    if (mode==='misplaced') io.mkdir(parent,'CCA1.history.profile')
    if (mode==='root') io.mkdir(folder,'CCA1.history.p.x.t.y')
    await assert.rejects(read({op:'boot',...where}),/PRIVATE|WRONG_BUCKET/)
  }
})
test('same revision forks cannot be promoted by fresh recovery',async()=>{
  const {io,folder,parent,read}=await fixture()
  const old=io.find(parent,'CCA1.live.')
  io.add(parent,old.title,old.raw)
  await assert.rejects(read({op:'recovery',...where}),/CONFLICT/)
  assert.deepEqual((await reader(io,folder)({op:'audit'})).problems,[['p.과제.t.확인','CONFLICT']])
  assert.equal(io.stats.moves,0)
})
test('metadata-only audit and task chooser visit all partitions, boot stays scoped',async()=>{
  const {io,p,write,read}=await fixture('partitioned',new Fake(2))
  for(let i=0;i<12;i++) await write({op:'create',project,task:'t'+i,guard:p.guard,data:job})
  io.stats.reads=[]
  assert.equal((await read({op:'audit'})).entries,15)
  assert.deepEqual(io.stats.reads,[])
  const result=await read({op:'boot',project,offset:10})
  assert.equal(result.tasks.total,13)
  assert.equal(result.tasks.items.length,3)
  io.stats.reads=[]
  await read({op:'boot',...where})
  assert.equal(io.stats.reads.length,3)
})
test('Drive raw JSON and list with omitted parent IDs round-trip Unicode',async()=>{
  const {io,folder}=await fixture()
  const api=io.connector()
  const list='mcp__codex_apps__google_drive_list_folder_page'
  const fetch='mcp__codex_apps__google_drive_fetch'
  const origList=api[list],origRead=api[fetch]
  api[list]=async args=>{
    const r=await origList(args)
    r.structuredContent.files.forEach(f=>{f.parent_ids=null})
    return r
  }
  api[fetch]=async args=>{
    assert.equal(args.download_raw_file,true)
    const r=await origRead(args)
    const f=r.structuredContent
    f.b64_string=Buffer.from(f.content).toString('base64')
    f.content=''
    return r
  }
  const b=await cca({op:'boot',folder,...where},drive(api))
  assert.equal(b.task.next,job.next)
  api[fetch]=async args=>({structuredContent:{id:new URL(args.url).searchParams.get('id'),b64_string:'XX??'}})
  await assert.rejects(cca({op:'boot',folder},drive(api)),/INVALID_BASE64/)
})

test('single file starts read-only, pins its folder and selects partitioned init',async()=>{
  const connect=require('../cloud-agent')
  const io=new Fake(), folder=io.mkdir('root','demo'), other=io.mkdir('root','second')
  const tools=io.connector()
  const read=connect(tools,'https://drive.google.com/drive/folders/'+folder+'?usp=sharing')
  const write=connect(tools,folder,{write:true})
  assert.throws(()=>connect(tools,'https://example.org/drive/folders/'+folder),/BAD_TARGET/)
  assert.throws(()=>connect(tools,'root'),/BAD_TARGET/)
  await assert.rejects(read({op:'boot',folder:other}),/BOUND_TARGET/)
  await assert.rejects(write({op:'init',data:profile}),/WRITE_NOT_ENABLED/)
  await assert.rejects(read({op:'init',allowWrite:true,data:profile}),/WRITE_NOT_ENABLED/)
  await assert.rejects(write({op:'init',data:{...profile,style:undefined},allowWrite:true}),/JSON_REQUIRED/)
  const result=await write({op:'init',data:{...profile,style:'🎵 % 한글 + \\ $'},allowWrite:true})
  assert.equal(result.confirmed,true)
  const state=await read()
  assert.equal(state.layout,'partitioned')
  assert.equal(state.profile.style,'🎵 % 한글 + \\ $')
  assert.equal(io.children.has(other),false)
})
test('a task creation interrupted before upload can be completed from a new caller',async()=>{
  const {io,folder,write,p}=await fixture()
  const where2={project,task:'추가'}
  const upload=io.upload
  io.upload=()=>{throw Error('STOP')}
  await assert.rejects(write({...where2,op:'create',guard:p.guard,data:job}),/STOP/)
  io.upload=upload
  const r=await reader(io,folder)({...where2,op:'recovery'})
  const retry={...where2,op:r.action,guard:r.guard,confirmEmpty:true,data:job}
  const saved=await writer(io,folder)(retry)
  const current=await reader(io,folder)({...where2,op:'boot',guard:saved.guard})
  assert.equal(current.task.rev,1)
  assert.equal(current.task.next,job.next)
})
test('a false successor with a recomputed hash still cannot archive the original',async()=>{
  const {io,parent,read}=await fixture()
  const old=io.find(parent,'CCA1.live.'), candidate=JSON.parse(old.raw)
  candidate.rev=2
  candidate.previous={rev:1,id:'unrelated',hash:io.sha256(old.raw)}
  const raw=JSON.stringify(candidate)
  io.add(parent,'CCA1.live.'+candidate.key+'.2.'+io.sha256(raw)+'.json',raw)
  await assert.rejects(read({...where,op:'recovery'}),/CONFLICT/)
  assert.equal(io.stats.moves,0)
})
