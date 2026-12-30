'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {lab}=require('./work-cases'),{mock}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const project='sample',subject='부록',scope='자료 A',tasks=['item0','item1']
const at='2026-10-01T00:00:00.000Z',end='2026-11-01T00:00:00.000Z'
const finding={subject,scope,state:'present',source:'ledger',validFrom:at,validUntil:end}
const input={project,question:'자료 A 부록 확인해',routes:[{tasks,subject,scope}],at}
const answer={status:'consistent',value:'present'}
async function setup(layout='tree'){
 const f=await lab([0,1].map(i=>({goal:'test '+i,finding,decision:'source only',evidence:['hidden note']})),project,layout)
 const fresh=()=>connect(mock(f.io),f.folder)
 const sent=await connect.reviewExchange(fresh(),input)
 return {...f,sent,fresh}
}
for(const layout of ['tree','flat','partitioned'])test(layout+' new reader recomputes the time and checks two original versions',async()=>{
 const {sent,fresh,io}=await setup(layout)
 const ticket=JSON.parse(JSON.stringify(sent.ticket)),n=io.files.size
 const receiver=await connect.reviewExchange(fresh(),{...input,at:end},ticket)
 assert.deepEqual(ticket,receiver.ticket)
 assert.equal(sent.modelInput.status,'consistent')
 assert.equal(receiver.modelInput.status,'unresolved')
 assert.equal(receiver.modelInput.applicableState,null)
 assert.ok(!/hidden|ledger|present|source only/.test(JSON.stringify(ticket)))
 assert.deepEqual(await receiver.verify(answer),{match:false,current:null,authority:false})
 assert.deepEqual(await receiver.verify({status:'unresolved',value:null}),{match:true,current:true,authority:false})
 assert.equal(io.files.size,n)
})
test('never fetch tasks from a different ticket or default to old labels',async()=>{
 const {sent}=await setup(),ticket=sent.ticket
 const deny=()=>assert.fail('unexpected I/O')
 for(const wrong of [null,false,{...ticket,project:'other'},{...ticket,scope:'other'},
   {...ticket,records:ticket.records.slice().reverse()},{...ticket,note:'override'},
   {...ticket,records:[...ticket.records,ticket.records[0]]},{...ticket,profileHash:'bad'}])
   await assert.rejects(connect.reviewExchange(deny,input,wrong),/INVALID_REVIEW_TICKET/)
 const v=await connect.reviewExchange(deny,{...input,question:'부록은 있어?'},ticket)
 assert.equal(v.state,'clarify')
})
test('a source edit invalidates both pending report and new exchange even when the value is unchanged',async()=>{
 const {sent,fresh,run,write}=await setup()
 const target={project,task:'item1'}
 const t=await run({op:'boot',...target})
 await write({...target,op:'save',guard:t.guard,data:{decision:'new evidence'}})
 await assert.rejects(sent.verify(answer),/REVIEW_CHANGED/)
 await assert.rejects(connect.reviewExchange(fresh(),input,sent.ticket),/REVIEW_CHANGED/)
 const v=await connect.reviewExchange(fresh(),input)
 assert.equal((await v.verify(answer)).current,true)
})
test('an updated project invalidates original claims',async()=>{
 const {sent,fresh,run,write}=await setup()
 const p=await run({op:'boot',project})
 assert.ok((await write({op:'save',project,guard:p.guard,data:{goal:'changed'}})).confirmed)
 await assert.rejects(sent.verify(answer),/REVIEW_CHANGED/)
 await assert.rejects(connect.reviewExchange(fresh(),input,sent.ticket),/REVIEW_CHANGED/)
})
test('caller changes cannot rewrite a checked conclusion or the private reference',async()=>{
 const {sent,fresh}=await setup()
 const read=fresh(),prior=structuredClone(sent.ticket),params=structuredClone(input)
 const v=await connect.reviewExchange(async r=>{
   prior.records[0].hash='0'.repeat(64)
   params.routes[0].tasks[0]='injected'
   return read(r)
 },params,prior)
 v.modelInput.status='conflict'
 v.comparison.status='partial'
 v.ticket.records[0].hash='f'.repeat(64)
 assert.deepEqual(await v.verify(JSON.stringify(answer)),{match:true,current:true,authority:false})
 assert.deepEqual(await v.verify({status:'conflict',value:null}),{match:false,current:null,authority:false})
})
test('when the answer is malformed or changed, do not spend a closing read',async()=>{
 const {fresh}=await setup(),read=fresh()
 let count=0
 const exchange=await connect.reviewExchange(r=>{count++;return read(r)},input)
 const n=count
 for(const bad of ['???','null',[],{...answer,write:true},{...answer,value:'absent'},{...answer,status:'single'}])
   assert.deepEqual(await exchange.verify(bad),{match:false,current:null,authority:false})
 assert.equal(n,count)
 assert.equal((await exchange.verify(answer)).current,true)
 assert.equal(count-n,2)
})
test('loss of access while a model responds cannot be reported as a current answer',async()=>{
 const {fresh}=await setup(),read=fresh()
 let revoked=false
 const exchange=await connect.reviewExchange(r=>{if(revoked&&r.task==='item1')throw Error('ACCESS_LOST');return read(r)},input)
 revoked=true
 await assert.rejects(exchange.verify(answer),/ACCESS_LOST/)
})
test('the independent source and both distributions reopen the same ticket',async()=>{
 const {fresh,sent}=await setup()
 for(const run of [require('../src/exchange'),require('../cloud-agent-recovery').reviewExchange]){
   const r=await run(fresh(),input,sent.ticket)
   assert.deepEqual(r.modelInput,sent.modelInput)
   assert.deepEqual(r.ticket,sent.ticket)
 }
 assert.equal(require('../cloud-agent-reader').reviewExchange,undefined)
 assert.equal(require('../cloud-agent').reviewExchange,undefined)
})
