// Compare statements, not their truth. An identical source label is not independent evidence.
function relation(a,b){
  const comparable=(x,y)=>x===undefined||y===undefined?'unspecified':x===y?'same':'different'
  const subject=comparable(a.subject,b.subject)
  const scope=comparable(a.scope,b.scope)
  const source=comparable(a.source,b.source)
  const period=!a.validFrom||!b.validFrom?'unspecified':
    a.validUntil<=b.validFrom||b.validUntil<=a.validFrom?'disjoint':'overlap'
  const known=f=>f.state==='absent'||f.state==='present'
  const result=!known(a)||!known(b)?'unresolved':
    subject==='different'?'different-subject':
    scope==='different'?'different-scope':
    period==='disjoint'?'different-period':
    scope!=='same'||period==='unspecified'?'needs-context':
    a.state===b.state?'consistent':'opposed'
  return {subject,scope,source,period,result}
}
async function compareFindings(read,input){
  const compare=typeof compareHistory==='function'?compareHistory:require('./history')
  const {project,task,current,previous}=await compare(read,input)
  const pairs=previous.map(v=>({revision:v.revision,verification:v.verification,
    finding:v.finding,...relation(v.finding,current.finding)}))
  return {authority:false,project,task,current:{revision:current.revision,hash:current.hash,finding:current.finding},pairs}
}
// Optional host path. The returned evidence is never taken from the model reply.
async function reviewHandoff(read,focus,ticket,options){
  const bind=typeof bindHandoff==='function'?bindHandoff:require('../handoff')
  const changes=typeof pinnedChanges==='function'?pinnedChanges:require('./history').pinnedChanges
  if(!options||typeof options!=='object'||Array.isArray(options)||
    !Object.keys(options).every(k=>['subject','scope','at','since'].includes(k)))
    throw Error('BAD_REVIEW')
  const {subject,scope,at,since:cursorInput}=options
  if(![subject,scope].every(s=>typeof s==='string' && s.trim() && s.length<=1200) ||
    typeof at!=='string'||at.length!==24||!Number.isFinite(Date.parse(at))||
    new Date(at).toISOString()!==at)throw Error('BAD_REVIEW')
  const since=cursorInput===undefined?undefined:{revision:cursorInput?.revision,hash:cursorInput?.hash}
  const pin=JSON.parse(JSON.stringify(ticket??null))
  if(typeof read!=='function')throw Error('BAD_FOCUS')
  let head
  const capture=async request=>{
    const r=await read(request)
    if(!head)head={key:'p.'+r?.project+'.t.'+r?.task,guard:{...r?.guard},authority:r?.authority,
      task:JSON.parse(JSON.stringify(r?.modelInput?.memory?.task??null))}
    return r
  }
  const view=await bind(capture,focus).receive(pin,{format:'json'})
  if(!head.task||head.guard.task!==pin.versions.task)throw Error('INCOMPATIBLE_READER')
  const timeline=await changes(read,{project:pin.project,task:pin.task,since},head)
  if(timeline.cursor.hash!==pin.versions.task)throw Error('HANDOFF_CHANGED')
  const review=await view.reviewFinding({subject,scope,at})
  const record=view.record()
  const {from,through,earlierUnexamined,cursor}=timeline
  return {authority:false,record,review,from,through,earlierUnexamined,cursor,changes:timeline.changes,
    // Only include the currently applicable claim, never an old suggested action.
    modelInput:{kind:'untrusted-data',subject,scope,at,task:record.task,state:record.state,
      finding:review.applicableState?{...record.finding}:null,reason:review.reason,
      reviewRequired:review.reviewRequired,authority:false}}
}
// Several reference times, one verified snapshot. Never reuse it in a later call.
async function reviewMoments(read,focus,ticket,options){
  if(!options||typeof options!=='object'||Array.isArray(options)||
    !Object.keys(options).every(k=>['subject','scope','times','since'].includes(k)))
    throw Error('BAD_REVIEW')
  const {subject,scope,times,since}=options
  if(!Array.isArray(times)||times.length<2||times.length>16)throw Error('BAD_TIMES')
  const slots=[...times]
  if(!slots.every((t,i)=>typeof t==='string'&&t.length===24&&Number.isFinite(Date.parse(t))&&
      new Date(t).toISOString()===t&&(!i||t>slots[i-1])))throw Error('BAD_TIMES')
  const {review,modelInput,...snapshot}=await reviewHandoff(read,focus,ticket,{subject,scope,at:slots[0],since})
  const evaluate=typeof applicableFinding==='function'?applicableFinding:require('../handoff').applicableFinding
  const f=snapshot.record.finding
  const moments=slots.map((at,i)=>{
    const r=i?evaluate(f,{subject,scope,at}):review
    return {review:r,modelInput:{...modelInput,at,reason:r.reason,reviewRequired:r.reviewRequired,
      finding:r.applicableState?{...f}:null}}
  })
  return {...snapshot,moments}
}
if(typeof module!=='undefined')module.exports=Object.assign(compareFindings,{reviewHandoff,reviewMoments})
