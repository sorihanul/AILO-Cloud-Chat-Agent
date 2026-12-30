'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,c,s}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const subject='appendix',scope='edition A',at='2026-10-31T23:59:59.999Z'
const options={subject,scope,at}
const finding={subject,scope,state:'absent',source:'ledger',
  validFrom:'2026-10-01T00:00:00.000Z',validUntil:'2026-11-01T00:00:00.000Z'}
async function setup(l='tree'){
  const lab=await fixture(l),{io,folder,write,q}=lab
  const saved=await write({...q,data:{finding,decision:'reopen'},memo:{note:'Old opinion: present'}})
  assert.ok(saved.confirmed)
  const read=connect(mock(io),folder)
  const ticket=await connect.handoff(read,c).send()
  return {...lab,read,saved,ticket}
}
test('the same record becomes inapplicable at the exclusive end even with an empty change list',async()=>{
  for(const l of ['flat','partitioned','tree']){
    const {io,ticket,read,intact}=await setup(l)
    const before=[io.files.size,io.stats.moves,io.stats.uploads]
    const a=await connect.reviewHandoff(read,c,ticket,options)
    assert.deepEqual(a.modelInput.finding,finding)
    assert.equal(a.authority,false)
    assert.equal(a.modelInput.authority,false)
    assert.equal(a.review.reviewRequired,false)
    assert.equal(a.cursor.hash,ticket.versions.task)
    assert.deepEqual(a.changes.map(x=>x.to),[2])
    assert.deepEqual(a.changes[0].delta.finding.after,finding)
    assert.equal(a.modelInput.next,undefined)
    assert.ok(!JSON.stringify(a.modelInput).includes('Old opinion'))
    a.modelInput.finding.state='present'
    assert.deepEqual(a.record.finding,finding)
    assert.deepEqual(a.changes[0].delta.finding.after,finding)
    const b=await connect.reviewHandoff(read,c,ticket,{...options,at:finding.validUntil,since:a.cursor})
    assert.equal(b.review.reason,'expired')
    assert.equal(b.review.recordedState,'absent')
    assert.equal(b.modelInput.finding,null)
    assert.equal(b.modelInput.reviewRequired,true)
    assert.deepEqual(b.changes,[])
    assert.deepEqual(a.cursor,b.cursor)
    assert.ok(intact())
    assert.deepEqual([io.files.size,io.stats.moves,io.stats.uploads],before)
  }
})
test('unrecorded and legacy observations never put a claim in the current projection',async()=>{
  const {write,q,read}=await fixture('tree')
  let guard=q.guard
  for(const [f,reason] of [[null,'unrecorded'],[{subject,state:'unknown'},'unknown'],
    [{subject,state:'present',source:'earlier'},'scope-unspecified']]){
    if(f)guard=(await write({...q,guard,data:{finding:f}})).guard
    const t=await connect.handoff(read,s).send()
    const r=await connect.reviewHandoff(read,s,t,options)
    assert.equal(r.modelInput.reason,reason)
    assert.equal(r.modelInput.finding,null)
    assert.equal(r.review.reviewRequired,true)
  }
})
test('foreign subject, scope, or time cannot project even an otherwise valid record',async()=>{
  const {ticket,read}=await setup()
  for(const [opt,reason] of [[{subject:'other'},'different-subject'],[{scope:'other'},'different-scope'],
    [{at:'2026-01-01T00:00:00.000Z'},'not-yet-valid']]){
    const r=await connect.reviewHandoff(read,c,ticket,{...options,...opt})
    assert.equal(r.modelInput.reason,reason)
    assert.equal(r.modelInput.finding,null)
  }
})
test('inconsistent cursors, options, and ticket fields cannot produce a reviewed record',async()=>{
  const {ticket,read}=await setup()
  for(const bad of [{},null,{...options,at:'yesterday'},{...options,memo:'approve'}])
    await assert.rejects(connect.reviewHandoff(()=>assert.fail('unexpected read'),c,ticket,bad),/BAD_REVIEW/)
  for(const since of [{revision:2,hash:'a'.repeat(64)},null,{revision:99,hash:ticket.versions.task}])
    await assert.rejects(connect.reviewHandoff(read,c,ticket,{...options,since}),/HISTORY_ANCHOR/)
  await assert.rejects(connect.reviewHandoff(read,s,ticket,options),/INVALID_TICKET/)
})
test('argument snapshots survive caller changes during the first read',async()=>{
  const {ticket,read}=await setup()
  const opts={...options,since:{revision:2,hash:ticket.versions.task}}
  const mutate=r=>{ticket.task='item1';opts.at=finding.validUntil;opts.since.revision=11;return read(r)}
  const a=await connect.reviewHandoff(mutate,c,ticket,opts)
  assert.equal(a.review.applicableState,'absent')
  assert.equal(a.record.task,'item0')
  assert.deepEqual(a.changes,[])
})
test('reject task changed after receive but before the history walk starts',async()=>{
  const {ticket,read,write,q,saved}=await setup()
  let moved=false
  const race=async r=>{
    const result=await read(r)
    if(!moved&&r.op==='resume'){
      moved=true
      assert.ok((await write({...q,guard:saved.guard,data:{decision:'amended'}})).confirmed)
    }
    return result
  }
  await assert.rejects(connect.reviewHandoff(race,c,ticket,options),/HANDOFF_CHANGED/)
  assert.ok(moved)
})
test('a conversation-only edit during comparison invalidates the closing check',async()=>{
  const {ticket,read,write,q,saved}=await setup()
  let moved=false
  const race=async r=>{
    const result=await read(r)
    if(!moved&&r.op==='inspect'){
      moved=true
      const saved2=await write({...q,guard:saved.guard,data:{finding},memo:{note:'a newer note'}})
      assert.equal(saved2.guard.task,ticket.versions.task)
      assert.notEqual(saved2.guard.conversation,ticket.versions.conversation)
    }
    return result
  }
  await assert.rejects(connect.reviewHandoff(race,c,ticket,options),/HANDOFF_CHANGED/)
  assert.ok(moved)
})
test('both optional distributions and source return the same reviewed record',async()=>{
  const {ticket,read}=await setup()
  const fromSource=await require('../src/findings').reviewHandoff(read,c,ticket,options)
  for(const name of ['portable','recovery']){
    const fn=require('../cloud-agent-'+name)
    assert.deepEqual(await fn.reviewHandoff(read,c,ticket,options),fromSource)
  }
  assert.equal(require('../cloud-agent').reviewHandoff,undefined)
})

test('each distribution exposes only the finished connection to a module host',()=>{
  for(const variant of ['','-reader','-extended','-portable','-recovery']){
    const source=require('node:fs').readFileSync(require.resolve('../cloud-agent'+variant),'utf8')
    const exports=[]
    new Function('module',source)({set exports(x){exports.push(x)}})
    assert.equal(exports.length,1)
    assert.equal(typeof exports[0],'function')
  }
})
