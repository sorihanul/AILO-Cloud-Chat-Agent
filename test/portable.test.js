'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const {lab}=require('./work-cases')
const cca=require('../cca')
async function make(layout='partitioned'){
  const x=await lab([{goal:'study',next:'a',status:'active',pending:'open',evidence:['original']}],'p',layout)
  const task='item0',thread='log',project=x.project
  const b=await x.run({op:'boot',project,task})
  const a=await x.write({op:'pin',project,thread,task,guard:b.guard,data:{quote:'exact',note:'before'}})
  const updated=await x.write({op:'saveLinked',project,thread,task,guard:a.guard,data:{next:'b',
    failure:'old issue',correction:'checked'},unset:['pending'],memo:{note:'after'}})
  assert.equal(updated.confirmed,true)
  const snap=await x.run({op:'backup'})
  const dest=x.io.mkdir('root','target')
  const to=r=>cca({...r,folder:dest},x.io)
  const q={op:'restoreBackup',expectedDigest:snap.digest,archive:snap.archive,allowWrite:true,confirmFolder:dest}
  return {...x,task,thread,dest,snap,q,to}
}
for(const layout of ['flat','partitioned'])test('round trip with history and remapped links '+layout,async()=>{
  const x=await make(layout)
  const {task,thread,project,snap}=x
  assert.equal(JSON.stringify(snap).includes(x.folder+'"'),false)
  const r=await x.to(x.q)
  assert.equal(r.written,6)
  assert.notEqual(r.sourceDigest,r.destinationDigest)
  const b=await x.to({op:'resume',project,thread,format:'json'})
  const m=b.modelInput.memory
  assert.deepEqual(m.task.evidence,['original'])
  assert.equal(m.task.failure,'old issue')
  assert.equal(m.task.pending,undefined)
  assert.equal(m.conversation.quote,'exact')
  assert.equal(m.conversation.taskHash,b.guard.task)
  const t=await x.to({op:'inspect',project,task,revision:1})
  const c=await x.to({op:'inspect',project,thread,revision:1})
  assert.equal(t.historicalHash,c.historical.taskHash)
  assert.equal(t.historical.pending,'open')
  assert.equal(c.historical.note,'before')
  assert.equal((await x.run({op:'backup'})).digest,snap.digest)
  const count=x.io.counter
  await assert.rejects(x.to(x.q),/DEDICATED_EMPTY/)
  const replay=await x.to({...x.q,resume:true})
  assert.equal(replay.written,0)
  assert.equal(replay.reused,6)
  assert.equal(x.io.counter,count)
})
test('no restore into the source, shared, conflicting or unrelated targets',async()=>{
  const x=await make()
  await assert.rejects(x.run({...x.q,confirmFolder:x.folder,resume:true}),/SAME_DESTINATION/)
  await assert.rejects(x.to({...x.q,allowWrite:false}),/WRITE_NOT_ENABLED/)
  x.io.files.get(x.dest).shared=true
  await assert.rejects(x.to(x.q),/PRIVATE_ITEM_REQUIRED/)
  x.io.files.get(x.dest).shared=false
  await x.to({op:'init',layout:'partitioned',allowWrite:true,data:{name:'Unknown',role:'other'}})
  const count=x.io.counter
  await assert.rejects(x.to({...x.q,resume:true}),/DESTINATION_DIVERGED/)
  assert.equal(x.io.counter,count)
})
test('a missing record, foreign link or corrupt archive stops before creation',async()=>{
  const x=await make(),count=x.io.counter
  for(const change of [
    a=>{a.entries[1].body.goal='not approved'},
    a=>{a.entries.splice(2,1)},
    a=>{a.entries.at(-1).body.taskHash=a.entries[0].hash},
    a=>{a.entries.at(-1).key='p.p.t...'},
    a=>{a.entries.push(a.entries.at(-1))},
    a=>{a.source='invalid'}
  ]){
    const copy=structuredClone(x.q)
    change(copy.archive)
    await assert.rejects(x.to(copy))
    assert.equal(x.io.counter,count)
  }
})
test('a partial prefix can be rechecked and resumed after a lost session',async()=>{
  const x=await make(),mkdir=x.io.mkdir.bind(x.io)
  x.io.mkdir=(dir,name)=>{
    if(name.startsWith('CCA2.tasks.'))throw Error('CUT')
    return mkdir(dir,name)
  }
  await assert.rejects(x.to(x.q),/CUT/)
  x.io.mkdir=mkdir
  const r=await x.to({...x.q,resume:true})
  assert.deepEqual([r.reused,r.written],[2,4])
  assert.equal((await x.to({op:'backup'})).digest,r.destinationDigest)
})
test('disconnected history and changed bytes prevent backup',async()=>{
  const x=await make()
  const old=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.p.t.item0.1.'))
  old.raw+=' '
  await assert.rejects(x.run({op:'backup'}),/CORRUPT_RECORD/)
  old.raw=old.raw.slice(0,-1)
  x.io.add(old.parent_ids[0],old.title,old.raw)
  await assert.rejects(x.run({op:'backup'}),/UNLINKED_HISTORY/)
})
test('recovery of an interrupted clone only archives a validated predecessor',async()=>{
  const x=await make(),move=x.io.move.bind(x.io)
  const {task,project}=x
  x.io.move=(id,...rest)=>{
    if(x.io.files.get(id).title.startsWith('CCA1.live.p.p.t.')) throw Error('CUT')
    return move(id,...rest)
  }
  await assert.rejects(x.to(x.q),/CUT/)
  x.io.move=move
  await assert.rejects(x.to({...x.q,resume:true}),/CONFLICT/)
  const p=await x.to({op:'recovery',task,project})
  assert.equal(p.proposed.next,'b')
  assert.equal(p.action,'repair')
  await x.to({op:'repair',project,task,allowWrite:true,guard:p.guard})
  assert.equal((await x.to({...x.q,resume:true})).reused,4)
})
test('same-body restores keep original timestamps and all revisions',async()=>{
  const x=await make(),{task,project}=x
  const b=await x.run({op:'boot',project,task})
  await x.write({op:'restore',task,project,revision:1,guard:b.guard})
  const c=await x.run({op:'boot',project,task})
  await x.write({op:'restore',task,project,revision:1,guard:c.guard})
  const snap=await x.run({op:'backup'})
  const out=await x.to({...x.q,archive:snap.archive,expectedDigest:snap.digest})
  assert.equal(out.revisions,8)
  const z=await x.to({op:'backup'})
  assert.deepEqual(z.archive.entries.map(r=>r.at),snap.archive.entries.map(r=>r.at))
  assert.equal((await x.to({op:'boot',project,task})).task.rev,4)
  await assert.rejects(x.to({op:'resume',project,thread:x.thread}),/STALE_CONTEXT/)
})

