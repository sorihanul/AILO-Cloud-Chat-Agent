const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const pair={goal:'논문 검증',failure:'표본 누락',correction:'분모 대조'}
const where={project:'sample',task:'item0'}
const boot=x=>x.run({...where,op:'boot'})
test('100 equivalent saves preserve the receipt, writes and observation date',async()=>{
  const x=await lab([pair]),r=await boot(x),n=x.io.stats.uploads,m=x.io.stats.moves
  for(let i=0;i<100;i++){
    const s=await x.write({...where,op:'save',guard:r.guard,data:{next:r.task.next}})
    assert.equal(s.unchanged,true)
    assert.deepEqual(s.guard,r.guard)
  }
  assert.equal(x.io.stats.uploads,n)
  assert.equal(x.io.stats.moves,m)
  const s=await x.write({...where,op:'save',guard:r.guard,data:{summary:'note'}})
  assert.equal((await boot(x)).observedAt,r.observedAt)
  await assert.rejects(x.write({...where,op:'save',guard:r.guard,data:{summary:'note'}}),/STALE_CONTEXT/)
  await x.write({...where,op:'save',guard:s.guard,data:{goal:'음원 검증'}})
  const a=await x.work('이 음원을 검증해 줘.')
  assert.equal(a.reason,'observation-unbound')
  assert.equal(a.modelInput.priorObservation,undefined)
  assert.equal((await boot(x)).task.correction,pair.correction)
})
test('lost change upload leaves a gap visible across sessions, compact cannot erase it',async()=>{
  const x=await lab([]),upload=x.io.upload
  x.io.upload=function(parent,name,raw){
    if(name.startsWith('CCA3.change.'))throw Error('network')
    return upload.call(this,parent,name,raw)
  }
  const receipt=await x.create('item0',pair)
  assert.equal(receipt.confirmed,true)
  x.io.upload=upload
  const b=await x.run({project:x.project,op:'browse'})
  assert.equal(b.tasks.partial,true)
  assert.deepEqual(b.tasks.unindexed,['item0'])
  assert.equal((await x.work('논문 검증')).state,'held')
  const scope={project:x.project,guard:x.p.guard}
  await assert.rejects(x.write({...scope,op:'compact'}),/INDEX_REBUILD_REQUIRED/)
  await x.write({...scope,op:'reindex'})
  assert.equal((await x.work('논문 검증')).state,'ready')
  assert.deepEqual((await boot(x)).guard,receipt.guard)
})

test('one missing delta can be refreshed without scanning unrelated task bodies',async()=>{
  const x=await lab([pair]),guard=(await boot(x)).guard
  const other=await x.create('other',{goal:'other'})
  const delta=[...x.io.files.values()].find(f=>f.title.startsWith('CCA3.change.item0.'))
  x.io.children.get(delta.parent_ids[0]).delete(delta.id)
  assert.equal((await x.run({op:'browse',project:x.project})).tasks.partial,true)
  x.io.stats.reads=[]
  const receipt=await x.write({...where,op:'refresh',guard})
  assert.equal(receipt.confirmed,true)
  assert.ok(!x.io.stats.reads.some(id=>x.io.files.get(id).title.includes(other.guard.task)))
  assert.equal((await x.run({op:'browse',project:x.project})).tasks.partial,false)
  const n=x.io.stats.uploads
  await x.write({...where,op:'refresh',guard})
  assert.equal(x.io.stats.uploads,n)
  await assert.rejects(x.write({...where,op:'refresh',guard:other.guard}),/STALE/)
})
test('102 revisions, bounded direct history and explicitly pinned restore',async()=>{
  const x=await lab([pair]),original=await boot(x)
  let guard=original.guard
  for(let i=0;i<101;i++)guard=(await x.write({...where,op:'save',data:{next:'test'+i},guard})).guard
  x.io.stats.reads=[]
  const r=await x.run({...where,op:'inspect',revision:1})
  assert.equal(r.verification,'snapshot-only')
  assert.equal(r.historicalHash,original.guard.task)
  assert.equal(x.io.stats.reads.length,4)
  const restore={...where,op:'restore',revision:1,guard}
  await assert.rejects(x.write(restore),/HISTORY_CONFIRMATION_REQUIRED/)
  await assert.rejects(x.write({...restore,historicalHash:guard.task}),/HISTORY_CONFIRMATION_REQUIRED/)
  assert.equal((await x.write({...restore,historicalHash:r.historicalHash})).revision,103)
  assert.equal((await boot(x)).observedAt,original.observedAt)
  const prior=[...x.io.files.values()].find(f=>f.title.startsWith('CCA1.live.')&&f.title.includes('.1.'+r.historicalHash))
  x.io.add(prior.parent_ids[0],prior.title,prior.raw)
  await assert.rejects(x.run({...where,op:'inspect',revision:1}),/ARCHIVE_CONFLICT/)
})

test('legacy unindexed folder still lists tasks after a guarded change',async()=>{
  const x=await lab([pair])
  const dir=x.io.find(x.folder,'CCA1.history.p.sample').id
  x.io.children.set(dir,new Set())
  const r=await boot(x)
  const s=await x.write({...where,op:'save',guard:r.guard,data:{next:'새 자료'}})
  assert.equal(s.index.status,'not-built')
  const page=await x.run({op:'boot',project:x.project})
  assert.equal(page.index.status,'source-scan')
  assert.deepEqual(page.tasks.items,['item0'])
})
