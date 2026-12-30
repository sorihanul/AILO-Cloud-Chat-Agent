const assert=require('node:assert/strict')
const test=require('node:test')
const {fixture,mock,c,s}=require('./survival-lab')
const reader=require('../cloud-agent-reader'),portable=require('../cloud-agent-portable')
const tree=require('../src/tree')
const ns='mcp__codex_apps__google_drive_'
const question={op:'resume',...c,format:'json'}
const wait=ms=>new Promise(done=>setTimeout(done,ms))

async function setup(options={},engine=reader){
  const x=await fixture('tree'),{io,folder}=x
  const find=prefix=>[...io.files.values()].find(m=>m.title.startsWith(prefix))
  const head=find('CCA1.live.p.sample.c.memo.')
  let sums=true
  const meta=io.meta.bind(io)
  io.meta=id=>{
    const m=meta(id),raw=io.files.get(id)?.raw
    if(sums&&raw)m.sha256_checksum=io.sha256(raw)
    return m
  }
  const tools=mock(io)
  const counts={search:0,list:0,meta:0,fetch:0}
  tools[ns+'search']=async()=>({structuredContent:{results:[]}})
  for(const [key,short] of Object.entries({list_folder_page:'list',get_file_metadata:'meta',fetch:'fetch',search:'search'})){
    const method=tools[ns+key]
    tools[ns+key]=async arg=>{counts[short]++;return method(arg)}
  }
  const reset=()=>{for(const k of Object.keys(counts))counts[k]=0}
  const open=()=>engine(tools,folder,options)
  return {...x,open,r:open(),find,head,counts,reset,noSums:()=>{sums=false},tools}
}
for(const mod of [reader,portable])test('tree route remains local, bounded and disposable '+(mod===reader?'reader':'portable'),async()=>{
  const {r,counts,reset,open}=await setup({},mod)
  const a=await r(question),base={...counts}
  assert.equal(base.fetch,4);assert.equal(base.search,1)
  reset()
  assert.deepEqual(await r(question),a)
  assert.deepEqual(counts,{search:0,list:base.list-3,meta:base.meta,fetch:0})
  assert.deepEqual(r.locations(),[])
  r.clearRecords()
  reset()
  assert.deepEqual(await r(question),a)
  assert.deepEqual(counts,base)
  reset()
  assert.deepEqual(await open()(question),a)
  assert.deepEqual(counts,base)
})
test('opt out of reuse removes all routing shortcuts',async()=>{
  const {r,counts,reset}=await setup({reuseRecords:false})
  const a=await r(question),base={...counts}
  reset()
  assert.deepEqual(await r(question),a)
  assert.deepEqual(counts,base)
})
test('missing checksum takes the full path and rereads all bodies',async()=>{
  const {r,noSums,counts,reset}=await setup()
  const a=await r(question)
  noSums();reset()
  assert.deepEqual(await r(question),a)
  assert.equal(counts.fetch,4)
})
test('moving both old heads to history follows the fresh binding only',async()=>{
  const {r,q,write,pin}=await setup()
  const a=await r(question)
  await write(q)
  const b=await r(question)
  assert.equal(a.candidate,'old')
  assert.equal(b.candidate,'new')
  assert.equal(b.modelInput.memory.conversation.note,'new note')
  assert.equal(b.guard.task,b.modelInput.memory.conversation.taskHash)
  await assert.rejects(r({...question,guard:pin.guard}),/STALE_CONTEXT/)
})
test('no conversation route can select another key or accept a caller guard',async()=>{
  const {r}=await setup()
  const a=await r(question)
  await assert.rejects(r({...question,thread:'absent'}),/NOT_FOUND/)
  await assert.rejects(r({...question,guard:{...a.guard,agent:'different'}}),/WRONG_AGENT/)
  await assert.rejects(r({...question,guard:{...a.guard,project:'0'.repeat(64)}}),/STALE_CONTEXT/)
  assert.equal((await r({op:'resume',...s})).candidate,'old')
})
for(const defect of ['duplicate-head','duplicate-directory','moved-branch','shared-root','shared-ancestor','shared-record','changed-record','bad-page','replaced-profile','mixed-layout'])
test('tree warm route rechecks '+defect,async()=>{
  const {r,find,folder,io,head}=await setup()
  await r(question)
  const [group,bucket]=tree.path('p.sample.c.memo')
  const f=find(group),p=find(bucket),h=find('CCA1.history.p.sample.c.memo')
  if(defect==='duplicate-head')io.add(p.id,head.title,head.raw)
  if(defect==='duplicate-directory')io.mkdir(p.id,h.title)
  if(defect==='moved-branch')io.move(p.id,f.id,folder)
  if(defect==='shared-root')io.files.get(folder).shared=true
  if(defect==='shared-ancestor')f.shared=true
  if(defect==='shared-record')head.permissions.push({type:'user',role:'reader'})
  if(defect==='changed-record')head.raw+=' '
  if(defect==='bad-page'){
    const list=io.list.bind(io)
    io.list=(id,t)=>{const v=list(id,t);if(id===p.id)v.incompleteSearch=true;return v}
  }
  if(defect==='replaced-profile')find('CCA4.history.profile').title='CCA2.history.profile'
  if(defect==='mixed-layout')io.mkdir(folder,'CCA2.tasks.123')
  await assert.rejects(r(question),/CONFLICT|DUPLICATE|PRIVATE_ITEM|NON_OWNER|INCOMPLETE_LIST|CORRUPT|WRONG_BRANCH|UNRECOGNIZED|STALE_CONTEXT/)
})
test('parallel sibling reads have bounded fanout and preserve paged results',async()=>{
  const {r,io,folder}=await setup()
  const before=await r(question)
  io.pageSize=1
  const list=io.list.bind(io),live=new Set()
  let peak=0
  io.list=async(id,t)=>{
    assert.ok(!live.has(id),'pages in one directory must stay sequential')
    live.add(id);peak=Math.max(peak,live.size)
    await wait(id===folder?1:3)
    live.delete(id)
    return list(id,t)
  }
  assert.deepEqual(await r(question),before)
  assert.ok(peak>=2&&peak<=3)
  assert.equal(live.size,0)
})
test('a failed sibling drains the others and does not fetch partial results',async()=>{
  const {r,io,folder,counts,reset}=await setup()
  const before=await r(question)
  reset()
  const list=io.list.bind(io)
  let started=0,finished=0
  io.list=async(id,t)=>{
    if(id===folder)return list(id,t)
    if(++started===1)throw Error('PAGE_UNAVAILABLE')
    await wait(12)
    finished++
    return list(id,t)
  }
  await assert.rejects(r(question),/PAGE_UNAVAILABLE/)
  assert.ok(started>=2)
  assert.equal(finished,started-1)
  assert.equal(counts.fetch,0)
  io.list=list
  assert.deepEqual(await r(question),before)
})

