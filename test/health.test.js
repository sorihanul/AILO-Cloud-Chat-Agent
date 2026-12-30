const test=require('node:test'),assert=require('node:assert/strict')
const connect=require('../cloud-agent-recovery')
const {fixture,mock,s}=require('./survival-lab')
for(const layout of ['partitioned','flat'])test('scan selected scope on '+layout,async()=>{
  const {io,folder,write,q}=await fixture(layout)
  await write(q)
  const p=connect.protect(mock(io),folder),n=io.counter
  for(const [level,count] of [['structure',0],['current',5],['history',7]]){
    const a=await p.check(level)
    assert.equal(a.checked,count)
    assert.equal(a.state,'ok')
    assert.equal(a.authority,false)
    assert.ok(!JSON.stringify(a).includes('old quote'))
  }
  await assert.rejects(p.check('other'),/BAD_LEVEL/)
  assert.equal(n,io.counter)
})
for(const target of ['live','past','lost','unlinked'])test('report '+target+' without claiming full coverage',async()=>{
  const {io,folder,write,q}=await fixture()
  await write(q)
  const p=connect.protect(mock(io),folder)
  const row=[...io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.sample.t.item0.'+(target==='live'?2:1)+'.'))
  const parent=row.parent_ids[0]
  if(target==='lost')io.children.get(parent).delete(row.id)
  else if(target==='unlinked')io.add(parent,row.title,row.raw)
  else row.raw+=' '
  assert.equal((await p.check('structure')).state,'ok')
  assert.equal((await p.check()).state,target==='live'?'blocked':'ok')
  const r=await p.check('history')
  assert.equal(r.state,'blocked')
  assert.ok(r.problems.some(t=>t.key==='p.sample.t.item0'&&t.code===({lost:'ARCHIVE_MISSING',unlinked:'UNLINKED_HISTORY'}[target]||'CORRUPT_RECORD')))
})
test('an intact but stale conversation is distinct from corrupt history',async()=>{
  const {io,folder,write,t}=await fixture()
  await write({op:'save',...s,guard:t.guard,data:{next:'changed'}})
  const r=await connect.protect(mock(io),folder).check('history')
  assert.equal(r.state,'review')
  assert.equal(r.warnings[0].code,'STALE_CONTEXT')
  assert.equal(r.problems.length,0)
})
