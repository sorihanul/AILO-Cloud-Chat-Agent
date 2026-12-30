const test=require('node:test'),assert=require('node:assert/strict')
const connect=require('../cloud-agent-recovery')
const {fixture,mock}=require('./survival-lab')
async function lab(){
  const x=await fixture(),{io,folder}=x
  const receipts=io.mkdir('root','receipts'),tools=mock(io)
  const p=connect.protect(tools,folder,{receipts})
  const {state,current}=await p.verify(null)
  assert.equal(state,'unanchored')
  const init={approved:true,previous:null,digest:current.digest}
  const issued=await p.issue(init)
  assert.ok(issued.confirmed)
  return {...x,p,tools,receipts,init,pin:issued.receipt.pin}
}
test('receipt contains no narrative, rejects stale and unapproved storage',async()=>{
  const {p,io,receipts,init,pin}=await lab(),n=io.counter
  const raw=io.find(receipts,'CCA.receipt.').raw
  assert.ok(!raw.includes('sample')&&!raw.includes('old quote'))
  assert.equal((await p.verify(pin)).state,'same')
  await assert.rejects(p.issue(init),/RECEIPT_CHANGED/)
  await assert.rejects(p.issue({previous:pin}),/APPROVAL_REQUIRED/)
  assert.ok((await p.issue({...init,previous:pin})).reused)
  assert.equal(n,io.counter)
})
test('detect a coherent past folder and refuse automatic advancement',async()=>{
  const {p,io,q,write,pin,receipts}=await lab()
  const snap=structuredClone({files:io.files,children:io.children})
  await write(q)
  const view=await p.verify(pin)
  assert.equal(view.state,'changed')
  const next={approved:true,previous:pin,digest:view.current.digest}
  await assert.rejects(p.issue(next),/RECEIPT_REVIEW_REQUIRED/)
  const r=await p.issue({...next,reviewedChange:true})
  const after=r.receipt.pin
  const id=io.find(receipts,'CCA.receipt.2.').id
  snap.files.set(id,io.files.get(id));snap.children.get(receipts).add(id)
  Object.assign(io,snap)
  assert.equal((await p.check('history')).state,'ok')
  const v=await p.verify(after)
  assert.equal(v.state,'regressed')
  await assert.rejects(p.issue({...next,digest:v.current.digest,previous:after,reviewedChange:true}),/RECEIPT_REVIEW_REQUIRED/)
  io.children.get(receipts).delete(id)
  await assert.rejects(p.verify(after),/RECEIPT_CHANGED/)
})
for(const mode of ['shared','corrupt','duplicate','incomplete','same-folder'])test('reject unsafe receipt '+mode,async()=>{
  const {p,io,folder,tools,receipts}=await lab()
  const file=io.find(receipts,'CCA.receipt.')
  if(mode==='shared')io.files.get(receipts).shared=true
  if(mode==='corrupt')file.raw+=' '
  if(mode==='duplicate')io.add(receipts,file.title,file.raw)
  if(mode==='incomplete')io.list=()=>({files:[],incomplete_search:true})
  const obj=mode==='same-folder'?connect.protect(tools,folder,{receipts:folder}):p
  await assert.rejects(obj.verify(),/UNSAFE_VAULT|VAULT_CORRUPT|VAULT_CONFLICT|INCOMPLETE_LIST/)
})
