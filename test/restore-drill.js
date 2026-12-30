'use strict'
// One controlled loss of transport per fresh destination. Only synthetic records.
const assert=require('node:assert/strict')
const {mock}=require('./survival-lab'),{lab}=require('./work-cases')
const connect=require('../cloud-agent-recovery')
async function drill(targetLayout){
  const {io,folder,run,write}=await lab([{goal:'work',status:'active',next:'first'}],'pilot','flat')
  const scope={project:'pilot',task:'item0'}
  const task=await run({op:'boot',...scope})
  await write({op:'save',...scope,guard:task.guard,data:{next:'second'}})
  const source=connect(mock(io),folder)
  const b=await source({op:'backup'})
  assert.equal(b.revisions,4)
  const tally={targetLayout,mutations:0,resumed:0,held:{},fallback:0,indexReview:0}
  const spec={op:'restoreBackup',targetLayout,allowWrite:true,archive:b.archive,expectedDigest:b.digest}
  const destination=()=>io.mkdir('root','blank')
  const resume=(dest,resume)=>connect(mock(io),dest,{write:true})({...spec,confirmFolder:dest,resume})
  async function prove(dest,result){
    assert.equal(result.confirmed,true)
    assert.equal(result.revisions,4)
    assert.equal(result.written+result.reused,4)
    const read=connect(mock(io),dest)
    const h=await read({op:'health',level:'history'})
    assert.equal(h.state,'ok')
    assert.equal(h.checked,4)
    const clone=await read({op:'backup'})
    const content=x=>x.archive.entries.map(({key,rev,at,body})=>({key,rev,at,body}))
    assert.deepEqual(content(clone),content(b))
    const browse=()=>read({op:'browse',project:'pilot'})
    let listing
    try{listing=await browse()}catch(e){if(e.message!=='INDEX_NOT_BUILT')throw e}
    assert.equal(result.indexWarnings.length>0,!listing||listing.tasks.partial)
    if(!listing || listing.tasks.partial){
      const repeated=await resume(dest,true)
      assert.ok(repeated.indexWarnings.length>0)
      assert.equal(repeated.written,0)
      tally.indexReview++
      const w=connect(mock(io),dest,{write:true})
      if(!listing){
        const p=await read({op:'boot',project:'pilot'})
        await w({op:'reindex',project:'pilot',guard:p.guard,allowWrite:true})
      }
      if((await browse()).tasks.partial){
        const current=await read({op:'boot',...scope})
        await w({op:'refresh',...scope,guard:current.guard,allowWrite:true})
      }
      listing=await browse()
      assert.equal((await read({op:'backup'})).digest,clone.digest)
    }
    assert.equal(listing.tasks.partial,false)
    assert.ok(listing.tasks.candidates.some(t=>t.task==='item0'&&t.rev===2))
    const count=io.counter,moves=io.stats.moves
    const again=await resume(dest,true)
    assert.equal(io.counter,count)
    assert.equal(io.stats.moves,moves)
    assert.deepEqual(again.indexWarnings,[])
    assert.equal(again.written,0)
    assert.equal(again.reused,4)
  }
  async function attempt(step,after){
    const dest=destination(),api=mock(io)
    let count=0,offline=false
    for(const [name,call] of Object.entries(api)){
      if(name==='exec_command')continue
      api[name]=async args=>{
        if(offline)throw Error('TRIAL_OFFLINE')
        if(!/_(create_folder|update_file|upload_file)$/.test(name)||++count!==step)return call(args)
        if(after)await call(args)
        offline=true
        throw Error('TRIAL_OFFLINE')
      }
    }
    let first,failed
    try{first=await connect(api,dest,{write:true})({...spec,confirmFolder:dest})}
    catch(e){failed=e}
    if(!step){
      if(failed)throw failed
      await prove(dest,first)
      return count
    }
    assert.equal(offline,true)
    assert.ok(failed&&!first?.confirmed,'no success during a blackout')
    const failedSnapshot=structuredClone(io.files)
    let recovered,reason
    try{recovered=await resume(dest,true)}catch(e){reason=e.message}
    if(!recovered){
      assert.ok(['MISSING_HEAD_OR_HISTORY','CONFLICT'].includes(reason),reason)
      assert.deepEqual(io.files,failedSnapshot,'a rejected prefix must not be overwritten')
      tally.held[reason]=(tally.held[reason]||0)+1
      const spare=destination()
      await prove(spare,await resume(spare,false))
      tally.fallback++
    }else{
      await prove(dest,recovered)
      tally.resumed++
    }
    assert.equal((await source({op:'backup'})).digest,b.digest)
  }
  tally.mutations=await attempt(0,false)
  for(let i=1;i<=tally.mutations;i++)for(const after of [false,true])await attempt(i,after)
  assert.equal(tally.resumed+tally.fallback,2*tally.mutations)
  return tally
}
module.exports=drill
if(require.main===module)(async()=>{
  for(const layout of ['partitioned','tree'])console.log(JSON.stringify(await drill(layout)))
})().catch(e=>{console.error(e);process.exitCode=1})
