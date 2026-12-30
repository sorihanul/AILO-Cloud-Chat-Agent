const assert=require('node:assert/strict'),test=require('node:test')
const {fixture,mock,c,s,project,thread}=require('./survival-lab')
const recovery=require('../cloud-agent-recovery'),portable=require('../cloud-agent-portable')
const tree=require('../src/tree')
async function setup(layout='tree'){
  const x=await fixture(layout),api=mock(x.io)
  const open=(folder=x.folder)=>portable(api,folder)
  const write=(q,folder=x.folder)=>recovery(api,folder,{write:true})({...q,allowWrite:true})
  const find=name=>[...x.io.files.values()].find(f=>f.title.startsWith(name))
  return {...x,api,open,save:write,find}
}
test('all phases of the bundled tree reader in one-row pages',async()=>{
  const {io,api,folder,pin,open,q,save}=await setup()
  io.pageSize=1
  const r=open()
  assert.equal((await r({op:'boot'})).projects.total,1)
  assert.equal((await r({op:'boot',project,scan:true})).tasks.total,2)
  const b=await r({op:'boot',...s})
  assert.equal(b.layout,'tree')
  const home=await portable.start(api,folder)
  assert.equal((await home.select(c,'continue')).state,'ready')
  assert.equal((await r({op:'resume',...c,guard:pin.guard})).candidate,'old')
  const second=await save(q)
  assert.ok(second.confirmed)
  await assert.rejects(r({op:'resume',...c,guard:pin.guard}),/STALE_CONTEXT/)
  assert.equal((await r({op:'resume',...c})).candidate,'new')
  const other=await r({op:'boot',project,task:'item1'})
  const multi=await save({op:'saveBatch',project,items:[
    {task:s.task,thread,guard:second.guard,data:{next:'again'},memo:{note:'again'}},
    {task:'item1',guard:other.guard,data:{next:'new sibling'}}]})
  assert.ok(multi.confirmed)
  assert.equal((await r({op:'resume',...c})).candidate,'again')
  assert.equal((await r({op:'boot',project,task:'item1'})).task.next,'new sibling')
  assert.equal((await r({op:'audit'})).problems.length,0)
  assert.equal((await save({op:'reindex',project,guard:second.guard})).confirmed,true)
  assert.ok(!(await r({op:'browse',project})).partial)
  assert.equal((await recovery.protect(api,folder).check('history')).checked,10)
})
for(const prev of ['flat','partitioned','tree'])test(prev+' to a tree and back with interrupted recovery',async()=>{
 const {io,api,folder,q,write,save,open}=await setup(prev)
 await write(q)
 const dest=io.mkdir('root','target'),other=io.mkdir('root','other')
 const src=await open()({op:'backup'})
 const restore=(snap,dest,targetLayout)=>({op:'restoreBackup',archive:snap.archive,
   expectedDigest:snap.digest,confirmFolder:dest,targetLayout})
 const up=io.upload.bind(io)
 io.upload=(p,n,b)=>{
   const id=up(p,n,b)
   if(n.startsWith('CCA1.live.p.sample.t.item0.1.'))throw Error('LOST')
   return id
 }
 const req=restore(src,dest,'tree')
 await assert.rejects(save(req,dest),/LOST/)
 io.upload=up
 await assert.rejects(save({...req,resume:true,targetLayout:'partitioned'},dest),/BAD_LAYOUT/)
 const restored=await save({...req,resume:true},dest)
 assert.equal(restored.reused,3)
 assert.equal(restored.written,4)
 assert.equal((await open(dest)({op:'resume',...c})).candidate,'new')
 const back=await open(dest)({op:'backup'})
 assert.ok((await save(restore(back,other,'partitioned'),other)).confirmed)
 assert.equal((await open(other)({op:'resume',...c})).candidate,'new')
 assert.equal((await open()({op:'backup'})).digest,src.digest)
 const body=a=>a.archive.entries.map(({at,body:{profileHash,projectHash,taskHash,...body},rev,key})=>({at,body,rev,key}))
 assert.deepEqual(body(src),body(back))
 assert.deepEqual(body(src),body(await open(other)({op:'backup'})))
 assert.equal((await recovery.protect(api,other).check('history')).state,'ok')
})
for(const defect of ['duplicate-directory','permission','wrong-level','duplicate-record','incomplete','token','mix','damaged','repoint','link-directory'])
test('reject '+defect+' on a named conversation',async()=>{
 const {io,find,open,folder}=await setup(),read=open()
 await read({op:'resume',...c})
 const [name,inner,last]=tree.path('p.sample.t.item0'),d=find(inner),b=find(last)
 const head=find('CCA1.live.p.sample.t.item0.')
 if(defect==='duplicate-directory')io.mkdir(d.id,last)
 if(defect==='permission')d.shared=true
 if(defect==='wrong-level')io.move(b.id,d.id,folder)
 if(defect==='duplicate-record')io.add(b.id,head.title,head.raw)
 if(defect==='damaged')head.raw+=' '
 if(defect==='mix')io.mkdir(folder,'CCA2.tasks.001')
 const list=io.list.bind(io)
 let n=0
 io.list=(id,token)=>{
   if(id===folder&&++n===2){
     const h=find('CCA1.live.p.sample.c.memo.')
     if(defect==='repoint')io.add(h.parent_ids[0],h.title,h.raw)
     if(defect==='link-directory')find('CCA1.history.p.sample.c.memo').title='CCA1.history.p.sample.c.other'
   }
   const x=list(id,token)
   if(id===d.id&&defect==='incomplete')x.incomplete_search=true
   if(id===d.id&&defect==='token')x.next_page_token='0'
   return x
 }
 await assert.rejects(read({op:'resume',...c}),/DUPLICATE|WRONG_BRANCH|PRIVATE_ITEM|STALE_CONTEXT|INCOMPLETE_LIST|CONFLICT|CORRUPT_RECORD|WRONG_BUCKET/)
})
test('full scan also rejects an invalid sibling outside a focused path',async()=>{
 const {io,find,open,api,folder}=await setup()
 const f=find('CCA1.live.p.sample.t.item1.')
 f.raw+=' '
 assert.equal((await open()({op:'resume',...c})).candidate,'old')
 const h=await recovery.protect(api,folder).check('history')
 assert.equal(h.state,'blocked')
 await assert.rejects(open()({op:'backup'}),/CORRUPT_RECORD/)
})
test('an ordinary file never interprets an unsupported tree as empty',async()=>{
 const {io,folder,api}=await setup()
 for(const name of ['','-extended']){
   const f=require('../cloud-agent'+name)(api,folder,{write:true})
   const count=io.counter
   await assert.rejects(f({op:'boot',probeEmpty:true}),/UNRECOGNIZED_FILE/)
   await assert.rejects(f({op:'init',layout:'tree',data:{role:'x',name:'new'},allowWrite:true}),/BAD_LAYOUT/)
   assert.equal(io.counter,count)
 }
})
