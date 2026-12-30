// Run the shipped core in two separate Node processes with a synthetic Drive.
// No online accounts, network or model calls. Output only the handoff examples.
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const fs=require('node:fs')
const Fake=require('../test/drive-fake')
const connect=require('../cloud-agent')
const project='Review',thread='sample'
async function write(){
  const io=new Fake(),folder=io.mkdir('root','isolated')
  const writer=connect(io.connector(),folder,{write:true})
  const create=x=>writer({...x,allowWrite:true})
  const profile=await create({op:'init',data:{name:'River',role:'자료 검토'}})
  const p=await create({op:'create',project,data:{goal:'원문 대조',constraints:['공개 금지']},guard:profile.guard})
  const scopes=[]
  for(const [i,status] of ['active','blocked','done','open','cancelled','active'].entries()){
    const task='t'+i,key=thread+i
    const next=['A17','Z93','B71','G29','C14','Q36'][i]
    const t=await create({op:'create',project,task,guard:p.guard,data:{goal:'수치 대조',status,next,
      pending:status==='blocked'?'원본 도착 전 보류':'추가 자료 미정',evidence:['표'+i]}})
    const pin=await create({op:'pin',project,task,thread:key,guard:t.guard,
      data:{quote:'원문을 유지해',note:i===5?'이전 제안은 K88':'별도 검토 후보',origin:'source'+i}})
    scopes.push({project,thread:key,task,guard:pin.guard,status,next})
  }
  // Carry only the bounded address list to a fresh host. Never share a client.
  const track=connect(io.connector(),folder,{discover:false})
  for(const {project,thread} of scopes) await track({op:'resume',project,thread})
  const locations=track.locations()
  assert.ok(locations.length>0 && locations.length<=scopes.length)
  return {folder,scopes,locations,files:[...io.files],children:[...io.children].map(([k,v])=>[k,[...v]])}
}
async function read(data){
  const io=new Fake()
  io.files=new Map(data.files)
  io.children=new Map(data.children.map(([k,v])=>[k,new Set(v)]))
  const tools=io.connector()
  for(const name of ['create_folder','update_file','upload_file']) delete tools['mcp__codex_apps__google_drive_'+name]
  const results=[]
  for(const {project,thread,task,guard,status,next} of data.scopes){
    const ask=connect(tools,data.folder,{focus:{project,thread},locations:data.locations})
    const before=io.stats.pages
    const r=await ask('다음 진행해')
    assert.equal(io.stats.pages-before,3)
    assert.deepEqual(r.guard,guard)
    assert.equal(r.authority,false)
    assert.equal(r.task,task)

    assert.ok(r.modelInput.handoff.includes('공개 금지'))
    const state=status==='blocked'?'blocked':['done','cancelled'].includes(status)?'closed':'open'
    assert.equal(r.state,state)
    assert.equal(r.modelInput.handoff.includes(next),state==='open')
    assert.equal(r.candidate,state==='open'?next:undefined)
    const j=await ask({op:'resume',project,thread,format:'json'})
    assert.equal(j.modelInput.memory.task.next,state==='open'?next:undefined)
    assert.equal(j.modelInput.memory.conversation.target,task)
    results.push({input:r.modelInput,expected:state==='open'?next:state.toUpperCase()})
  }
  assert.equal(io.stats.uploads+io.stats.moves,0)
  return results
}
async function main(){
  if(process.argv[2]==='read'){
    const result=await read(JSON.parse(fs.readFileSync(0,'utf8')))
    console.log(JSON.stringify(result))
  } else {
    const data=await write()
    const child=spawnSync(process.execPath,[__filename,'read'],{input:JSON.stringify(data),encoding:'utf8'})
    if(child.status!==0)throw Error(child.stderr)
    const results=JSON.parse(child.stdout)
    assert.equal(results.length,6)
    console.log(process.argv.includes('--json')?child.stdout:'6/6 independent process handoffs in both formats, restored locations, zero reader writes')
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
