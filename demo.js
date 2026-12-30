// No network calls. Run with "node demo.js" or "node demo.js --scale".
const cca = require('./cca')
const Fake = require('./test/drive-fake')
const assert = require('node:assert/strict')

async function main() {
  const io = new Fake()
  const agents = []
  for (const [name,role,goal,next] of [
    ['모래','연구원','논문 검토','표 2의 표본 수 확인'],
    ['나무','개발자','회귀 시험','누락된 입력 예제 추가']
  ]) {
    const folder = io.mkdir('root',name)
    const common = {folder,allowWrite:true}
    const a = await cca({...common,op:'init',data:{name,role}},io)
    const p = await cca({...common,op:'create',guard:a.guard,project:'예제',data:{goal}},io)
    const where = {folder,project:'예제',task:'01'}
    await cca({...common,...where,op:'create',guard:p.guard,data:{goal,status:'active',next}},io)
    agents.push(where)
  }
  for (const where of agents) {
    const {profile,task} = await cca({...where,op:'boot'},io)
    console.log(profile.name,profile.role,'→',task.goal,'→',task.next)
  }
  if (!process.argv.includes('--scale')) return
  // Add valid revisions to history through the same real save path, and
  // measure only a fresh boot. No simulated latencies or token estimates.
  const where = agents[0]
  const start = await cca({...where,op:'boot'},io)
  let guard = start.guard
  for (let i=2; i<=100000; i++) {
    const saved = await cca({...where,op:'save',allowWrite:true,guard,
      data:{goal:'논문 검토',status:'active',next:'표 '+i+' 검토'}},io)
    guard = saved.guard
    if (![1000,10000,100000].includes(i)) {
      if (i % 1000 === 0) io.stats.reads=[]
      continue
    }
    io.stats = {pages:0,metas:0,reads:[],uploads:0,moves:0}
    const boot = await cca({...where,op:'boot'},io)
    assert.equal(boot.task.rev,i)
    assert.equal(boot.task.next,'표 '+i+' 검토')
    assert.equal(io.stats.reads.length,3)
    assert.equal(io.stats.pages,1)
    const bytes = io.stats.reads.reduce((n,id)=>n+Buffer.byteLength(io.files.get(id).raw),0)
    console.log({revisions:i,pages:io.stats.pages,metadata:io.stats.metas,reads:io.stats.reads.length,bytes})
  }
}
main().catch(e=>{ console.error(e.message); process.exitCode=1 })
