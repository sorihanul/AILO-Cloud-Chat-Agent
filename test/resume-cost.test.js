const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const connect=require('../cloud-agent')
const project='review',task='item0',thread='check'
const focus={project,thread}
async function setup(layout='partitioned'){
  const x=await lab([{goal:'test',status:'active',next:'K17'}],project,layout)
  const t=await x.run({op:'boot',project,task})
  const pin=await x.write({op:'pin',...focus,task,guard:t.guard,data:{quote:'unchanged'}})
  x.io.stats={pages:0,metas:0,reads:[],uploads:0,moves:0}
  return {...x,t,pin}
}
for(const layout of ['flat','partitioned'])test(layout+' resume reads each body once with complete guards',async()=>{
  const {io,folder,pin}=await setup(layout)
  const r=await connect(io.connector(),folder,{focus})('Continue')
  assert.deepEqual(r.guard,pin.guard)
  assert.equal(r.candidate,'K17')
  const s=io.stats
  assert.equal(s.reads.length,4)
  assert.equal(new Set(s.reads).size,4)
  assert.equal(s.metas,7)
  assert.equal(s.pages,layout==='flat'?2:4)
  assert.equal(s.uploads+s.moves,0)
})
for(const target of ['profile','project','task','permission','corrupt'])test('change after bookmark read blocks resume: '+target,async()=>{
  const {io,folder,write,t,p,a}=await setup()
  const tools=io.connector(),k='mcp__codex_apps__google_drive_fetch',fetch=tools[k]
  let observed=false
  tools[k]=async arg=>{
    const r=await fetch(arg)
    if(!observed&&JSON.parse(r.structuredContent.content).key==='p.review.c.check'){
      observed=true
      if(target==='profile')await write({op:'save',guard:a.guard,data:{role:'new'}})
      if(target==='project')await write({op:'save',project,guard:p.guard,data:{constraints:['stop']}})
      if(target==='task')await write({op:'save',project,task,guard:t.guard,data:{status:'blocked'}})
      if(target==='permission')io.files.get(folder).shared=true
      if(target==='corrupt')io.find(folder,'CCA1.live.p.review.1.').raw+=' '
    }
    return r
  }
  await assert.rejects(connect(tools,folder,{focus})('Continue'),/STALE_CONTEXT|PRIVATE_ITEM_REQUIRED|CORRUPT_RECORD/)
  assert.ok(observed)
})
test('raw boot cannot opt out of validating the shared records',async()=>{
  const x=await setup()
  x.io.find(x.folder,'CCA1.live.profile.').raw+=' '
  await assert.rejects(x.run({op:'boot',...focus,bookmarkPass:true}),/CORRUPT_RECORD/)
  await assert.rejects(x.run({op:'resume',...focus}),/CORRUPT_RECORD/)
})

test('a serialized partition address saves a root scan but never a version check',async()=>{
  const {io,folder}=await setup()
  const a=await connect(io.connector(),folder,{focus})('read')
  const location=JSON.parse(JSON.stringify(a.location))
  assert.ok(location.parent)
  assert.ok(!JSON.stringify(a.modelInput).includes(location.parent))
  const b=await connect(io.connector(),folder,{focus,location})('read')
  assert.deepEqual(b,a)
  assert.equal(io.stats.pages,7)
  const fromElsewhere={...location,folder:'other'}
  assert.deepEqual(await connect(io.connector(),folder,{focus,location:fromElsewhere})('read'),a)
  assert.equal(io.stats.pages,11)
})
test('a location never grants read access to another folder or another record',async()=>{
  const x=await setup()
  const a=await x.run({op:'resume',...focus})
  const foreign=x.io.mkdir(x.io.mkdir('root','unrelated'),a.location.bucket)
  const list=x.io.list
  x.io.list=function(parent,token){assert.notEqual(parent,foreign);return list.call(this,parent,token)}
  for(const hint of [{parent:foreign},{parent:'missing'},{bucket:'other'},{op:'save'},{parent:'root'}]){
    const b=await x.run({op:'resume',...focus,location:{...a.location,...hint}})
    assert.deepEqual(b,a)
  }
  assert.equal(x.io.stats.uploads+x.io.stats.moves,0)
})
test('duplicates must be reconciled even if the cached location is still valid',async()=>{
  const x=await setup(),a=await x.run({op:'resume',...focus}),{bucket,parent}=a.location
  const other=x.io.mkdir(x.folder,bucket)
  for(const id of x.io.children.get(parent)){
    const file=x.io.files.get(id)
    if(file.title.includes('.c.check'))x.io.add(other,file.title,file.raw)
  }
  await assert.rejects(x.run({op:'resume',...focus,location:a.location}),/BUCKET_KEY_CONFLICT/)
})
test('an empty previous partition falls back without guessing a target',async()=>{
  const x=await setup(),a=await x.run({op:'resume',...focus}),{bucket,parent}=a.location
  const other=x.io.mkdir(x.folder,bucket)
  for(const id of [...x.io.children.get(parent)])x.io.move(id,parent,other)
  const b=await x.run({op:'resume',...focus,location:a.location})
  assert.deepEqual(b.modelInput,a.modelInput)
  assert.equal(b.location,undefined)
})
test('non-private bucket, changed link, stale task and corrupt profile still block direct reads',async()=>{
  for(const change of ['shared','link','task','profile','scope']){
    const x=await setup()
    const a=await x.run({op:'resume',...focus})
    if(change==='shared')x.io.files.get(a.location.parent).shared=true
    if(change==='link')await x.write({op:'pin',...focus,task,guard:a.guard,data:{note:'changed'}})
    if(change==='task')await x.write({op:'save',project,task,guard:a.guard,data:{next:'wrong'}})
    if(change==='profile')x.io.find(x.folder,'CCA1.live.profile.').raw+=' '
    if(change==='scope')await x.write({op:'save',project,guard:a.guard,data:{constraints:['wait']}})
    await assert.rejects(x.run({op:'resume',...focus,guard:a.guard,location:a.location}),
      /PRIVATE_ITEM_REQUIRED|STALE_CONTEXT|CORRUPT_RECORD/)
  }
})
test('a direct read still catches a change between the two stages',async()=>{
  const x=await setup(),a=await x.run({op:'resume',...focus})
  const tools=x.io.connector(),k='mcp__codex_apps__google_drive_fetch',fetch=tools[k]
  let changed=false
  tools[k]=async q=>{
    const r=await fetch(q)
    if(!changed){
      assert.equal(JSON.parse(r.structuredContent.content).key,'p.review.c.check')
      changed=true
      await x.write({op:'save',project,guard:x.p.guard,data:{constraints:['stop']}})
    }
    return r
  }
  await assert.rejects(connect(tools,x.folder,{focus,location:a.location})('read'),/STALE_CONTEXT/)
  assert.ok(changed)
})
