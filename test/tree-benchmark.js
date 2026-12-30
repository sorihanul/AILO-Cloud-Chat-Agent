// Same focused conversation, sibling bodies and page size as resume-benchmark.
// No directory or record hints, search, checksums or pre-filled caches.
const assert=require('node:assert/strict')
const Fake=require('./drive-fake'),cca=require('../cca'),tree=require('../src/tree')
const connect=require('../cloud-agent-portable'),reader=require('../cloud-agent-reader')
const bytes=x=>Buffer.byteLength(JSON.stringify(x))
const project='p',task='0',thread='session',text='지난번에 어디까지 했지?'
async function build(spread){
  const io=new Fake(1000),folder=io.mkdir('root','test'),dirs=new Map()
  const write=r=>cca({folder,allowWrite:true,...r},io)
  const a=await write({op:'init',layout:'tree',data:{name:'테스트',role:'연구원'}})
  const p=await write({op:'create',project,guard:a.guard,data:{goal:'크기 확인'}})
  const t=await write({op:'create',project,task,guard:p.guard,data:{goal:'시험',status:'active',next:'확인'}})
  const pin=await write({op:'pin',project,task,thread,guard:t.guard,
    data:{quote:'표본을 다시 확인해',note:'확인 중',decision:'원문 유지',origin:'회의 1'}})
  for(const f of io.files.values())if(/^CCA4\.[gdptcb]\./.test(f.title))dirs.set(f.title,f.id)
  function sibling(key,i,body){
    let parent=folder
    for(const name of tree.path(key)){
      if(!dirs.has(name))dirs.set(name,io.mkdir(parent,name))
      parent=dirs.get(name)
    }
    const dir=io.mkdir(parent,'CCA1.history.'+key)
    const raw=JSON.stringify({version:'0.2.0',folder,agent:a.guard.agent,dir,key,rev:1,
      previous:null,at:new Date(1700000000000+i).toISOString(),body})
    io.add(parent,'CCA1.live.'+key+'.1.'+io.sha256(raw)+'.json',raw)
  }
  const projects=()=>{for(let i=1;i<250;i++)sibling('p.q'+i,i,{goal:'sample'})}
  if(spread)projects()
  for(let i=1;i<100000;i++){
    const j=spread&&i%250?'q'+i%250:'p'
    sibling('p.'+j+'.t.'+i,i,{goal:'Sample '+i,status:'active',next:'step '+i})
  }
  async function measure(count,expanded=false){
    let tasks=0,scopes=0
    for(const f of io.files.values()){
      if(/^CCA1\.live\.p\.\w+\.t\./.test(f.title))tasks++
      if(/^CCA1\.history\.p\.\w+$/.test(f.title))scopes++
    }
    assert.equal(tasks,100000);assert.equal(scopes,count)
    const stats={tasks,projects:count,spread,expanded,bytes:0,calls:0,lists:0,reads:0,rows:0}
    const api={}
    for(const [k,fn] of Object.entries(io.connector())){
      if(!/_(fetch|list_folder_page|get_file_metadata)$/.test(k))continue
      api[k]=async q=>{
        const r=await fn(q)
        // A second cold run uses extra dummy metadata, not a captured account.
        // Keep the actual connector fields intact and pad each response row.
        if(expanded){
          const result=r.structuredContent
          for(const row of result.files||[result]){
            const min=k.endsWith('_fetch')?2600:750
            row.pad=''
            row.pad='x'.repeat(Math.max(0,min-bytes(row)))
          }
        }
        stats.bytes+=bytes(r.structuredContent);stats.calls++
        if(k.endsWith('_fetch'))stats.reads++
        if(k.endsWith('_list_folder_page')){stats.lists++;stats.rows+=r.structuredContent.files.length}
        return r
      }
    }
    const first=await connect.start(api,folder,{project,thread},text)
    const saved={...stats}
    for(const k of ['bytes','calls','lists','reads','rows'])stats[k]=0
    const thin=await reader.start(api,folder,{project,thread},text)
    assert.deepEqual(stats,saved)
    assert.deepEqual(first.turn,thin.turn)
    const reference=await connect.start(io.connector(),folder,{project,thread})
    assert.deepEqual(first.turn,await reference.ask(text))
    assert.equal(first.state,'ready')
    const record=await cca({folder,op:'resume',project,thread,format:'json'},io)
    assert.deepEqual(record.guard,pin.guard);assert.equal(record.candidate,'확인')
    assert.equal(stats.reads,4);assert.ok(stats.bytes<=150000,JSON.stringify(stats))
    const regular={...stats}
    if(process.argv.includes('--ticket')){
      const ticket=await connect.handoff(connect(io.connector(),folder),{project,thread}).send()
      for(const k of ['bytes','calls','lists','reads','rows'])stats[k]=0
      const t=await reader.handoff(reader(api,folder),{project,thread}).receive(ticket,{text})
      assert.equal(t.modelInput.handoff,thin.turn.modelInput.handoff)
      assert.equal(stats.reads,4)
      assert.ok(stats.calls<=18&&stats.bytes<=150000,JSON.stringify(stats))
      regular.ticket={...stats}
    }
    console.log(JSON.stringify(regular))
  }
  if(!spread){await measure(1);await measure(1,true);projects()}
  await measure(250);await measure(250,true)
  if(spread){
    // A separate exhaustive pass must reach every sibling and every parent.
    const health=await cca({folder,op:'health',level:'history'},io)
    assert.equal(health.state,'ok');assert.equal(health.checked,100252)
    assert.equal(health.records,100252)
    console.log(JSON.stringify({independentFullPass:health.checked,problems:health.problems.length}))
  }
}
if(require.main===module)build(false).then(()=>build(true)).catch(e=>{console.error(e);process.exitCode=1})
