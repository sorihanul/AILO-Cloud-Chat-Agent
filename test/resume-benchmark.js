// Synthetic, local only. Generate valid sibling envelopes without paying for
// repeated remote writes. Count structured connector payloads, not HTTP bytes.
const assert=require('node:assert/strict')
const Fake=require('./drive-fake')
const cca=require('../cca')
const connect=require('../cloud-agent')
const bytes=x=>Buffer.byteLength(typeof x==='string'?x:JSON.stringify(x))
function group(key){
  let h=2166136261
  for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619)
  return 'CCA2.tasks.'+(h&511).toString(16).padStart(3,'0')
}
async function run(measure){
  const io=new Fake(1000),folder=io.mkdir('root','test'),project='p',task='0',thread='session'
  const write=r=>cca({folder,allowWrite:true,...r},io)
  const a=await write({op:'init',layout:'partitioned',data:{name:'테스트',role:'연구원'}})
  const p=await write({op:'create',project,guard:a.guard,data:{goal:'크기 확인'}})
  const t=await write({op:'create',project,task,guard:p.guard,data:{goal:'시험',status:'active',next:'확인'}})
  const pin=await write({op:'pin',project,task,thread,guard:t.guard,
    data:{quote:'표본을 다시 확인해',note:'확인 중',decision:'원문 유지',origin:'회의 1'}})
  const buckets=new Map()
  for(const id of io.children.get(folder)){
    const name=io.files.get(id).title
    if(name.startsWith('CCA2.tasks.')) buckets.set(name,id)
  }
  function sibling(key,parent,i,body){
    const dir=io.mkdir(parent,'CCA1.history.'+key)
    const raw=JSON.stringify({version:'0.2.0',folder,agent:a.guard.agent,dir,key,rev:1,
      previous:null,at:new Date(1700000000000+i).toISOString(),body})
    io.add(parent,'CCA1.live.'+key+'.1.'+io.sha256(raw)+'.json',raw)
  }
  let reference,locations=[]
  async function probe(focus,mode){
    const api={},metrics={calls:0,lists:0,rootPages:0,bytes:0}
    for(const [k,fn] of Object.entries(io.connector())){
      if(!/_(fetch|list_folder_page|get_file_metadata)$/.test(k))continue
      api[k]=async q=>{
        const r=await fn(q)
        metrics.calls++
        metrics.bytes+=bytes(r.structuredContent)
        if(k.endsWith('_list_folder_page')){
          metrics.lists++
          if(q.url.endsWith('/'+folder)) metrics.rootPages++
        }
        return r
      }
    }
    const ask=connect(api,folder,{focus:{project,...focus},locations:mode==='restored'?locations:[]})
    const result=await ask('다음 진행해')
    assert.equal(result.state,'open')
    assert.equal(result.authority,false)
    assert.equal(result.candidate,'확인')
    assert.equal(result.guard.task,t.guard.task)
    if(focus.thread){
      assert.deepEqual(result.guard,pin.guard)
      if(!reference)reference=result.modelInput
      assert.deepEqual(result.modelInput,reference)
      if(!locations.length)locations=JSON.parse(JSON.stringify(ask.locations?.()??[]))
    }
    return {...metrics,handoff:bytes(result.modelInput.handoff)}
  }
  async function sample(tasks,projects){
    if(measure)return measure({io,folder,project,task,thread,tasks,projects,bytes})
    const named=await probe({task},'named')
    const full=await probe({thread},'full')
    const restored=await probe({thread},'restored')
    if(locations.length){
      assert.ok(restored.rootPages*2===full.rootPages)
      assert.ok(restored.bytes<full.bytes)
    }
    console.log(JSON.stringify({tasks,projects,named,full,restored}))
  }
  for(let i=1;i<100000;i++){
    const key='p.p.t.'+i,g=group(key)
    if(!buckets.has(g))buckets.set(g,io.mkdir(folder,g))
    sibling(key,buckets.get(g),i,{goal:'Sample '+i,status:'active',next:'step '+i})
    if([100,1000,10000,100000].includes(i+1))await sample(i+1,1)
  }
  for(let i=1;i<250;i++)sibling('p.q'+i,folder,i,{goal:'sample'})
  await sample(100000,250)
}
module.exports=run
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
