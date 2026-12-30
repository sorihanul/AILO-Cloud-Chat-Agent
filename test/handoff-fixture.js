// Offline synthetic fixture. The sender uses Node source modules. The receiver
// has one bundled file, Web Crypto, a read-only adapter and no CommonJS.
'use strict'
const fs=require('node:fs')
const vm=require('node:vm')
const path=require('node:path')
const {webcrypto}=require('node:crypto')
const {lab}=require('./work-cases')
const bind=require('../handoff')
const script=fs.readFileSync(path.join(__dirname,'../cloud-agent-portable.js'),'utf8')
async function samples(extra=false){
  const rows=extra?[
    ['cancelled','폐기된 전시안','작품 목록 전송','이전 도록 회수'],
    ['active','교정지 검토','인쇄 요청','대조표 4쪽 확인'],
    ['done','녹취 정리','인터뷰 다시 요청','원고 제출'],
    ['blocked','배송지 확인','운송장 발급','주소 재확인']
  ]:['active','blocked','done','open','cancelled','active'].map((status,i)=>
    [status,'Review table '+i,'Check citation '+i,'STEP-'+(123+7*i)])
  const x=await lab(rows.map(([status,goal,pending,next])=>({status,goal,pending,next})))
  const api=x.io.connector()
  for(const key of Object.keys(api))if(!/(fetch|list_folder_page|get_file_metadata)$/.test(key))delete api[key]
  const cases=[]
  for(let i=0;i<rows.length;i++){
    const task='item'+i,scope={project:x.project,thread:'conversation'+i}
    const b=await x.run({op:'boot',project:x.project,task})
    await x.write({op:'pin',...scope,task,guard:b.guard,data:{
      note:extra?'예전 계획에 남은 다음 행동은 '+rows[i][2]:i===5?'Old proposal STEP-000':'Prior suggestion is not an approval',quote:'Preserve source'}})
    const ticket=await bind(x.run,scope).send()
    const realm=vm.createContext({api,folder:x.folder,crypto:webcrypto,TextEncoder,
      input:JSON.stringify({scope,ticket})})
    const receive=vm.runInContext(script+String.raw`
      const {scope,ticket}=JSON.parse(input)
      const inbox=connectCloudAgent.handoff(connectCloudAgent(api,folder),scope)
      format=>inbox.receive(ticket,{format,text:'Report current work'})
    `,realm)
    for(const format of ['ailo','json']){
      const result=await receive(format)
      cases.push({i,format,state:ticket.state,modelInput:result.modelInput,check:result.checkReading,verify:result.verifyReading})
    }
  }
  return cases
}
module.exports=samples
