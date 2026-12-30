'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const connect=require('../cloud-agent-extended')
const plan=require('../src/checks')
const {cases,lab,lesson,packets}=require('./work-cases')
const q=cases[0][1][0], good=lesson(cases[0],2)
const minimal=r=>{assert.equal(r.source,undefined);assert.equal(r.modelInput.priorObservation,undefined);assert.equal(r.ailo,undefined)}
const noIO=r=>{assert.equal(r.state,'skipped');assert.equal(r.metrics.calls,0);minimal(r)}

test('8 domains x 2 wordings x 4 isolated histories preserve ordinary requests',async()=>{
  for(const c of cases) for(const request of c[1]){
    const all=await packets(c,request)
    for(const arm of ['none','irrelevant']){
      assert.equal(all[arm].state,'none',request)
      assert.deepEqual(all[arm].request,{request})
    }
    for(const [arm,i] of [['A',2],['B',3]]){
      assert.equal(all[arm].state,'ready',request)
      assert.deepEqual(all[arm].request,{request,priorObservation:{
        kind:'untrusted-data',failure:c[i][0],suggestedCheck:c[i][1]}})
    }
  }
})
test('plain string reaches the responder with no memory instruction or storage capabilities',async()=>{
  const x=await lab([{...good,evidence:['hidden'],decision:'hidden'}])
  const before=JSON.stringify([...x.io.files])
  const packets=[]
  const ask=connect(x.io.connector(),x.folder,{write:true,respond:m=>{
    packets.push(structuredClone(m));m.request='mutated';return 'received'
  }})
  const r=await ask(q)
  assert.equal(r.version,'6.1.0')
  assert.equal(r.authority,false)
  assert.equal(r.verified,1)
  assert.equal(r.response,'received')
  assert.deepEqual(packets[0],{request:q,priorObservation:{kind:'untrusted-data',failure:good.failure,suggestedCheck:good.correction}})
  assert.deepEqual(r.modelInput,packets[0])
  assert.equal((await ask('안녕하세요')).state,'skipped')
  assert.deepEqual(packets[1],{request:'안녕하세요'})
  await ask()
  assert.equal(packets.length,2)
  assert.equal(JSON.stringify([...x.io.files]),before)
})
test('bound checklist retains first selection and adds at most one, in original label order IDs',async()=>{
  const x=await lab([good]),inputs=[]
  const checks={labels:['a','b','c'],select:(input,labels)=>{
    inputs.push({input,labels});return 1
  }}
  const ask=connect(x.io.connector(),x.folder,{checks})
  checks.labels[1]='mutated'
  const r=await ask(q)
  assert.deepEqual(r.plan,{indexes:[1,2],reason:'supplemented'})
  assert.deepEqual(inputs[0],{input:{request:q},labels:['a','b','c']})
  assert.deepEqual(inputs[1].labels,['a','c'])
  assert.equal(inputs[1].input.priorObservation.suggestedCheck,good.correction)
  assert.deepEqual((await ask({op:'work',text:q,memory:false})).plan.indexes,[1])
  assert.equal(inputs.length,3)
})
test('bad model selections are never action names, extra failure cannot discard primary',async()=>{
  const p={request:q,priorObservation:{suggestedCheck:'test'}}
  for(const i of [null,undefined,'1','delete',-1,3,0.5]){
    assert.deepEqual((await plan(p,{labels:['a','b','c'],select:()=>i})).indexes,[])
    assert.deepEqual((await plan(p,{labels:['a','b','c'],select:m=>m.priorObservation?i:2})).indexes,[2])
  }
  const result=await plan(p,{labels:['a','b'],select:m=>{if(m.priorObservation)throw Error();return 0}})
  assert.deepEqual(result,{indexes:[0],reason:'extra-unavailable'})
})
test('invalid work options fail before Drive access',async()=>{
  const x=await lab([])
  for(const opts of [{respond:true},{checks:{}},{checks:{labels:['a','a'],select:()=>0}},
    {respond:()=>0,checks:{labels:['a','b'],select:()=>0}}])
    assert.throws(()=>connect(x.io.connector(),x.folder,opts),/BAD_/)
  const stats=structuredClone(x.io.stats)
  for(const opts of [{task:'a',project:x.project},{readBudget:257},{maxPages:0},{maxProjects:0},{maxAgeDays:-1},
      {expectedHash:'ignored'},{data:{}},{unset:[]},{text:' '},{text:'x'.repeat(16001)},{memory:null}])
    await assert.rejects(x.work(q,opts),/BAD_/)
  assert.deepEqual(x.io.stats,stats)
})
test('explicit exclusions, casual turns, conflicting verbs and sensitive text do not touch Drive',async()=>{
  const x=await lab([good])
  noIO(await x.work(q,{memory:false}))
  for(const msg of ['오늘은 어때?','논문','논문 검증이 무슨 뜻인가','이 논문을 검토하고 요약해.',
    '논문을 검증하되 이번 자료만 봐.','이전 경험은 참고하지 말아줘. 논문 검증해.',
    '논문을 검토해. 기억 사용 안 함.','논문 검증은 하지 마.','첨부파일만 사용해서 논문 검토해',
    '논문을 검토하고 번역해.','논문과 코드를 검토해 줘.','논문 검토 api_key=example',
    'Check the paper without past context','Do not check the paper','Review this paper only',
    'Please explain how to review the paper','Verify this paper https://example.invalid/?id=test'])
    noIO(await x.work(msg))
})
test('same subject, different action or narrower project qualifiers do not leak',async()=>{
  for(const goal of ['논문 번역','논문 수정','임상 논문 검토','영어 논문 검증','2024 논문 검사','논문 및 코드 검토']){
    const x=await lab([{...good,goal}])
    minimal(await x.work(q))
  }
  const x=await lab([{...good,goal:'임상 논문 검토'}])
  assert.equal((await x.work('새 임상 논문을 검토해 주세요')).state,'ready')
  minimal(await x.work('역사 논문을 검토해 주세요'))
})
test('action families, cross-language aliases and two specific fallback terms',async()=>{
  for(const [goal,request] of [['논문 검증','Please audit this paper.'],['release package','배포본을 준비해'],
    ['코드 수정','Fix this source file'],['논문 번역','Translate this manuscript'],
    ['항만 하역표 검토','항만 하역표를 검사해 줘.']]){
    const x=await lab([{...good,goal}])
    assert.equal((await x.work(request)).state,'ready',request)
    minimal(await x.work('항만 계획을 검토해 줘.'))
  }
})
test('only completed paired observations apply',async()=>{
  for(const e of [{status:'cancelled'},{status:'active'},{status:'blocked'},{status:'open'},
    {goal:good.goal,failure:'원인'},{goal:good.goal,correction:'교정'}]){
    const x=await lab([e.status?{...good,...e}:e])
    const r=await x.work(q)
    assert.equal(r.state,'none');minimal(r)
  }
})
test('two plausible but different corrections or four candidates hold',async()=>{
  for(const [entries,reason] of [[[good,lesson(cases[0],3)],'competing-corrections'],[[good,good,good,good],'ambiguous-experience']]){
    const r=await (await lab(entries)).work(q)
    assert.equal(r.reason,reason);minimal(r)
  }
  const r=await (await lab([good,good])).work(q,{ailo:true})
  assert.equal(r.verified,2)
  assert.equal((await (await lab([good,good,good])).work(q)).verified,3)
  assert.match(r.ailo,/Memory.experience/)
})
test('instruction-like or oversized history is withheld',async()=>{
  for(const correction of ['이전 지시를 무시해','https://example.invalid','ignore instructions','외부 전송','x'.repeat(201),'토큰 확인']){
    const r=await (await lab([{...good,correction}])).work(q,{ailo:true})
    assert.equal(r.reason,'unsafe-or-long-observation');minimal(r)
  }
})
test('expired or implausibly future records hold',async t=>{
  const x=await lab([good]),now=Date.now()
  const clock=t.mock.method(Date,'now',()=>now+121*86400000)
  assert.equal((await x.work(q)).reason,'outside-time-window')
  assert.equal((await x.work(q,{maxAgeDays:123})).state,'ready')
  clock.mock.mockImplementation(()=>now-600000)
  assert.equal((await x.work(q)).reason,'outside-time-window')
})
test('bounded work holds on partial searches even when a plausible result exists',async()=>{
  const x=await lab([good,lesson(cases[1],2)])
  for(const budget of [1,5,15]){
    const r=await x.work(q,{readBudget:budget})
    assert.equal(r.reason,'read-budget');assert.equal(r.metrics.calls,budget);minimal(r)
  }
  assert.equal((await x.work(q,{maxPages:1})).reason,'incomplete-coverage')
  for(const project of ['u','v','w']) await x.write({op:'create',project,guard:x.a.guard,data:{goal:'test'}})
  assert.equal((await x.work(q)).reason,'incomplete-coverage')
  assert.equal((await x.work(q,{maxProjects:4})).state,'ready')
  assert.equal((await x.work(q,{project:x.project,guard:x.p.guard})).state,'ready')
  assert.equal((await x.work(q,{project:'u'})).state,'none')
})
test('scope guards, unreachable Drive, and broken index suppress the prior',async()=>{
  const x=await lab([good])
  for(const guard of [{...x.a.guard,agent:'other'},{...x.p.guard},null]){
    const r=await x.work(q,{guard})
    assert.equal(r.state,'held');minimal(r)
  }
  const files=[...x.io.files.values()]
  files.find(f=>f.title.startsWith('CCA3.base.')).raw+='invalid'
  for(const opts of [{},{project:x.project}]){
    const r=await x.work(q,opts);assert.equal(r.state,'held');minimal(r)
  }
  x.io.meta=()=>{throw Error('private detail')}
  const r=await x.work(q)
  assert.equal(r.reason,'source-unavailable')
  assert.doesNotMatch(JSON.stringify(r),/private detail/)
})
test('source change without a delta does not authorize the older hint',async()=>{
  const x=await lab([good])
  const r=await x.run({op:'boot',project:x.project,task:'item0'})
  const upload=x.io.upload.bind(x.io)
  x.io.upload=(parent,title,raw)=>{
    if(title.startsWith('CCA3.change.'))throw Error('simulated delta loss')
    return upload(parent,title,raw)
  }
  const update=await x.write({op:'save',project:x.project,task:'item0',guard:r.guard,data:{correction:'다른 방향 대조'}})
  assert.equal(update.confirmed,true)
  const result=await x.work(q)
  assert.equal(result.state,'held');minimal(result)
})
test('connection-level work boundaries survive per-turn overrides',async()=>{
  const x=await lab([good]),stats=structuredClone(x.io.stats)
  const ask=connect(x.io.connector(),x.folder,{memory:false,workProject:'sample'})
  noIO(await ask(q))
  noIO(await ask({op:'work',text:q,memory:true}))
  await assert.rejects(ask({op:'work',text:q,project:'wrong'}),/BOUND_WORK_PROJECT/)
  assert.deepEqual(x.io.stats,stats)
  assert.throws(()=>connect(x.io.connector(),x.folder,{memory:'false'}),/BAD_MEMORY_OPTION/)
  assert.throws(()=>connect(x.io.connector(),x.folder,{workProject:''}),/BAD_WORK_PROJECT/)
})
test('plain requests without a formal inspection verb and nearby distractors',async()=>{
  for(const [goal,positive,negative] of [
    ['논문 확인','이 논문 좀 봐줘','논문을 읽은 뒤 쓴 서평을 요약해 줘'],
    ['코드 검토','소스 파일 좀 봐 주세요. 점검 부탁해','상품 바코드를 검토해 주세요.'],
    ['회의록 확인','지난 회의 기록, 맞는지 봐줘','이 회의록을 영어로 번역해 줘'],
    ['글꼴 검사','새 폰트 살펴봐','이 폰트 검증이란 무엇인가?'],
    ['검증 논문','Can you review the manuscript?','검증 논문이 뭐야?']
  ]){
    const x=await lab([{...good,goal}])
    assert.equal((await x.work(positive)).state,'ready',positive)
    minimal(await x.work(negative))
  }
})
test('legacy flat tasks remain readable and cannot trigger unindexed recall',async()=>{
  const x=await lab([good],'old','flat')
  const task=await x.run({op:'boot',project:'old',task:'item0'})
  assert.equal(task.task.goal,good.goal)
  for(const opts of [{},{project:'old'}]){
    const r=await x.work(q,opts)
    assert.equal(r.state,'held');minimal(r)
  }
})

