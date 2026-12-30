const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,c}=require('./survival-lab')
const reader=require('../cloud-agent-reader'),portable=require('../cloud-agent-portable')
async function data(layout='tree'){
  const x=await fixture(layout),{io,folder}=x
  const tools=mock(io),stats=[]
  for(const [key,fn] of Object.entries(tools))tools[key]=async args=>{stats.push(key);return fn(args)}
  const fresh=(mod=reader)=>mod.handoff(mod(tools,folder),c)
  const ticket=await fresh(portable).send()
  const baseline=stats.length
  stats.length=0
  return {...x,ticket,stats,baseline,fresh,tools}
}
for(const layout of ['flat','partitioned','tree'])test('new reader, existing handoff: '+layout,async()=>{
  const {ticket,fresh,stats,baseline,tools,folder}=await data(layout)
  const x=await fresh().receive(ticket,{format:'json',text:'check'})
  assert.equal(x.authority,false)
  assert.equal(x.modelInput.memory.task.next,'old')
  assert.equal(x.modelInput.memory.conversation.taskHash,ticket.versions.task)
  assert.equal(stats.filter(k=>k.endsWith('_fetch')).length,4)
  if(layout==='tree'){assert.ok(stats.length<=18);assert.ok(stats.length<baseline)}
  const r=await reader(tools,folder)({op:'resume',...c,format:'json'})
  assert.deepEqual(x.modelInput.memory,r.modelInput.memory)
  assert.deepEqual((await fresh(portable).receive(ticket)).modelInput.scope,{project:c.project,task:ticket.task})
})
for(const key of ['profile','project','task','conversation'])
 test('pinned read rejects changed '+key+' before fetching any body',async()=>{
  const {ticket,stats,fresh}=await data()
  ticket.versions[key]='0'.repeat(64)
  await assert.rejects(fresh().receive(ticket),/HANDOFF_CHANGED/)
  assert.ok(!stats.some(k=>k.endsWith('_fetch')))
 })
test('a potentially valid task cannot override the actual link',async()=>{
 const {ticket,fresh,io,folder,tools}=await data()
 const other=await reader(tools,folder)({op:'boot',project:c.project,task:'item1'})
 ticket.task='item1'
 ticket.versions.task=other.guard.task
 await assert.rejects(fresh().receive(ticket),/STALE_CONTEXT/)
})
test('pin checks history identity, privacy and the final live file',async()=>{
 for(const fault of ['copy','shared','moved']){
  const {ticket,io,fresh}=await data()
  const h=[...io.files.values()].find(m=>m.title==='CCA1.history.p.sample.c.memo')
  if(fault==='copy')io.mkdir(h.parent_ids[0],h.title)
  if(fault==='shared')h.shared=true
  if(fault==='moved'){
   const meta=io.meta.bind(io)
   let n=0
   io.meta=id=>{
    const m=meta(id)
    if(m.title.startsWith('CCA1.live.p.sample.c.memo.')&&++n===2)m.parent_ids=[h.id]
    return m
   }
  }
  await assert.rejects(fresh().receive(ticket),/BUCKET_KEY_CONFLICT|PRIVATE_ITEM_REQUIRED|STALE_CONTEXT/)
 }
})
test('untrusted ticket prevents a stale linked save from looking current',async()=>{
 const {ticket,fresh,write,q}=await data()
 await write(q)
 await assert.rejects(fresh().receive(ticket),/HANDOFF_CHANGED/)
 const next=await fresh().send()
 assert.ok((await fresh().receive(next)).checkReading({task:next.task,state:'open',next:'new'}).match)
})
