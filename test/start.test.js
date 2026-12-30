'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const Fake=require('./drive-fake')
const connect=require('../cloud-agent-portable')
const driver='mcp__codex_apps__google_drive_'

test('start without read tools lists missing capabilities, no effect',async()=>{
  const r=await connect.start({},'folder')
  assert.equal(r.state,'unavailable')
  assert.equal(r.verified,false)
  assert.ok(r.capabilities.missing.includes('fetch'))
  assert.equal(r.authority,false)
})
test('start distinguishes no address, an empty folder and a failed listing',async()=>{
  const io=new Fake(),folder=io.mkdir('root','private'),tools=io.connector()
  assert.equal((await connect.start(tools)).state,'choose-folder')
  assert.equal((await connect.start(tools,folder)).state,'empty')
  assert.equal(io.counter,1)
  tools[driver+'list_folder_page']=async()=>({isError:true})
  await assert.rejects(connect.start(tools,folder),/DRIVE_UNCONFIRMED/)
  assert.equal(io.counter,1)
})
test('unrelated files, shared folders and missing layouts fail closed',async()=>{
  const io=new Fake()
  for(const k of ['unrelated','shared','layout','partial']){
    const folder=io.mkdir('root',k)
    if(k==='unrelated')io.add(folder,'personal.txt','x')
    if(k==='shared')io.files.get(folder).shared=true
    if(k==='layout')io.mkdir(folder,'CCA2.tasks.001')
    if(k==='partial')io.mkdir(folder,'CCA1.history.p.other')
    const before=io.counter
    await assert.rejects(connect.start(io.connector(),folder),/UNRECOGNIZED_FILE|PRIVATE_ITEM_REQUIRED|MISSING_LAYOUT|REVIEW_EXISTING_FOLDER/)
    assert.equal(io.counter,before)
  }
})
for(const layout of ['partitioned','flat'])test('start on '+layout+' requires selection and respects a block',async()=>{
  const x=await lab([{goal:'check',next:'old',status:'blocked'}],'문헌',layout)
  const api=x.io.connector(),n=x.io.counter
  for(const key of ['exec_command',driver+'upload_file',driver+'create_folder',driver+'update_file'])delete api[key]
  const url='https://drive.google.com/open?id='+x.folder
  const home=await connect.start(api,url)
  assert.equal(home.state,'choose-project')
  assert.equal(home.capabilities.write,false)
  assert.deepEqual(home.projects.items,['문헌'])
  assert.equal(home.ask,undefined)
  const r=await connect.start(api,url,{project:'문헌',task:'item0'})
  assert.equal(r.status,'blocked')
  assert.equal(r.next,null)
  assert.equal((await r.ask('다음 할 일은 “표 대조”로 저장해 줘.')).draft,undefined)
  assert.equal(x.io.counter,n)
})
test('an invalid or unknown selection never becomes a request to initialize',async()=>{
  const x=await lab([{goal:'check'}]),api=x.io.connector()
  await assert.rejects(connect.start(api,x.folder,{project:x.project,task:'missing'}),/NOT_FOUND/)
  await assert.rejects(connect.start(api,x.folder,{project:x.project,task:'item0',op:'init'}),/BAD_FOCUS/)
  await assert.rejects(connect.start(api,'root'),/BAD_TARGET/)
})
test('start runs with Web Crypto in an isolated host without shell or CommonJS',async()=>{
  const x=await lab([{goal:'test',status:'open',next:'first'}])
  const api=x.io.connector()
  delete api.exec_command
  const realm=require('node:vm').createContext({api,folder:x.folder,crypto:require('node:crypto').webcrypto,TextEncoder})
  const src=require('node:fs').readFileSync(require.resolve('../cloud-agent-portable'),'utf8')
  const ready=await require('node:vm').runInContext(src+'\nconnectCloudAgent.start(api,folder,{project:"sample",task:"item0"})',realm)
  assert.equal(ready.state,'ready')
  assert.equal(ready.next,'first')
  assert.equal(ready.capabilities.write,false)
})

test('one complete listing proves emptiness, including empty intermediate pages',async()=>{
  const io=new Fake(),folder=io.mkdir('root','test'),api=io.connector()
  assert.equal((await connect.start(api,folder)).state,'empty')
  assert.deepEqual([io.stats.metas,io.stats.pages],[1,1])
  const list=driver+'list_folder_page'
  api[list]=async q=>({structuredContent:q.page_token
    ?{files:[],incomplete_search:true}:{files:[],next_page_token:'more'}})
  await assert.rejects(connect.start(api,folder),/INCOMPLETE_LIST/)
  api[list]=async()=>({structuredContent:{files:[],next_page_token:'loop'}})
  await assert.rejects(connect.start(api,folder),/INCOMPLETE_LIST/)
})
test('start can reuse addresses but never accept saved authority or an old revision',async()=>{
  const {io,folder,project,run,write}=await lab([{goal:'sample',status:'active',next:'go'}])
  const api=io.connector(),task='item0',focus={project,thread:'check'}
  const t=await run({op:'boot',project,task})
  await write({op:'pin',...focus,task,guard:t.guard,data:{}})
  const cold=await connect.start(api,folder,focus,'open')
  const locations=cold.locations()
  assert.equal(locations.length,1)
  let searches=0
  api[driver+'search']=async()=>{searches++;return {isError:true}}
  const warm=await connect.start(api,folder,focus,'open',{locations,write:true})
  assert.deepEqual(warm.turn,cold.turn)
  assert.equal(warm.authority,false)
  assert.equal(searches,0)
  await write({op:'save',project,task,guard:t.guard,data:{next:'stop'}})
  await assert.rejects(connect.start(api,folder,focus,'open',{locations}),/STALE_CONTEXT/)
})

test('selection on an open folder uses a location, checks its parent and scans the current root',async()=>{
  const {io,folder,project,run,write}=await lab([{goal:'test',status:'active',next:'1'}])
  const task='item0',focus={project,thread:'book'}
  const t=await run({op:'boot',project,task})
  await write({op:'pin',...focus,task,guard:t.guard,data:{}})
  const api=io.connector()
  let roots=0,search=0
  const list=api[driver+'list_folder_page']
  api[driver+'list_folder_page']=q=>{if(q.url.endsWith('/'+folder))roots++;return list(q)}
  api[driver+'search']=async()=>{search++;return {isError:true}}
  const home=await connect.start(api,folder)
  assert.equal(home.state,'choose-project')
  roots=0
  const selected=await home.select(focus,'open')
  assert.equal(selected.next,'1')
  assert.deepEqual([roots,search],[1,0])
  io.files.get(folder).shared=true
  await assert.rejects(home.select(focus,'open'),/PRIVATE_ITEM_REQUIRED/)
})
