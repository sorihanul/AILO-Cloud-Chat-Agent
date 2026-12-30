// Local synthetic example. Uses the actual bundled client and a memory-backed
// Drive adapter. The staging adapter needs the Node and shell on this computer.
'use strict'
const assert=require('node:assert/strict')
const Fake=require('../test/drive-fake')
const connect=require('../cloud-agent-portable')
async function main(){
  const io=new Fake(),folder=io.mkdir('root','sample'),tools=io.connector()
  const project='문헌',task='표확인',thread='검토A'
  const state=await connect.start(tools,folder)
  assert.equal(state.state,'empty')
  const write=connect(tools,folder,{write:true})
  const create=q=>write({...q,allowWrite:true})
  const a=await create({op:'init',data:{name:'모래',role:'문헌 검토'}})
  const p=await create({op:'create',project,guard:a.guard,data:{goal:'표의 출처 대조'}})
  const t=await create({op:'create',project,task,guard:p.guard,
    data:{goal:'표 검증',status:'active',next:'표 1 확인',evidence:['원문']}})
  await create({op:'pin',project,task,thread,guard:t.guard,data:{quote:'표 번호 유지'}})
  const scope={project,thread},before=await connect.start(tools,folder,scope,'지난번에 어디까지 했지?')
  const now=before.turn
  assert.equal(now.next,'표 1 확인')
  console.log('모의 Drive · 처음 열기 →',now.next)
  const change=await before.ask('다음 할 일은 “표 2 확인”으로 저장해 줘.')
  console.log('저장 제안 →',change.draft.next)
  assert.equal((await connect.start(tools,folder,scope)).next,now.next)
  // The example simulates a separate approval for a fixed change.
  const receipt=await change.commit(write,{project,task,thread,previous:'표 1 확인',next:'표 2 확인',approved:true})
  assert.equal(receipt.confirmed,true)
  const ask=connect.workspace(connect(io.connector(),folder),scope)
  const view=await ask('새 대화야. 다음 할 일 알려줘.','json')
  assert.equal(view.next,'표 2 확인')
  assert.equal(view.modelInput.memory.conversation.quote,'표 번호 유지')
  assert.deepEqual(view.modelInput.memory.task.evidence,['원문'])
  console.log('모의 승인 후 새 연결 →',view.next)
  const old=await connect(io.connector(),folder)({op:'inspect',project,task,revision:1})
  assert.equal(old.historical.next,now.next)
  console.log('앞선 판본 →',old.historical.next)
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