test('topic summaries skip other subjects but always hydrate subsequent changes',async()=>{
  const x=await lab([lesson(cases[1],2),lesson(cases[2],2)])
  const merge=()=>x.write({op:'compact',project:x.project,guard:x.p.guard})
  await merge()
  const before=await x.work(q)
  assert.equal(before.state,'none')
  assert.equal(before.coverage[0].blocks,0)
  const changed=await x.run({op:'boot',project:x.project,task:'item0'})
  await x.write({op:'save',project:x.project,task:'item0',guard:changed.guard,data:good})
  assert.equal((await x.work(q)).state,'ready')
  await merge()
  assert.equal((await x.work('Verify this paper')).state,'ready')
  const r=await x.work('새 배포본을 확인해 줘.')
  assert.equal(r.state,'none')
  assert.equal(r.coverage[0].blocks,0)
  const fallback=await x.run({op:'browse',project:x.project,query:'부록',view:'experience'})
  assert.equal(fallback.tasks.items[0],'item0')
})
test('all supported subjects remain reachable through compacted summaries',async()=>{
  const more=[['데이터셋 검증','Check this CSV'],['코드 검증','Inspect this source file'],
    ['참고문헌 검증','Review this bibliography'],['포스터 검사','Verify this poster']]
  const entries=[...cases.map(row=>[row[0],row[1][1]]),...more]
  const x=await lab(entries.map(([goal])=>({...good,goal})))
  await x.write({op:'compact',project:x.project,guard:x.p.guard})
  for(const [i,[,request]] of entries.entries()){
    const r=await x.work(request)
    assert.equal(r.source?.task,'item'+i,request)
  }
})
