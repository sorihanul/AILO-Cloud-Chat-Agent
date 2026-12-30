const test=require('node:test'),assert=require('node:assert/strict')
const connect=require('../cloud-agent-recovery')
const {fixture,mock,c}=require('./survival-lab')
async function prepare(){
  const x=await fixture(),{io,folder,write,q}=x,tools=mock(io)
  const {guard}=await write(q)
  await write({...q,guard,data:{next:'latest',summary:'long'.repeat(290),evidence:Array(6).fill('한'.repeat(280))}})
  const options={receipts:io.mkdir('root','proof'),backups:io.mkdir('root','vault')}
  const p=connect.protect(tools,folder,options)
  const {current}=await p.verify()
  const {receipt}=await p.issue({approved:true,digest:current.digest,previous:null})
  const dest=io.mkdir('root','other')
  return {...x,p,tools,options,commit:{approved:true,pin:receipt.pin},digest:receipt.digest,
    restore:{digest:receipt.digest,destination:dest,confirmFolder:dest,approved:true},dest}
}
test('recover to a new folder even after losing access to source and receipts',async()=>{
  const {io,folder,tools,p,options,restore,commit,digest,dest}=await prepare()
  const a=await p.storeBackup(commit)
  assert.ok(a.confirmed&&a.parts>1)
  const again=await p.storeBackup(commit)
  assert.equal(again.written,0)
  assert.equal(again.reused,a.written)
  io.files.get(folder).shared=true
  io.files.get(options.receipts).shared=true
  const side=connect.protect(tools,folder,options)
  assert.equal((await side.inspectBackup(digest)).verified,true)
  const r=await side.restore(restore)
  assert.equal(r.written,9)
  assert.equal((await connect(tools,dest)({op:'resume',...c})).candidate,'latest')
  assert.equal((await side.restore({...restore,resume:true})).written,0)
})
test('an interrupted pack has no completion marker and a lost reply reuses the original part',async()=>{
  const {p,io,restore,commit}=await prepare(),up=io.upload.bind(io)
  let once=true
  io.upload=(p,name,data)=>{
    const id=up(p,name,data)
    if(once){once=false;throw Error('LOST_REPLY')}
    return id
  }
  await assert.rejects(p.storeBackup(commit),/LOST_REPLY/)
  assert.equal((await p.listBackups()).sets[0].marker,false)
  await assert.rejects(p.restore(restore),/INCOMPLETE_BACKUP/)
  const r=await p.storeBackup(commit)
  assert.equal(r.reused,1)
})
for(const failure of ['duplicate','damage','missing','wrong-digest','approval','wrong-folder','replacement-source'])
test('refuse '+failure+' before destination writes',async()=>{
  const {p,io,folder,options,restore,commit,tools}=await prepare()
  const a=await p.storeBackup(commit)
  let side=p
  const f=io.find(options.backups,'CCA.backup.'+a.digest+'.1.')
  if(failure==='duplicate')io.add(options.backups,f.title,f.raw)
  if(failure==='damage')f.raw+=' '
  if(failure==='missing')io.children.get(options.backups).delete(f.id)
  if(failure==='approval')restore.approved=false
  if(failure==='wrong-digest')restore.digest='0'.repeat(64)
  if(failure==='wrong-folder')restore.destination=restore.confirmFolder=folder
  if(failure==='replacement-source')side=connect.protect(tools,'replaced',options)
  const n=io.counter
  await assert.rejects(side.restore(restore),/VAULT_CONFLICT|VAULT_CORRUPT|INCOMPLETE_BACKUP|DESTINATION_APPROVAL_REQUIRED|BACKUP_MISMATCH/)
  assert.equal(n,io.counter)
})
