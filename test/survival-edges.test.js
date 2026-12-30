const assert=require('node:assert/strict'),test=require('node:test')
const {fixture,mock,c}=require('./survival-lab')
const connect=require('../cloud-agent-recovery')
async function kit(){
 const {io,folder,q,write}=await fixture()
 await write(q)
 const tools=mock(io),opts={receipts:io.mkdir('root','proof'),backups:io.mkdir('root','sets')}
 const p=connect.protect(tools,folder,opts)
 const {current}=await p.verify()
 const {receipt}=await p.issue({previous:null,approved:true,digest:current.digest})
 const destination=io.mkdir('root','restore')
 return {io,tools,p,opts,folder,save:{pin:receipt.pin,approved:true},destination,
   restore:{digest:receipt.digest,destination,confirmFolder:destination,approved:true}}
}
for(const layout of ['partitioned','flat'])test('aged archive on '+layout,async()=>{
 const r=await require('./survival-soak')(layout,24)
 assert.equal(r.restored,53)
})
test('lost completion marker reply never needs a second upload',async()=>{
 const {io,p,save}=await kit(),up=io.upload.bind(io)
 io.upload=(f,k,b)=>{
   const id=up(f,k,b)
   if(k.startsWith('CCA.backup.')&&k.split('.')[3]==='0')throw Error('LOST_ACK')
   return id
 }
 await assert.rejects(p.storeBackup(save),/LOST_ACK/)
 const again=await p.storeBackup(save)
 assert.equal(again.written,0);assert.equal(again.reused,again.parts+1)
})
for(const cut of [1,2,3,5])test('resume verified restore after losing record '+cut+' acknowledgement',async()=>{
 const {io,p,tools,save,restore,destination}=await kit(),up=io.upload.bind(io)
 await p.storeBackup(save)
 let n=0
 io.upload=(f,k,b)=>{
   const id=up(f,k,b)
   if(k.startsWith('CCA1.live.')&&++n===cut)throw Error('LOST_ACK')
   return id
 }
 await assert.rejects(p.restore(restore),/LOST_ACK/)
 io.upload=up
 await assert.rejects(p.restore(restore),/DEDICATED_EMPTY_FOLDER_REQUIRED/)
 const r=await p.restore({...restore,resume:true})
 assert.equal(r.reused,cut);assert.equal(r.written,7-cut)
 assert.equal((await connect(tools,destination)({op:'resume',...c})).candidate,'new')
})
for(const defect of ['empty token','repeat token','incomplete','missing rows'])
test('untrusted directory pagination '+defect,async()=>{
 const {io,p,save,opts}=await kit(),orig=io.list.bind(io)
 const before=io.counter
 io.list=(id,t)=>{
   const r=orig(id,t)
   if(id===opts.backups){
     if(defect==='empty token')r.next_page_token=''
     if(defect==='repeat token')r.next_page_token='again'
     if(defect==='incomplete')r.incomplete_search=true
     if(defect==='missing rows')delete r.files
   }
   return r
 }
 await assert.rejects(p.storeBackup(save),/INCOMPLETE_LIST/)
 assert.equal(io.counter,before)
})
