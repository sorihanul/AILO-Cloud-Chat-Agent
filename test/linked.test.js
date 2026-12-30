'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const {lab}=require('./work-cases')
const project='sample',task='item0',thread='memo'
async function pair(layout,entries=2){
  const x=await lab(Array.from({length:entries},(_,i)=>({goal:'scope'+i,status:'active',
    next:'old',pending:'review',evidence:['original']})),project,layout)
  const b=await x.run({op:'boot',project,task})
  const pin=await x.write({op:'pin',project,task,thread,guard:b.guard,
    data:{quote:'source',origin:'log',note:'prior',open:'question'}})
  const q={op:'saveLinked',project,task,thread,guard:pin.guard,
    data:{next:'new'},unset:['pending'],memo:{note:'after'}}
  return {...x,q,read:()=>x.run({op:'resume',project,thread,format:'json'})}
}
for(const layout of ['flat','partitioned']) test('linked history and safe replay in '+layout,async()=>{
  const x=await pair(layout)
  const out=await x.write(x.q)
  assert.equal(out.confirmed,true)
  const b=await x.read(),m=b.modelInput.memory
  assert.deepEqual(b.guard,out.guard)
  assert.equal(b.authority,false)
  assert.deepEqual([m.task.next,m.task.pending,m.task.evidence,m.conversation.quote,
    m.conversation.origin,m.conversation.open,m.conversation.note],['new',undefined,['original'],'source','log','question','after'])
  for(const [scope,f,old] of [[{task},'pending','review'],[{thread},'note','prior']]){
    const v=await x.run({op:'inspect',project,...scope,revision:1})
    assert.equal(v.historical[f],old)
    assert.equal(v.verification,'linked')
  }
  const count=x.io.counter
  await assert.rejects(x.write(x.q),/STALE_CONTEXT/)
  const again=await x.write({...x.q,resume:true})
  assert.equal(again.confirmed,true)
  assert.equal(again.results[0].source.reused && again.results[0].link.reused,true)
  assert.deepEqual(again.guard,out.guard)
  assert.equal(x.io.counter,count)
})
test('preflight rejects invalid content, unrelated bindings and write flags without mutation',async()=>{
  const x=await pair(),q=x.q,n=x.io.counter
  await assert.rejects(x.run(q),/WRITE_NOT_ENABLED/)
  for(const bad of [{data:{status:'maybe'}},{memo:{target:'item1'}},{memo:{quote:'x'.repeat(1201)}},
      {resume:1},{guard:{...q.guard,project:'stale'}},{unset:['goal']},{pass:{kind:'group-save'}},
      {memo:null},{guard:{...q.guard,agent:'alien'}},{thread:undefined}]){
    await assert.rejects(x.write({...q,...bad}))
  }
  const b=await x.run({op:'boot',project,task:'item1'})
  await assert.rejects(x.write({...q,task:'item1',guard:{...q.guard,task:b.guard.task}}),/STALE_LINK/)
  x.io.writable=false
  await assert.rejects(x.write(q),/WRITE_NOT_ENABLED/)
  assert.equal(x.io.counter,n)
})
test('between writes the old thread cannot authorize a changed task',async()=>{
  const x=await pair(),up=x.io.upload.bind(x.io)
  x.io.upload=(p,n,s)=>{
    if(n.startsWith('CCA1.live.p.sample.c.')) throw Error('CUT')
    return up(p,n,s)
  }
  const out=await x.write(x.q)
  assert.equal(out.confirmed,false)
  assert.equal(out.stopped.stage,'conversation')
  assert.equal(out.results[0].source.confirmed,true)
  await assert.rejects(x.read(),/STALE_CONTEXT/)
  x.io.upload=up
  await assert.rejects(x.write({...x.q,resume:true,data:{next:'other'}}),/RESUME_MISMATCH/)
  const ok=await x.write({...x.q,resume:true})
  assert.equal(ok.confirmed,true)
  assert.equal(ok.results[0].source.reused,true)
  assert.equal((await x.read()).modelInput.memory.task.rev,2)
})
test('completed retries verify archived bytes and reject changes to a committed memo',async()=>{
  const x=await pair(),q={...x.q,resume:true}
  await x.write(x.q)
  await assert.rejects(x.write({...q,memo:{note:'different'}}),/RESUME_MISMATCH/)
  const prev=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.sample.t.item0.1.'))
  prev.raw+=' '
  await assert.rejects(x.write(q),/CORRUPT_RECORD/)
})
test('only one direct successor is eligible even with the same end state',async()=>{
  const x=await pair()
  const p=await x.write(x.q)
  await x.write({op:'save',task,project,guard:p.guard,data:{next:'temp'}})
  await assert.rejects(x.write({...x.q,resume:true}),/STALE_CONTEXT/)
})
test('a changed partner after task upload blocks the history move',async()=>{
  const x=await pair(),up=x.io.upload.bind(x.io),moves=x.io.stats.moves
  x.io.upload=(p,n,s)=>{
    const id=up(p,n,s)
    if(n.startsWith('CCA1.live.p.sample.t.')){
      const c=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.sample.c.'))
      x.io.add(c.parent_ids[0],c.title,c.raw)
    }
    return id
  }
  const r=await x.write(x.q)
  assert.equal(r.confirmed,false)
  assert.equal(r.stopped.code,'CONFLICT')
  assert.equal(x.io.stats.moves,moves)
})
test('same source, changed memo, and unchanged replay create only required revisions',async()=>{
  const x=await pair()
  const q={...x.q,data:{next:'old'},unset:[]}
  const r=await x.write(q)
  assert.equal(r.results[0].source.unchanged,true)
  assert.equal(r.results[0].link.revision,2)
  const count=x.io.counter
  assert.equal((await x.write({...q,guard:r.guard})).confirmed,true)
  assert.equal((await x.write({...q,resume:true})).confirmed,true)
  assert.equal(x.io.counter,count)
})
