'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const {lab}=require('./work-cases')
const task='item0',project='sample'
async function start(layout){
  const x=await lab([{goal:'source',status:'active',next:'A',pending:'check',evidence:['a']}],project,layout)
  const b=await x.run({op:'boot',project,task})
  const from={project,task,guard:b.guard}
  return {...x,from,compare:(data,opts)=>x.run({op:'reconcile',...from,data,...opts}),
    edit:(data,opts)=>x.write({op:'save',...from,data,...opts})}
}
for(const layout of ['flat','partitioned'])test('independent sessions in '+layout,async()=>{
  const x=await start(layout)
  const a=await x.edit({next:'B'})
  await assert.rejects(x.edit({decision:'review'}),/STALE_CONTEXT/)
  const count=x.io.counter
  x.io.writable=false
  const r=await x.compare({decision:'review'},{unset:['pending']})
  assert.equal(r.state,'review')
  assert.equal(r.authority,false)
  assert.deepEqual(r.changed,['next'])
  assert.deepEqual(r.guard,a.guard)
  assert.equal(x.io.counter,count)
  x.io.writable=true
  const saved=await x.edit(r.suggestion.data,{guard:r.guard,unset:r.suggestion.unset})
  assert.equal(saved.revision,3)
  const current=await x.run({op:'boot',project,task})
  assert.equal(current.task.next,'B')
  assert.equal(current.task.pending,undefined)
  assert.equal(current.task.decision,'review')
  assert.deepEqual(current.task.evidence,['a'])
  assert.equal((await x.compare({decision:'review'})).state,'already-applied')
  await assert.rejects(x.edit(r.suggestion.data,{guard:r.guard}),/STALE_CONTEXT/)
})
test('overlap never exposes partial auto-resolution',async()=>{
  const x=await start()
  await x.edit({evidence:['b']},{unset:['pending']})
  const r=await x.compare({evidence:['c'],pending:'restored',decision:'hold'})
  assert.equal(r.state,'overlap')
  assert.deepEqual(r.conflicting,['evidence','pending'])
  assert.equal(r.guard,undefined)
  assert.equal(r.suggestion,undefined)
  assert.equal((await x.compare({},{unset:['pending']})).state,'already-applied')
})
test('base and context are required and archived payload must verify',async()=>{
  const x=await start()
  await x.edit({next:'B'})
  const guard=x.from.guard
  for(const k of ['agent','profile','project','task'])
    await assert.rejects(x.compare({next:'A'},{guard:{...guard,[k]:'0'.repeat(64)}}),/STALE_CONTEXT|BASE_UNAVAILABLE/)
  const old=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.') && f.title.includes(guard.task))
  old.raw+=' '
  await assert.rejects(x.compare({next:'C'}),/CORRUPT_RECORD/)
})
test('a real write interleaving returns both forks without picking a winner',async()=>{
  const x=await start(),io=x.io
  let count=0,release
  const waiting=new Promise(done=>{release=done}),up=io.upload.bind(io)
  io.upload=async (...args)=>{
    if(args[1].startsWith('CCA1.live.')){
      if(++count===2) release()
      await waiting
    }
    return up(...args)
  }
  const attempts=await Promise.allSettled([x.edit({next:'A1'}),x.edit({next:'A2'})])
  assert.ok(attempts.every(a=>a.status==='rejected'&&a.reason.message==='CONFLICT'))
  const n=io.counter
  const view=await x.compare({next:'A1'})
  assert.equal(view.state,'fork')
  assert.equal(view.guard,undefined)
  assert.deepEqual(view.variants.map(v=>v.body.next).sort(),['A','A1','A2'])
  assert.equal(io.counter,n)
  await assert.rejects(x.run({op:'recovery',project,task}),/NOT_REPAIRABLE/)
})
test('a changed project blocks a stale comparison',async()=>{
  const x=await start()
  await x.write({op:'save',project,guard:x.p.guard,data:{goal:'other'}})
  await assert.rejects(x.compare({next:'B'}),/STALE_CONTEXT/)
})
test('concurrent writes to distinct keys preserve both sources',async()=>{
  const x=await start()
  const t=await x.create('other',{goal:'two'})
  const both=await Promise.all([x.edit({next:'B'}),x.write({op:'save',project,task:'other',guard:t.guard,data:{next:'C'}})])
  assert.ok(both.every(r=>r.confirmed))
  for(const [name,next] of [[task,'B'],['other','C']])assert.equal((await x.run({op:'boot',project,task:name})).task.next,next)
})
