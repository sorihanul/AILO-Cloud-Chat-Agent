const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const connect=require('../cloud-agent')
const extension=require('../cloud-agent-extended')
const focus={project:'review',thread:'check'},task='item0'
const ns='mcp__codex_apps__google_drive_'
async function fixture(){
  const x=await lab([{goal:'test',status:'active',next:'A17'},{goal:'two',status:'blocked',next:'B00'}],focus.project)
  const a=await x.run({op:'boot',project:focus.project,task})
  const pin=await x.write({op:'pin',...focus,task,guard:a.guard,data:{quote:'private'}})
  const c=await x.run({op:'resume',...focus})
  const b=await x.run({op:'boot',project:focus.project,task:'item1'})
  await x.write({op:'pin',...focus,thread:'second',task:'item1',guard:b.guard,data:{quote:'two'}})
  x.io.stats={pages:0,reads:[],metas:0,uploads:0,moves:0}
  return {...x,loc:c.location,pin,b}
}
test('locations survive a host restart without exposing a conversation or bypassing the guard',async()=>{
  const {folder,io,loc,pin}=await fixture()
  const read=connect(io.connector(),folder,{focus})
  const old=await read('read')
  assert.equal(io.stats.pages,4)
  assert.deepEqual(old.guard,pin.guard)
  const routes=JSON.parse(JSON.stringify(read.locations()))
  assert.deepEqual(routes,[loc])
  assert.deepEqual(Object.keys(routes[0]).sort(),['bucket','folder','parent','version'])
  assert.deepEqual(await read('read'),old)
  assert.equal(io.stats.pages,7)
  const fresh=extension(io.connector(),folder,{locations:routes,focus})
  routes[0].parent='wrong'
  assert.deepEqual(await fresh('read'),old)
  assert.equal(io.stats.pages,10)
  const b=await fresh({op:'resume',...focus,thread:'second'})
  assert.equal(b.state,'blocked')
  assert.equal(b.candidate,undefined)
  assert.equal(fresh.locations().length,2)
  assert.equal(read.locations().length,1)
  fresh.clearLocations()
  assert.deepEqual(fresh.locations(),[])
  assert.equal(io.stats.uploads+io.stats.moves,0)
})
test('address book is bounded and ignores wrong roots, malformed rows and extra fields',async()=>{
  const {folder,io,loc}=await fixture()
  const rows=Array.from({length:512},(_,i)=>({...loc,bucket:'CCA2.tasks.'+i.toString(16).padStart(3,'0'),secret:'drop'}))
  const a=connect(io.connector(),folder,{locations:rows})
  assert.equal(a.locations().length,512)
  assert.ok(!JSON.stringify(a.locations()).includes('secret'))
  assert.throws(()=>connect(io.connector(),folder,{locations:[...rows,loc]}),/BAD_LOCATIONS/)
  const b=connect(io.connector(),folder,{locations:[null,{},false,{...loc,folder:'other'},{...loc,bucket:'CCA2.tasks.200'}]})
  assert.deepEqual(b.locations(),[])
})
test('optional metadata discovery is restricted to a single expected parent and exact bucket',async()=>{
  const {folder,io,loc}=await fixture()
  const tools=io.connector()
  let requests=[]
  tools[ns+'search']=async q=>{
    requests.push(q)
    return {structuredContent:{results:[io.info(loc.parent)]}}
  }
  const c=connect(tools,folder,{focus})
  const x=await c('run')
  assert.deepEqual(requests,[{item_type:'folder',topn:2,best_effort_fetch:false,
    special_filter_query_str:"'"+folder+"' in parents and name = '"+loc.bucket+"' and trashed = false"}])
  assert.equal(io.stats.pages,3)
  assert.deepEqual(await c('run'),x)
  assert.equal(requests.length,1)
  assert.deepEqual(await connect(tools,folder,{focus,discover:false})('run'),x)
  assert.equal(requests.length,1)
  assert.equal(io.stats.pages,10)
})
test('missing, partial, ambiguous and wrong-scope hints always use a full read',async()=>{
  const {folder,io,loc}=await fixture()
  const item=io.info(loc.parent)
  const tools=io.connector()
  for(const data of [null,{results:[]},{results:[item,item]},{results:[item],incompleteSearch:true},
    {results:[item],next_page_token:'more'},{results:[{...item,shared:true}]},
    {results:[{...item,parent_ids:['other']}]},{results:[{...item,title:'wrong'}]}]){
    const pages=io.stats.pages
    tools[ns+'search']=async()=>{if(!data)throw Error('offline');return {structuredContent:data}}
    const result=await connect(tools,folder,{focus})('read')
    assert.equal(result.task,task)
    assert.equal(io.stats.pages-pages,4)
  }
})
test('re-pin in the middle of a resume stops both standard and direct reads',async()=>{
  for(const direct of [false,true]){
    const {folder,io,loc,pin,write,b}=await fixture()
    const tools=io.connector(),fetch=tools[ns+'fetch']
    let done=false
    tools[ns+'fetch']=async arg=>{
      const r=await fetch(arg)
      if(!done && JSON.parse(r.structuredContent.content).key==='p.review.c.check'){
        done=true
        await write({op:'pin',...focus,task:'item1',guard:{...b.guard,conversation:pin.guard.conversation}})
      }
      return r
    }
    const c=connect(tools,folder,{focus,locations:direct?[loc]:[]})
    await assert.rejects(c('Continue'),/STALE_CONTEXT/)
    const current=await c('continue')
    assert.equal(current.state,'blocked')
    assert.equal(current.candidate,undefined)
    await assert.rejects(c({op:'resume',...focus,guard:pin.guard}),/STALE_CONTEXT/)
  }
})
test('late record failures are drained and prevent any model input',async()=>{
  const {folder,io,loc}=await fixture()
  const tools=io.connector(),fetch=tools[ns+'fetch']
  let finished=false
  tools[ns+'fetch']=async arg=>{
    const r=await fetch(arg)
    const k=JSON.parse(r.structuredContent.content).key
    if(k==='profile')throw Error('failed profile')
    if(k==='p.review.t.item0'){await new Promise(resolve=>setTimeout(resolve,5));finished=true}
    return r
  }
  await assert.rejects(connect(tools,folder,{focus,location:loc})('read'),/failed profile/)
  assert.ok(finished)
})
test('cached addresses are forgotten on relocation and replaced only by verified results',async()=>{
  const {folder,io,loc}=await fixture()
  const c=connect(io.connector(),folder,{focus,location:loc})
  const newer=io.mkdir(folder,loc.bucket)
  for(const id of [...io.children.get(loc.parent)])io.move(id,loc.parent,newer)
  io.children.get(folder).delete(loc.parent)
  io.files.delete(loc.parent)
  const a=await c('read')
  assert.equal(a.location.parent,newer)
  assert.deepEqual(c.locations(),[a.location])
  assert.equal(a.candidate,'A17')
})