for(const key of ['p.sample','p.sample.t.item0','p.sample.c.memo'])
test('colliding history fails with or without a previous read: '+key,async()=>{
  const {r,open,io,find,q,write}=await setup()
  await r(question)
  const h=find('CCA1.history.'+key)
  io.mkdir(h.parent_ids[0],h.title)
  const n=io.counter
  for(const request of [r,open()])await assert.rejects(request(question),/BUCKET_KEY_CONFLICT/)
  await assert.rejects(write(q),/BUCKET_KEY_CONFLICT/)
  assert.equal(io.counter,n)
})
test('a duplicate between the first head and authoritative scan is rejected',async()=>{
  const {r,io,find,folder}=await setup()
  const h=find('CCA1.history.p.sample.c.memo')
  const list=io.list.bind(io)
  let roots=0
  io.list=(id,t)=>{
    if(id===folder&&++roots===2)io.mkdir(h.parent_ids[0],h.title)
    return list(id,t)
  }
  await assert.rejects(r(question),/BUCKET_KEY_CONFLICT/)
})
test('clearing the cache in flight does not republish an old hint',async()=>{
  const {r,io,head,reset,counts}=await setup()
  const meta=io.meta.bind(io)
  let once=true
  io.meta=id=>{
    if(once && id===head.id){once=false;r.clearRecords()}
    return meta(id)
  }
  const a=await r(question)
  reset()
  assert.deepEqual(await r(question),a)
  assert.equal(counts.search,1)
  assert.equal(counts.fetch,1)
})
test('first-pass link is checked again even on a checksum hit',async()=>{
  const {r,io,head}=await setup()
  await r(question)
  const meta=io.meta.bind(io)
  let n=0
  io.meta=id=>{
    const m=meta(id)
    if(id===head.id&&++n===2)m.sha256_checksum='f'.repeat(64)
    return m
  }
  await assert.rejects(r(question),/CORRUPT_RECORD/)
  assert.equal(n,2)
})
