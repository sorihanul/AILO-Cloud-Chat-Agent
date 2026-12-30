// Same synthetic partitioned fixture for each arm. Count local Drive
// interface calls and listed metadata only. No account or clock comparison.
'use strict'
const assert=require('node:assert/strict')
const Fake=require('./drive-fake')
const cca=require('../cca')
function bucket(key){
  let h=2166136261
  for(const c of key) h=Math.imul(h^c.charCodeAt(0),16777619)
  return 'CCA2.tasks.'+(h&511).toString(16).padStart(3,'0')
}
async function measure(size,arm){
  const io=new Fake(1000),folder=io.mkdir('root','test'),project='p',task='0',thread='session'
  const write=r=>cca({folder,allowWrite:true,...r},io)
  const a=await write({op:'init',layout:'partitioned',data:{name:'A',role:'review'}})
  const p=await write({op:'create',project,guard:a.guard,data:{goal:'test'}})
  const items=[]
  for(let i=0;i<8;i++){
    const t=await write({op:'create',project,task:String(i),guard:p.guard,
      data:{goal:'work',status:'active',next:'old',evidence:['keep']}})
    items.push({task:String(i),guard:t.guard,data:{next:'new'}})
  }
  const pin=await write({op:'pin',project,task,thread,guard:items[0].guard,data:{quote:'keep'}})
  const buckets=new Map()
  for(const id of io.children.get(folder)){
    const name=io.files.get(id).title
    if(name.startsWith('CCA2.tasks.'))buckets.set(name,id)
  }
  for(let i=8;i<size;i++){
    const key='p.p.t.'+i,name=bucket(key)
    if(!buckets.has(name))buckets.set(name,io.mkdir(folder,name))
    const parent=buckets.get(name),dir=io.mkdir(parent,'CCA1.history.'+key)
    const raw=JSON.stringify({version:'0.2.0',folder,agent:a.guard.agent,dir,key,rev:1,
      previous:null,at:new Date(1700000000000+i).toISOString(),body:{goal:'work',status:'active',next:'old'}})
    io.add(parent,'CCA1.live.'+key+'.1.'+io.sha256(raw)+'.json',raw)
  }
  let listBytes=0
  const meta=io.meta.bind(io),list=io.list.bind(io)
  io.meta=id=>{
    const m=meta(id),raw=io.files.get(id)?.raw
    if(raw)m.sha256_checksum=io.sha256(raw)
    return m
  }
  io.list=(...a)=>{
    const p=list(...a)
    listBytes+=Buffer.byteLength(JSON.stringify(p))
    return p
  }
  io.stats={pages:0,metas:0,reads:[],uploads:0,moves:0}
  const memo={note:'done'}
  const save=async q=>{
    const r=await write({project,...q})
    assert.equal(r.confirmed,true)
    return r
  }
  if(arm==='save+pin'){
    const t=await save({op:'save',...items[0]})
    await save({op:'pin',task,thread,guard:{...t.guard,conversation:pin.guard.conversation},data:{quote:'keep',...memo}})
  }else if(arm==='linked'){
    await save({op:'saveLinked',...items[0],guard:pin.guard,thread,memo})
  }else if(arm==='separate'){
    for(const row of items)await save({op:'save',...row})
  }else await save({op:'saveBatch',items})
  const {pages,metas,reads,uploads,moves}=io.stats
  const stats={calls:pages+metas+reads.length+uploads+moves,pages,listBytes,reads:reads.length,uploads,moves}
  if(arm==='linked'||arm==='save+pin'){
    const b=await cca({folder,op:'resume',project,thread,format:'json'},io)
    assert.equal(b.candidate,'new')
    assert.equal(b.modelInput.memory.conversation.quote,'keep')
  }else for(const item of items){
    const b=await cca({folder,op:'boot',project,task:item.task},io)
    assert.equal(b.task.rev,2)
    assert.equal(b.task.next,'new')
  }
  return stats
}
async function main(){
  for(const size of [100,1000,10000,100000]){
    for(const [left,right] of [['save+pin','linked'],['separate','batch']]){
      const a=await measure(size,left),b=await measure(size,right)
      assert.equal(a.moves,b.moves)
      assert.equal(a.uploads,b.uploads)
      assert.ok(b.calls<a.calls && b.reads<a.reads)
      assert.ok(b.listBytes<a.listBytes && b.pages<a.pages)
      console.log(JSON.stringify({size,[left]:a,[right]:b}))
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
