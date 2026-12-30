const test=require('node:test'),assert=require('node:assert/strict')
const {fixture, mock, c}=require('./survival-lab')
const connect=require('../cloud-agent-recovery')
async function scene(checksum){
 const {io,folder,write,q}=await fixture()
 await write(q)
 const api=mock(io),dest=io.mkdir('root','new')
 const source=await connect(api,folder)({op:'backup'})
 const req={op:'restoreBackup',archive:source.archive,expectedDigest:source.digest,confirmFolder:dest,allowWrite:true}
 const meta=io.meta.bind(io)
 if(checksum)io.meta=id=>{
   const m=meta(id),v=io.files.get(id)?.raw
   if(v)m.sha256_checksum=io.sha256(v)
   return m
 }
 return {io,dest,req,to:connect(api,dest,{write:true}),reader:connect(api,dest)}
}
test('within one restore reuse bytes only with current checksums and fully reread at the end',async()=>{
 for(const flag of [false,true]){
   const {io,dest,to,req,reader}=await scene(flag)
   io.stats.reads=[]
   await to(req)
   const f=io.find(dest,'CCA1.live.profile.1.')
   const hits=io.stats.reads.filter(id=>id===f.id)
   assert.equal(hits.length,flag?2:8)
   const view=await reader({op:'resume',...c})
   assert.equal(view.candidate,'new')
   io.stats.reads=[]
   assert.equal((await to({...req,resume:true})).written,0)
   assert.ok(io.stats.reads.includes(f.id))
 }
})
for(const fault of ['checksum','permission','parent','new-head','same-name'])
 test('changed '+fault+' between records cannot be hidden by the preceding catalog',async()=>{
  const {io,dest,to,req}=await scene(true)
  const meta=io.meta.bind(io)
  let seen=0
  io.meta=id=>{
    const f=io.files.get(id)
    if(f?.title.startsWith('CCA1.live.profile.1.')&&++seen===2){
      if(fault==='checksum')f.raw+=' '
      if(fault==='permission')f.shared=true
      if(fault==='parent')f.parent_ids=['alien']
      if(fault==='new-head')io.add(dest,f.title,f.raw)
      if(fault==='same-name')io.mkdir(dest,'CCA1.history.p.sample')
    }
    return meta(id)
  }
  await assert.rejects(to(req),/CORRUPT_RECORD|PRIVATE_ITEM_REQUIRED|WRONG_PARENT|CONFLICT|STALE_CONTEXT/)
  assert.ok(seen>=2)
  assert.equal(io.find(dest,'CCA1.live.p.sample.'),undefined)
 })
