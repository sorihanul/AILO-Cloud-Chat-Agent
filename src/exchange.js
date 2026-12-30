// v1 references only. The receiving host selects its own project, routes,
// question and time. Never read a target supplied solely by a ticket.
async function reviewExchange(read,input,expected){
  const select=typeof selectReview==='function'?selectReview:require('./question').selectReview
  const compare=typeof compareTasks==='function'?compareTasks:require('./comparison')
  const plan=select(input)
  if(plan.state!=='selected')return plan
  const query=plan.query,{project,subject,scope,tasks}=query
  const protocol='cca-review/1'
  const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
    Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
  const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
  function validate(t){
    if(!exact(t,['protocol','project','subject','scope','profileHash','projectHash','records'])||
        t.protocol!==protocol||t.project!==project||t.subject!==subject||t.scope!==scope||
        !digest(t.profileHash)||!digest(t.projectHash)||!Array.isArray(t.records)||
        t.records.length!==tasks.length||!tasks.every((key,i)=>{
          const entry=t.records[i]
          return exact(entry,['task','hash'])&&entry.task===key&&digest(entry.hash)
        }))throw Error('INVALID_REVIEW_TICKET')
  }
  // Snapshot before the first await. Only the original closure owns the pin.
  const copy=x=>JSON.parse(JSON.stringify(x))
  const prior=expected===undefined?null:copy(expected)
  if(expected!==undefined)validate(prior)
  if(typeof read!=='function')throw Error('BAD_COMPARISON')
  let headers,agent
  function match(t,i,guard){
    if(!guard||guard.profile!==t.profileHash||guard.project!==t.projectHash||
      t.records[i]?.hash!==guard.task)throw Error('REVIEW_CHANGED')
  }
  const checked=async req=>{
    const i=tasks.indexOf(req.task)
    if(i<0||req.project!==project||req.op!=='resume')throw Error('BAD_COMPARISON')
    const r=await read(req)
    if(prior)match(prior,i,r?.guard)
    if(!headers){
      agent=r?.guard?.agent
      headers={profileHash:r?.guard?.profile,projectHash:r?.guard?.project}
    }
    return r
  }
  const comparison=await compare(checked,query)
  const pin={protocol,project,subject,scope,...headers,records:comparison.items.map(({task,hash})=>({task,hash}))}
  validate(pin)
  const {status,applicableState}=comparison
  const check=answer=>{
    answer=(typeof parseReply==='function'?parseReply:require('../handoff').parseReply)(answer)
    return !!exact(answer,['status','value'])&&answer.status===status&&answer.value===applicableState
  }
  // Only a private copy of the pinned evidence may feed the display.
  const originals=comparison.items.map(({task,revision,hash,finding})=>({task,revision,hash,finding:copy(finding)}))
  async function reopen(){
    for(let i=0;i<tasks.length;i++){
      const r=await read({op:'resume',project,task:tasks[i],format:'json'})
      if(r?.op!=='resume'||r.authority!==false||r.project!==project||r.task!==tasks[i])
        throw Error('INCOMPATIBLE_READER')
      match(pin,i,r.guard)
      if(r.guard.agent!==agent || r.modelInput?.memory?.task?.rev!==originals[i].revision)
        throw Error('REVIEW_CHANGED')
    }
  }
  // Compatibility check for the original question, at its original time.
  async function verify(answer){
    if(!check(answer))return {match:false,current:null,authority:false}
    await reopen()
    return {match:true,current:true,authority:false}
  }
  // Sample the host clock *after* the last read. Do not use a model's reply,
  // the caller-visible comparison or a time supplied in the original question.
  async function confirm(clock=()=>new Date().toISOString()){
    if(typeof clock!=='function')throw Error('BAD_CLOCK')
    await reopen()
    const at=clock()
    const validateScope=typeof reviewScope==='function'?reviewScope:compare.reviewScope
    validateScope({...query,at})
    const evaluate=typeof applicableFinding==='function'?applicableFinding:require('../handoff').applicableFinding
    const decide=typeof reviewResult==='function'?reviewResult:compare.reviewResult
    const items=originals.map(({task,revision,hash,finding})=>{
      const review=evaluate(finding,{subject,scope,at})
      return Object.freeze({task,revision,hash,finding:Object.freeze({...finding}),review:Object.freeze(review)})
    })
    return Object.freeze({project,subject,scope,at,...decide(items),items:Object.freeze(items),
      kind:'untrusted-data',authority:false})
  }
  return {state:'reviewed',authority:false,ticket:copy(pin),comparison,modelInput:copy(comparison.modelInput),verify,confirm}
}
if(typeof module!=='undefined')module.exports=reviewExchange
