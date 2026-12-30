// Metadata-only sibling fixtures. Construct the selected record through CCA.
const cca = require('../cca')
const Fake = require('./drive-fake')
const assert = require('node:assert/strict')
function group(key) {
  let h = 2166136261
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0),16777619)
  return 'CCA2.tasks.'+(h&511).toString(16).padStart(3,'0')
}
async function trial(layout) {
  const io = new Fake(1000)
  const folder = io.mkdir('root','one')
  const init = {folder,allowWrite:true}
  const a = await cca({...init,op:'init',layout,data:{name:'테스트',role:'연구원'}},io)
  const project = 'p'
  const p = await cca({...init,op:'create',guard:a.guard,project,data:{goal:'크기 확인'}},io)
  const target = {folder,project,task:'0'}
  await cca({...target,allowWrite:true,op:'create',guard:p.guard,data:{goal:'시험',status:'active',next:'확인'}},io)
  const buckets = new Map()
  for (const id of io.children.get(folder)) {
    const name = io.files.get(id).title
    if (name.startsWith('CCA2.tasks.')) buckets.set(name,id)
  }
  const reset = () => {io.stats = {pages:0,metas:0,reads:[],uploads:0,moves:0}}
  for (let i=1; i<100000; i++) {
    const k = 'p.p.t.'+i
    let parent=folder
    if (layout==='partitioned') {
      const name=group(k)
      if (!buckets.has(name)) buckets.set(name,io.mkdir(folder,name))
      parent=buckets.get(name)
    }
    io.add(parent,'CCA1.history.'+k)
    io.add(parent,'CCA1.live.'+k+'.1.'+io.sha256(k)+'.json','')
    if (![100,1000,10000,100000].includes(i+1)) continue
    reset()
    const state = await cca({...target,op:'boot'},io)
    assert.equal(state.task.goal,'시험')
    assert.equal(io.stats.reads.length,3)
    const pages=io.stats.pages
    if (layout==='flat') assert.equal(pages,Math.ceil((2*(i+1)+4)/1000))
    else assert.equal(pages,2)
    reset()
    const result=await cca({...target,op:'save',guard:state.guard,allowWrite:true,data:{next:'확인 '+i}},io)
    assert.equal(result.confirmed,true)
    assert.equal(io.stats.pages,4*pages+(layout==='partitioned'?1:0))
    console.log({layout,active:i+1,bootPages:pages,savePages:io.stats.pages})
  }
  const audit=await cca({op:'audit',folder},io)
  assert.equal(audit.entries,100002)
  assert.deepEqual(audit.problems,[])
}
trial('flat').then(()=>trial('partitioned')).catch(e=>{console.error(e);process.exitCode=1})
