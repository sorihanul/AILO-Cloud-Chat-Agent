'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {lab}=require('./work-cases'),{mock}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const a={state:'absent',subject:'note',scope:'A',source:'ledger',validFrom:'2026-10-01T00:00:00.000Z',validUntil:'2026-11-01T00:00:00.000Z'}
const b={...a,state:'present'}
const opt={project:'sample',tasks:['item0','item1'],subject:a.subject,scope:a.scope,at:a.validFrom}
async function ready(fs,layout='tree'){
 const env=await lab(fs.map((finding,i)=>({goal:'topic '+i,decision:'unapproved choice',evidence:['private note'],...(finding?{finding}:{})})),opt.project,layout)
 return {...env,read:connect(mock(env.io),env.folder)}
}
for(const layout of ['tree','flat','partitioned'])test(layout+' opposing statements remain a conflict even with a repeated label and majority',async()=>{
 const {io,read}=await ready([a,a,b,null],layout),ops=[],n=io.files.size
 const query={...opt,tasks:[...opt.tasks,'item2']}
 const r=await connect.compareTasks(req=>{ops.push(req.task);return read(req)},query)
 assert.deepEqual(ops,[...query.tasks,...query.tasks.slice().reverse()])
 assert.equal(r.status,'conflict')
 assert.equal(r.applicableState,null)
 assert.equal(r.reviewRequired,true)
 assert.equal(r.authority,false)
 assert.deepEqual(r.sourceLabels,[{label:'ledger',tasks:query.tasks}])
 assert.ok(!/unapproved|private note|ledger/.test(JSON.stringify(r.modelInput)))
 assert.deepEqual(r.items[0].evidence,['private note'])
 assert.equal(io.files.size,n)
 assert.deepEqual(r,await require('../src/comparison')(read,query))
})
test('claim, period, scope and missing context independently change the result',async()=>{
 for(const [other,status,reason] of [[a,'consistent','in-window'],[{...a,source:'other'},'consistent','in-window'],
   [{...b,subject:'other'},'partial','different-subject'],[{...b,scope:'B'},'partial','different-scope'],
   [{...b,validFrom:'2026-09-01T00:00:00.000Z',validUntil:a.validFrom},'partial','expired'],
   [{subject:'note',state:'unknown'},'partial','unknown'],[null,'partial','unrecorded']]){
   const {read}=await ready([a,other]),r=await connect.compareTasks(read,opt)
   assert.equal(r.status,status)
   assert.equal(r.items[1].review.reason,reason)
   assert.equal(r.modelInput.applicableState,status==='consistent'?'absent':null)
 }
 const {read}=await ready([a,b])
 assert.equal((await connect.compareTasks(read,{...opt,at:a.validUntil})).status,'unresolved')
 assert.equal((await connect.compareTasks(read,{...opt,tasks:['item0']})).status,'single')
})
test('changing the first task while reading the second rejects the entire result',async()=>{
 const {write,read,run}=await ready([a,b])
 let changed=false
 const race=async r=>{
   const v=await read(r)
   if(!changed&&r.task==='item1'){
     changed=true
     const target={project:opt.project,task:'item0'}
     const {guard}=await run({op:'boot',...target})
     await write({op:'save',...target,data:{finding:b},guard})
   }
   return v
 }
 await assert.rejects(connect.compareTasks(race,opt),/COMPARISON_CHANGED/)
 assert.ok(changed)
})
test('do not carry a different project version across keys or accept partial reads',async()=>{
 const {read}=await ready([a,b])
 await assert.rejects(connect.compareTasks(async r=>{
   const v=await read(r)
   if(r.task==='item1')v.guard.project='b'.repeat(64)
   return v
 },opt),/COMPARISON_CHANGED/)
 await assert.rejects(connect.compareTasks(r=>r.task==='item1'?Promise.reject(Error('NO_ACCESS')):read(r),opt),/NO_ACCESS/)
})
test('no implicit expansion through tasks, untrusted instructions or mutation',async()=>{
 const deny=()=>assert.fail('read')
 for(const tasks of [[],['item0','item0'],Array.from({length:9},(_,i)=>'t'+i),['../task'],new Array(1)])
   await assert.rejects(connect.compareTasks(deny,{...opt,tasks}),/BAD_COMPARISON/)
 await assert.rejects(connect.compareTasks(deny,{...opt,allowWrite:true}),/BAD_COMPARISON/)
 const {read}=await ready([a,b]),query={...opt,tasks:opt.tasks.slice()}
 const r=await connect.compareTasks(req=>{query.tasks.pop();return read(req)},query)
 assert.deepEqual(r.items.map(x=>x.task),opt.tasks)
})
