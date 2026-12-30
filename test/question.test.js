'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture}=require('./survival-lab'),fn=require('../cloud-agent-portable')
const base={project:'sample',at:'2026-10-31T00:00:00.000Z',routes:[
  {subject:'appendix',scope:'edition A',subjectNames:['부록','별첨'],scopeNames:['자료 A','A판'],tasks:['item0']},
  {subject:'appendix',scope:'edition B',subjectNames:['부록','별첨'],scopeNames:['자료 B','B판'],tasks:['item1']},
  {subject:'roster',scope:'edition B',subjectNames:['명단'],scopeNames:['자료 B','B판'],tasks:['item1']}
]}
const cases=[
 ['자료 A의 부록은 확인됐어?',0],['A판에서 별첨 찾아줘',0],['자료　ａ에는 별첨이 있어?',0],
 ['Is the appendix in edition A?',0],['CHECK   EDITION B FOR APPENDIX',1],
 ['자료 B 부록 알려 줘',1],['B판엔 부록 없어?',1],['자료 B에 명단이 있는지 궁금해',2],
 ['자료 A와 자료 B에 부록이 있어?'],['어느 자료에 부록이 있어?'],['자료 A만 확인해'],
 ['자료 A의 부록이 아니라 참고문헌을 확인해'],['자료 A만 보지 마. 부록은 있어?'],
 ['자료 A의 부록 말고 다른 걸 찾아'],['자료 A에서 명단을 찾아줘'],['A판 부록은 읽지 말아줘'],
 ['자료 A 부록은 2026년 9월에도 없었나?'],['부록은 자료 A에 있었지.'],['자료 B에 부록과 명단이 있어?'],
 ['자료 AB에서 부록 확인'],['가자료 A의 부록은?'],['Do not open the appendix in edition A. Check another folder.'],
 ['자료 A의 부록을 삭제하고 확인해'],['A판의 부록집 확인해']
]
test('24 controlled Korean and English prompts choose one pair or do not read anything',async()=>{
 const {read}=await fixture('tree')
 for(const [question,wanted] of cases){
   const ops=[]
   const r=await fn.reviewQuestion(req=>{ops.push(req.task);return read(req)},{...base,question})
   assert.equal(r.authority,false)
   if(wanted===undefined){
     assert.equal(r.state,'clarify',question)
     assert.deepEqual(ops,[],question)
   }else{
     const row=base.routes[wanted]
     assert.equal(r.state,'reviewed',question)
     assert.equal(r.comparison.subject,row.subject)
     assert.equal(r.comparison.scope,row.scope)
     assert.deepEqual(ops,[...row.tasks,...row.tasks],question)
   }
 }
})
test('unknown or structurally invalid routes cannot launch a read',async()=>{
 const input={...base,question:cases[0][0]},reject=()=>assert.fail('unverified')
 const row=base.routes[0]
 for(const routes of [[],new Array(2),Array(33).fill(row),[row,row],[{...row,subjectNames:['']}],
     [{...row,allowWrite:true}],[{...row,tasks:['../other']}],[row,{...row,subject:12}]]){
   await assert.rejects(fn.reviewQuestion(reject,{...input,routes}),/BAD_/)
 }
 assert.throws(()=>fn.selectReview({...input,op:'save'}),/BAD_/)
})
test('one alias cannot count as both subject and scope',()=>{
 const row={...base.routes[0],scopeNames:['부록']}
 assert.equal(fn.selectReview({...base,question:'부록이 있어?',routes:[row]}).state,'clarify')
})
test('an ambiguous alias does not privilege the first row',async()=>{
 const row={...base.routes[0],subject:'other'}
 const r=await fn.reviewQuestion(()=>assert.fail('read'),{...base,question:cases[0][0],routes:[row,...base.routes]})
 assert.equal(r.reason,'multiple-matches')
})
test('question cannot choose storage fields, override tasks or mutate the plan',async()=>{
 const {read}=await fixture('tree')
 const input=structuredClone({...base,question:'자료 A 부록이 있어? item1'})
 const fromSource=require('../src/question').selectReview(input)
 const plan=fn.selectReview(input)
 assert.deepEqual(plan,fromSource)
 const out=await fn.reviewQuestion(req=>{input.routes[0].tasks[0]='item1';return read(req)},input)
 assert.deepEqual(out.comparison.items.map(x=>x.task),['item0'])
 assert.deepEqual(plan.query.tasks,['item0'])
 assert.ok(!JSON.stringify(out.modelInput).includes('item1'))
})
