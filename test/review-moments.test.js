'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,s,c}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const times=['2026-09-30T23:59:59.999Z','2026-10-01T00:00:00.000Z','2026-10-31T23:59:59.999Z','2026-11-01T00:00:00.000Z']
const opt={subject:'note',scope:'edition',times}
const finding={subject:opt.subject,scope:opt.scope,validFrom:times[1],validUntil:times[3],state:'present',source:'copy'}
async function ready(){
  const f=await fixture('tree')
  const saved=await f.write({...f.q,data:{finding}})
  const ticket=await connect.handoff(f.read,c).send()
  return {...f,saved,ticket}
}
test('four boundaries are equal to independent queries and cannot share mutable answers',async()=>{
  const {read,ticket}=await ready()
  const ops=[],track=r=>{ops.push(r.op);return read(r)}
  const result=await connect.reviewMoments(track,c,ticket,opt)
  assert.deepEqual(ops,['resume','inspect','resume'])
  assert.deepEqual(result.moments.map(m=>m.review.reason),['not-yet-valid','in-window','in-window','expired'])
  const expected=[]
  for(const at of times){
    const {review,modelInput}=await connect.reviewHandoff(read,c,ticket,{subject:opt.subject,scope:opt.scope,at})
    expected.push({review,modelInput})
  }
  assert.deepEqual(result.moments,expected)
  ops.length=0
  const again=await connect.reviewMoments(track,c,ticket,{...opt,since:result.cursor})
  assert.deepEqual(ops,['resume','resume'])
  assert.deepEqual(again.moments,expected)
  assert.equal(again.authority,false)
  again.moments[1].modelInput.finding.state='absent'
  assert.deepEqual(again.moments[2].modelInput.finding,finding)
  assert.deepEqual(again.record.finding,finding)
})
test('times are bounded, ordered, unique and canonical before any I/O',async()=>{
  const reject=()=>assert.fail('bad times reached Drive')
  for(const list of [[],null,[times[0]],new Array(2),[times[1],times[1]],times.slice().reverse(),
     [times[0],'2026-11-31T00:00:00.000Z'],Array.from({length:17},(_,i)=>new Date(i).toISOString())])
    await assert.rejects(connect.reviewMoments(reject,c,{}, {...opt,times:list}),/BAD_TIMES/)
  await assert.rejects(connect.reviewMoments(reject,c,{}, {...opt,at:times[0]}),/BAD_REVIEW/)
})
test('separate checks cannot return a stale snapshot after a memo-only correction',async()=>{
  const {read,write,q,saved,ticket}=await ready()
  const first=await connect.reviewMoments(read,c,ticket,opt)
  await write({...q,guard:saved.guard,data:{finding},memo:{note:'later edit'}})
  await assert.rejects(connect.reviewMoments(read,c,ticket,{...opt,since:first.cursor}),/HANDOFF_CHANGED/)
})
test('callback edits do not change the requested times and unrecorded stays unrecorded',async()=>{
  const {read}=await fixture()
  const ticket=await connect.handoff(read,s).send(),req={...opt,times:times.slice()}
  const out=await require('../src/findings').reviewMoments(r=>{req.times.length=0;return read(r)},s,ticket,req)
  assert.deepEqual(out.moments.map(x=>x.review.at),times)
  assert.ok(out.moments.every(x=>x.review.reason==='unrecorded'&&x.modelInput.finding===null))
})
