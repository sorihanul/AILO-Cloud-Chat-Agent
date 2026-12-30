const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,c,project}=require('./survival-lab')
const connect=require('../cloud-agent-recovery')
async function prepare(layout){
  const x=await fixture('tree')
  const {q,io,write}=x
  let guard=q.guard
  for(const n of [2,3,4])guard=(await write({...q,guard,data:{next:'step'+n},memo:{note:'note'+n}})).guard
  const tools=mock(io),src=await connect(tools,x.folder)({op:'backup'})
  const dest=io.mkdir('root','restore'),read=connect(tools,dest)
  const restore=resume=>connect(tools,dest,{write:true})({op:'restoreBackup',allowWrite:true,
    archive:src.archive,confirmFolder:dest,targetLayout:layout,expectedDigest:src.digest,resume})
  const files=prefix=>[...io.files.values()].filter(m=>m.title.startsWith(prefix)&&
    io.files.get(m.parent_ids[0])?.title==='CCA1.history.p.sample'&&
    JSON.parse(m.raw).folder===dest)
  return {io,read,restore,dest,files,tools}
}
for(const layout of ['tree','partitioned']){
 test(layout+' every task intent retained, only latest published, interrupted prefix visible',async()=>{
  const {io,read,restore,files}=await prepare(layout)
  const up=io.upload.bind(io)
  io.upload=(p,n,raw)=>{
    if(n.startsWith('CCA3.intent.item0.3.'))throw Error('CUT')
    return up(p,n,raw)
  }
  await assert.rejects(restore(false),/CUT/)
  io.upload=up
  const v=await read({op:'browse',project})
  assert.equal(v.tasks.partial,true)
  assert.ok(v.tasks.unindexed.includes('item0'))
  assert.equal(files('CCA3.change.item0.').length,0)
  const done=await restore(true)
  assert.equal(done.reused,4)
  assert.equal(done.revisions,11)
  assert.equal(done.indexWarnings.length,0)
  const result=await read({op:'browse',project})
  assert.equal(result.tasks.partial,false)
  assert.equal(result.tasks.candidates.find(x=>x.task==='item0').rev,4)
  assert.equal(files('CCA3.intent.item0.').length,4)
  assert.equal(files('CCA3.change.item0.').length,1)
  assert.equal(files('CCA3.change.item1.').length,1)
  assert.equal((await read({op:'resume',...c})).candidate,'step4')
  const before=io.counter
  assert.equal((await restore(true)).written,0)
  assert.equal(io.counter,before)
 })
 test(layout+' lost terminal card remains visible as an incomplete index',async()=>{
  const {io,read,restore}=await prepare(layout),up=io.upload.bind(io)
  io.upload=(p,n,raw)=>{
    if(n.startsWith('CCA3.change.item0.4.'))throw Error('MISSING_CARD')
    return up(p,n,raw)
  }
  const done=await restore(false)
  assert.equal(done.indexWarnings.length,1)
  assert.equal(done.indexWarnings[0].rev,4)
  assert.equal((await read({op:'browse',project})).tasks.partial,true)
  assert.equal((await read({op:'resume',...c})).candidate,'step4')
 })
}
test('parallel backup lists drain and reject before any writes on branch failure',async()=>{
 const {io,restore,tools}=await prepare('tree')
 await restore(false)
 const name='mcp__codex_apps__google_drive_list_folder_page',list=tools[name],count=io.counter
 let active=0,peak=0,first=true
 tools[name]=async q=>{
   active++;peak=Math.max(active,peak)
   try{
     if(active===2&&first){first=false;throw Error('MISSING_PAGE')}
     await new Promise(ok=>setTimeout(ok,3))
     return await list(q)
   }finally{active--}
 }
 await assert.rejects(restore(true),/MISSING_PAGE/)
 assert.equal(active,0)
 assert.ok(peak>=2&&peak<=3)
 assert.equal(io.counter,count)
})
