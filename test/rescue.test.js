const assert=require('node:assert/strict'),test=require('node:test')
const {fixture,mock,c}=require('./survival-lab')
const connect=require('../cloud-agent-recovery')
async function create(){
 const {io,folder,write,q}=await fixture()
 await write(q)
 const tools=mock(io)
 const opts={receipts:io.mkdir('root','receipts'),backups:io.mkdir('root','backups')}
 const p=connect.protect(tools,folder,opts)
 const {current}=await p.verify()
 const {receipt}=await p.issue({previous:null,approved:true,digest:current.digest})
 const {digest}=await p.storeBackup({pin:receipt.pin,approved:true})
 const card=await p.recoveryCard(digest)
 const destination=io.mkdir('root','new')
 return {card,io,tools,p,opts,folder,yes:{destination,confirmFolder:destination,approved:true}}
}
test('ordinary startup has no recovery cost or capability',()=>{
 for(const name of ['','-portable','-extended']){
   const api=require('../cloud-agent'+name)
   assert.equal(api.protect,undefined);assert.equal(api.rescue,undefined)
 }
})
test('card is enough for a fresh host without source or receipt access',async()=>{
 const {card,io,yes,folder,opts}=await create()
 assert.deepEqual(Object.keys(card).sort(),['backups','digest','format','source'])
 const meta=io.meta.bind(io)
 io.meta=id=>{assert.ok(![folder,opts.receipts].includes(id));return meta(id)}
 const side=connect.rescue(mock(io),JSON.parse(JSON.stringify(card)))
 assert.equal((await side.inspect()).revisions,7)
 assert.equal((await side.restore(yes)).written,7)
 assert.equal((await connect(mock(io),yes.destination)({op:'resume',...c})).candidate,'new')
 const again=await connect.rescue(mock(io),card).restore({...yes,resume:true})
 assert.equal(again.written,0)
})
test('card cannot carry a write request or select a destination',async()=>{
 const {card,tools,io,yes}=await create()
 const counter=io.counter
 for(const change of [{source:'root'},{backups:card.source},{format:'cca-recovery/2'},{digest:''},{...yes}]){
   assert.throws(()=>connect.rescue(tools,{...card,...change}),/BAD_RECOVERY_CARD/)
 }
 const p=connect.rescue(tools,card)
 await assert.rejects(p.restore(),/DESTINATION_APPROVAL_REQUIRED/)
 await assert.rejects(p.restore({...yes,confirmFolder:'different'}),/DESTINATION_APPROVAL_REQUIRED/)
 assert.equal(io.counter,counter)
})
test('a checked card never replaces re-reading all stored fragments',async()=>{
 const {card,tools,io,yes,p}=await create()
 const side=connect.rescue(tools,card)
 await side.inspect()
 io.find(card.backups,'CCA.backup.'+card.digest+'.1.').raw+=' '
 const n=io.counter
 await assert.rejects(p.recoveryCard(card.digest),/VAULT_CORRUPT/)
 await assert.rejects(side.restore(yes),/VAULT_CORRUPT/)
 assert.equal(io.counter,n)
})
