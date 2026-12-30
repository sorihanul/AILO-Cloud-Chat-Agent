const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,c,s,project}=require('./survival-lab')
const reader=require('../cloud-agent-reader'),standard=require('../cloud-agent-portable')
const fs=require('node:fs')
for(const layout of ['tree','flat','partitioned']){
 test(layout+' single-file reader matches the full reader',async()=>{
   const {io,folder,pin,q,write}=await fixture(layout)
   const tools=mock(io),read=reader(tools,folder)
   const n=io.counter
   const home=await reader.start(tools,folder)
   assert.equal(home.capabilities.write,false)
   assert.equal(home.state,'choose-project')
   for(const focus of [s,c]){
     const a=await home.select(focus,'다음 진행해')
     const b=await standard.start(tools,folder,focus,'다음 진행해')
     assert.deepEqual(a.turn,b.turn)
     assert.deepEqual(await a.ask('what next','json'),await b.ask('what next','json'))
     assert.deepEqual(await read({op:'resume',...focus}),await standard(tools,folder)({op:'resume',...focus}))
   }
   assert.equal(io.counter,n)
   await write(q)
   await assert.rejects(read({op:'resume',...c,guard:pin.guard}),/STALE_CONTEXT/)
   assert.equal((await read({op:'resume',...c})).candidate,'new')
   await assert.rejects(read({op:'boot',...s,expectedHash:pin.guard.task}),/STALE_CANDIDATE/)
 })
 test(layout+' read-only connection refuses all mutations including natural language drafts',async()=>{
   const {io,folder,q}=await fixture(layout)
   const tools=mock(io)
   for(const n of ['create_folder','upload_file','update_file'])
     tools['mcp__codex_apps__google_drive_'+n]=()=>assert.fail('write callback')
   assert.throws(()=>reader(tools,folder,{write:true}),/READER_ONLY/)
   const r=reader(tools,folder)
   const n=io.counter
   for(const op of ['init','create','save','saveLinked','saveBatch','restore','restoreBackup','pin','repair','reindex','refresh','compact'])
     await assert.rejects(r({...q,op,allowWrite:true}),/READER_ONLY/)
   await assert.rejects(r({op:'boot',project}),/READER_ONLY/)
   const ready=await reader.start(tools,folder,c,'다음 작업을 "다시"로 저장해')
   assert.equal(ready.turn.draft,undefined);assert.equal(ready.turn.commit,undefined)
   assert.equal(io.counter,n)
 })
}
test('reader from the distribution needs no module loader or writer',async()=>{
 const source=fs.readFileSync(require.resolve('../cloud-agent-reader'),'utf8')
 assert.ok(Buffer.byteLength(source)<50000)
 assert.ok(!source.includes('fs.writeFileSync'))
 const {io,folder}=await fixture('tree')
 const tools=mock(io)
 for(const key of Object.keys(tools))if(!/_(get_file_metadata|list_folder_page|fetch)$/.test(key))delete tools[key]
 const api=new Function('require','module',source+';return connectCloudAgent')()
 const r=await api.start(tools,folder,c,'다음 진행해')
 assert.equal(r.turn.next,'old')
})
