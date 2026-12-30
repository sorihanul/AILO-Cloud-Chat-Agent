// Identical records and requests on both paths. No live account, no timer.
const assert=require('node:assert/strict')
const run=require('./resume-benchmark')
const connect=require('../cloud-agent-portable')
async function measure({io,folder,project,task,thread,tasks,projects,bytes}){
  if(tasks!==100000)return
  const question='지난번에 어디까지 했지?'
  for(const focus of [{project,thread},{project,task}]){
    let stats
    const reset=()=>stats={calls:0,bytes:0,rootPages:0,reads:0}
    const api={}
    let sums=false
    for(const [key,fn] of Object.entries(io.connector())){
      if(!/_(fetch|list_folder_page|get_file_metadata)$/.test(key))continue
      api[key]=async q=>{
        const res=await fn(q)
        if(sums&&q.fileId&&io.files.get(q.fileId)?.raw)
          res.structuredContent.sha256_checksum=io.sha256(io.files.get(q.fileId).raw)
        stats.calls++;stats.bytes+=bytes(res.structuredContent)
        if(key.endsWith('_fetch'))stats.reads++
        if(key.endsWith('_list_folder_page')&&q.url.endsWith('/'+folder))stats.rootPages++
        return res
      }
    }
    reset()
    const double=await connect.start(api,folder,focus)
    const ref=await double.ask(question)
    const before=stats
    reset()
    const first=await connect.start(api,folder,focus,question)
    assert.deepEqual(first.turn,ref)
    const cold=stats
    reset()
    assert.deepEqual(await first.ask(question),ref)
    const noChecksum=stats
    sums=true
    reset()
    const session=await connect.start(api,folder,focus,question)
    assert.deepEqual(session.turn,ref)
    const withChecksum=stats
    reset()
    assert.deepEqual(await session.ask(question),ref)
    const warm=stats
    assert.equal(warm.reads,0)
    assert.ok(cold.calls<before.calls)
    if(projects===1){
      assert.equal(cold.calls,focus.thread?15:9)
      assert.equal(warm.calls,focus.thread?11:6)
    }
    reset()
    const home=await connect.start(api,folder)
    const discovery=stats
    reset()
    assert.deepEqual((await home.select(focus,question)).turn,ref)
    const selection=stats
    if(focus.thread)assert.equal(selection.rootPages*2,withChecksum.rootPages)
    console.log(JSON.stringify({tasks,projects,scope:focus.thread?'conversation':'task',
      double:before,cold,noChecksum,withChecksum,warm,discovery,selection,
      handoffBytes:bytes(ref.modelInput.handoff),modelBytes:bytes(ref.modelInput)}))
  }
}
run(measure).catch(e=>{console.error(e);process.exitCode=1})
