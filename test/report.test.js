'use strict'
const assert=require('node:assert/strict'),test=require('node:test')
const sequence=require('./relay-cases')
for(const layout of ['flat','partitioned','tree'])test('handoff preserves all four fields on successive revisions: '+layout,async()=>{
  let prior,t
  for await(const {view,expected,ticket,peer} of sequence(layout)){
    const snapshot=view.record()
    assert.deepEqual(snapshot,expected)
    assert.equal(view.authority,false)
    assert.ok(view.checkReport(JSON.stringify(snapshot)).match)
    assert.deepEqual(await view.verifyReport(expected),{match:true,current:true,authority:false})
    if(prior){
      await assert.rejects(prior.verifyReport(prior.record()),/HANDOFF_CHANGED/)
      await assert.rejects(peer().receive(t),/HANDOFF_CHANGED/)
    }
    t=ticket
    prior=view
    snapshot.finding.state='present'
    view.finding.state='broken'
    assert.deepEqual(view.record(),expected)
  }
})
test('a valid action alone cannot make a finding or an altered source pass',async()=>{
  for await(const {view,expected} of sequence()){
    const {finding,...three}=expected
    assert.equal(view.checkReading(three).match,true)
    for(const bad of [null,three,'oops',{...expected,authority:true},
      {...expected,state:'invalid'},{...expected,task:'other'},
      {...expected,finding:{...finding,state:'invented'}},{...expected,finding:{...finding,source:'other'}},
      {...expected,finding:{...finding,subject:'other'}},{...expected,finding:null}]){
      assert.equal(view.checkReport(bad).match,false)
      assert.deepEqual(await view.verifyReport(bad),{match:false,current:null,authority:false})
    }
  }
})
test('wrong report costs no calls, failed re-read cannot use an earlier answer',async()=>{
  const bind=require('../handoff'),{fixture,c}=require('./survival-lab')
  const {run}=await fixture('tree')
  let calls=0,offline=false
  const h=bind(q=>{calls++;if(offline)throw Error('NETWORK');return run(q)},c)
  const view=await h.receive(await h.send())
  const answer=view.record(),n=calls
  offline=true
  assert.equal((await view.verifyReport({...answer,next:'later'})).current,null)
  assert.equal(calls,n)
  await assert.rejects(view.verifyReport(answer),/NETWORK/)
})