test('complete replay costs one full verified snapshot and keeps no cache',async()=>{
  for(const layout of ['flat','partitioned']){
    const x=await make(layout)
    const r=await x.to(x.q)
    async function measured(fn){
      const s=x.io.stats
      const counts=()=>[s.pages,s.metas,s.reads.length,s.uploads,s.moves,x.io.counter]
      const before=counts(),result=await fn()
      return {result,delta:counts().map((v,i)=>v-before[i])}
    }
    const read=await measured(()=>x.to({op:'backup'}))
    const again=await measured(()=>x.to({...x.q,resume:true}))
    assert.equal(again.result.destinationDigest,r.destinationDigest)
    assert.deepEqual(again.delta,read.delta)
    assert.deepEqual(again.delta.slice(2),[6,0,0,0])
    const old=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.p.t.item0.1.') &&
      JSON.parse(f.raw).folder===x.dest)
    old.raw+=' '
    await assert.rejects(x.to({...x.q,resume:true}),/CORRUPT_RECORD/)
  }
})
test('a partial or first restore still rereads the entire destination after writing',async()=>{
  const x=await make()
  const move=x.io.move.bind(x.io)
  let bad=false
  x.io.move=(id,...args)=>{
    move(id,...args)
    const file=x.io.files.get(id)
    if(!bad && file.title.startsWith('CCA1.live.p.p.c.log.1.')){
      const ancestor=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.p.t.item0.1.') &&
        JSON.parse(f.raw).folder===x.dest)
      ancestor.raw+=' '
      bad=true
    }
  }
  await assert.rejects(x.to(x.q),/CORRUPT_RECORD/)
  assert.ok(bad)
})
