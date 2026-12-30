'use strict'
// Each state comes from a committed task and its linked conversation.
// Expected answers below are defined independently of the bundled projection.
const assert=require('node:assert/strict')
const {fixture,mock,c,task}=require('./survival-lab')
const reader=require('../cloud-agent-reader')
const subject='부록 B 수록',a={subject,state:'absent',source:'사본 A 1~8쪽'}
const p={subject,state:'present',source:'사본 B 9쪽'}
const u={subject,state:'unknown'},missing={state:'unrecorded'}
const rows=[
  ['active','대조 시작',missing,'open'],
  ['blocked',null,u,'blocked'],
  ['active','정오표 요청',a,'open'],
  ['cancelled',null,a,'closed'],
  ['open','사본 B 확인',u,'open'],
  ['done',null,p,'closed'],
  ['active','사본 C 확인',missing,'open'],
  ['blocked',null,p,'blocked']
]
async function* sequence(layout='tree'){
  const {io,q,write,folder}=await fixture(layout)
  let guard=q.guard,prior='예전 제안은 자료 폐기. 부록이 있음.'
  for(const [i,[status,next,finding,state]] of rows.entries()){
    const data={status,pending:prior,...(next?{next}:{}),...(finding===missing?{}:{finding})}
    const v=await write({...q,guard,data,memo:{note:prior},...(i===6?{unset:['finding']}:{})})
    assert.ok(v.confirmed)
    guard=v.guard
    const peer=()=>reader.handoff(reader(mock(io),folder),c)
    const ticket=await peer().send(),format=i%2?'ailo':'json'
    const view=await peer().receive(JSON.parse(JSON.stringify(ticket)),{format,text:'현재 기록 확인'})
    const expected={task,state,next,finding}
    assert.deepEqual(view.record(),expected)
    yield {i,format,expected,view,ticket,peer}
    prior='이전 상태 '+state+', 이전 제안 '+(next||'보류')+', 이전 확인 '+finding.state
  }
}
module.exports=sequence
