'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {lab}=require('./work-cases'),{mock}=require('./survival-lab')
const portable=require('../cloud-agent-portable'),recovery=require('../cloud-agent-recovery')
const project='sample',subject='부록',scope='자료 A',tasks=['item0','item1']
const at='2026-10-01T00:00:00.000Z',end='2026-11-01T00:00:00.000Z'
const finding={subject,scope,state:'present',source:'table: "a:b"',validFrom:at,validUntil:end}
const question='자료 A 부록 확인해',routes=[{subject,scope,tasks}],input={project,at,question,routes}
const prefix='mcp__codex_apps__google_drive_'
const expectNoRead=()=>assert.fail('unexpected read')
async function setup(second=finding,layout='tree'){
  const x=await lab([finding,second].map(f=>({goal:'inspect',status:'active',next:'note: "a:b"',
    finding:f,decision:'private decision',evidence:['private source']})),project,layout)
  const api=mock(x.io),read=portable(api,x.folder),requests=[]
  const track=r=>{requests.push(r.task);return read(r)}
  return {...x,read,track,requests,api}
}
test('longer identifiers, negative and example prompts cannot open a shorter registered route',async()=>{
  for(const q of ['자료 A-2의 부록은 확인됐어?','자료 A/2 부록 확인','자료 A.2 부록 확인',
    '자료 A–B의 부록 확인','초안-자료 A 부록 확인','자료 A 부록:2 확인','자료 A 부록 확인 취소',
    '자료 A 부록 확인하지는 마','자료 A의 부록을 확인하라는 예시',"Don't check 자료 A 부록",
    '자료 A 부록 확인하지도 마','자료 A의 부록이 작년에도 있었어?']){
    const v=await portable.reviewExchange(expectNoRead,{...input,question:q})
    assert.equal(v.state,'clarify',q)
  }
})
test('exact longer identifiers and sentence punctuation still work',()=>{
  const rows=[...routes,{subject,scope:'자료 A-2',tasks:['item2']}]
  for(const [q,scope] of [['자료 A-2의 부록 확인','자료 A-2'],['부록 확인, 자료 A.','자료 A']]){
    const plan=portable.selectReview({...input,question:q,routes:rows})
    assert.equal(plan.query?.scope,scope)
  }
})
test('duplicate status, hidden duplicate value and oversized reply are rejected before rechecking',async()=>{
  const {track,requests}=await setup()
  const view=await portable.reviewExchange(track,input)
  const before=requests.length
  for(const raw of ['{"status":"conflict","status":"consistent","value":"present"}',
      '{"status":"consistent","\\u0076alue":null,"value":"present"}',
      ' '.repeat(65536)+'{"value":"present","status":"consistent"}']){
    assert.deepEqual(await view.verify(raw),{match:false,current:null,authority:false})
  }
  assert.equal(requests.length,before)
  assert.equal((await view.verify(' { "value": "present", "status":"consistent" } ')).current,true)
})
test('preserve colons in quoted evidence but reject duplicate nested fields and task keys',async()=>{
  const {read}=await setup()
  for(const bind of [require('../handoff'),require('../cloud-agent-reader').handoff,portable.handoff]){
    const b=bind(read,{project,task:'item0'}),v=await b.receive(await b.send())
    const report=JSON.stringify(v.record())
    assert.equal(v.checkReport(report).match,true)
    const dup=report.replace('"finding":{','"finding":{"\\u0073tate":"absent",')
    assert.notEqual(dup,report)
    assert.equal(v.checkReport(dup).match,false)
    const {finding,...reading}=v.record()
    assert.equal(v.checkReading('{"task":"x",'+JSON.stringify(reading).slice(1)).match,false)
  }
})
test('display samples time after checking every original and ignores edited caller copies',async()=>{
  for(const review of [require('../src/exchange'),portable.reviewExchange,recovery.reviewExchange]){
    const {track,requests}=await setup()
    const view=await review(track,input)
    view.comparison.items[0].finding.state='absent'
    view.comparison.items.length=0
    view.modelInput.status='conflict'
    view.ticket.records.reverse()
    const result=await view.confirm(()=>{
      assert.deepEqual(requests,[...tasks,...[...tasks].reverse(),...tasks])
      return at
    })
    assert.equal(result.authority,false)
    assert.equal(result.status,'consistent')
    assert.equal(result.applicableState,'present')
    assert.equal(result.items[0].finding.source,finding.source)
    assert.equal(result.items[0].revision,1)
    assert.ok(!JSON.stringify(result).includes('private'))
    assert.throws(()=>{result.items[0].finding.state='absent'},TypeError)
    assert.throws(()=>{result.status='conflict'},TypeError)
    assert.throws(()=>{result.items.pop()},TypeError)
    const expired=await view.confirm(()=>end)
    assert.equal(expired.status,'unresolved')
    assert.equal(expired.applicableState,null)
    assert.equal(expired.reviewRequired,true)
    assert.ok(expired.items.every(x=>x.review.reason==='expired'&&x.review.recordedState==='present'))
  }
})
test('one expired member can never turn a conflict into a usable single answer',async()=>{
  const {read}=await setup({...finding,state:'absent',validUntil:'2026-12-01T00:00:00.000Z'})
  const v=await portable.reviewExchange(read,input)
  for(const [time,status] of [[at,'conflict'],[end,'partial']]){
    const x=await v.confirm(()=>time)
    assert.equal(x.status,status)
    assert.equal(x.reviewRequired,true)
    assert.equal(x.applicableState,null)
  }
})
test('invalid display clocks, lost access and changed pins do not yield a report',async()=>{
  const {read,write}=await setup()
  let lost=false
  const v=await portable.reviewExchange(r=>{if(lost&&r.task==='item1')throw Error('NO_ACCESS');return read(r)},input)
  await assert.rejects(v.confirm(at),/BAD_CLOCK/)
  await assert.rejects(v.confirm(()=>null),/BAD_COMPARISON/)
  await assert.rejects(v.confirm(()=>'2026-02-30T00:00:00.000Z'),/BAD_COMPARISON/)
  lost=true
  await assert.rejects(v.confirm(),/NO_ACCESS/)
  lost=false
  const target={project,task:'item1'}
  const {guard}=await read({op:'boot',...target})
  await write({op:'save',...target,guard,data:{next:'changed'}})
  await assert.rejects(v.confirm(),/REVIEW_CHANGED/)
})
test('owner proof is required on direct metadata even if every listing looks private',async()=>{
  for(const root of [true,false]){
    const {api,folder,read}=await setup()
    const name=prefix+'get_file_metadata',get=api[name]
    api[name]=async x=>{
      const v=await get(x)
      if((x.fileId===folder)===root)delete v.structuredContent.permissions
      return v
    }
    await assert.rejects(read({op:'resume',project,task:'item0'}),/NON_OWNER_ACCESS/)
  }
})
test('listing without permission details still works when metadata proves ownership',async()=>{
  const {api,read}=await setup()
  const name=prefix+'list_folder_page',list=api[name]
  api[name]=async x=>{
    const v=await list(x)
    for(const f of v.structuredContent.files)delete f.permissions
    return v
  }
  assert.equal((await read({op:'resume',project,task:'item0'})).state,'open')
  const listResult=await read({op:'browse',project})
  assert.equal(listResult.tasks.partial,false)
  assert.equal(listResult.tasks.candidates.length,2)
})
test('ambiguous listings stop reads and writes before any change in each distribution',async()=>{
  const {api,io,folder,run}=await setup(finding,'flat')
  const {guard}=await run({op:'boot',project,task:'item0'})
  const name=prefix+'list_folder_page',list=api[name]
  const before=structuredClone(io.files)
  for(const extra of [{has_more:true},{hasMore:true},{nextPageToken:'omitted'},{nextPageToken:'x',next_page_token:'y'}]){
    api[name]=async x=>{
      const v=await list(x)
      Object.assign(v.structuredContent,extra)
      return v
    }
    for(const code of [require('../cloud-agent-reader'),require('../cloud-agent'),require('../cloud-agent-extended'),portable,recovery]){
      await assert.rejects(code(api,folder)({op:'resume',project,task:'item0'}),/INCOMPLETE_LIST/)
      if(code!==require('../cloud-agent-reader'))
        await assert.rejects(code(api,folder,{write:true})({op:'save',allowWrite:true,project,task:'item0',guard,
          data:{next:'must not be written'}}),/INCOMPLETE_LIST/)
    }
  }
  assert.deepEqual(io.files,before)
})

for(const [layout,mutations,resumed] of [['partitioned',14,18],['tree',18,26]]){
  test(layout+' disconnect before and after each write, retain warnings until search is usable',async()=>{
    const stats=await require('./restore-drill')(layout)
    assert.deepEqual(stats,{targetLayout:layout,mutations,resumed,
      held:{MISSING_HEAD_OR_HISTORY:8,CONFLICT:2},fallback:10,indexReview:6})
  })
}
