// Optional host-side handoff for CCA readers. Use a trusted read-only
// connection on each side. The ticket is a reference, never an input prompt.
function bindHandoff(read,focus){
  'use strict'
  const check=(ok,code)=>{if(!ok)throw Error(code)}
  const slug=v=>typeof v==='string' && /^[A-Za-z0-9가-힣_-]{1,40}$/.test(v)
  const exact=(v,names)=>v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).length===names.length && names.every(k=>Object.hasOwn(v,k))
  const {project,task,thread}=focus||{}
  check(typeof read==='function' && slug(project) &&
    exact(focus,['project',thread===undefined?'task':'thread']) &&
    slug(thread===undefined?task:thread),'BAD_FOCUS')
  const where=thread===undefined?{project,task}:{project,thread}
  const required=['profile','project','task',...(thread?['conversation']:[])]
  const protocol='cca-handoff/1'
  function validate(t){
    check(exact(t,['protocol','project','task','thread','state','versions']) &&
      t.protocol===protocol && t.project===project && t.thread===(thread??null) &&
      slug(t.task) && (thread || t.task===task) && ['open','closed','blocked'].includes(t.state) &&
      exact(t.versions,required) && required.every(k=>typeof t.versions[k]==='string' &&
        /^[a-f0-9]{64}$/.test(t.versions[k])),'INVALID_TICKET')
  }
  async function fetchState(format,text,pin){
    const r=await read({op:'resume',...where,format,...(pin&&thread?{pin}:{}),...(text?{text}:{})})
    check(r?.op==='resume' && r.authority===false && r.project===project &&
      (r.state==='open'?typeof r.candidate==='string' && r.candidate.trim():r.candidate===undefined) &&
      (format==='json'?r.modelInput?.memory?.state===r.state:typeof r.modelInput?.handoff==='string'),
      'INCOMPATIBLE_READER')
    const ticket={protocol,project,task:r.task,thread:thread??null,state:r.state,
      versions:Object.fromEntries(required.map(k=>[k,r.guard?.[k]]))}
    validate(ticket)
    return {ticket,r}
  }
  async function send(){
    return (await fetchState('json','')).ticket
  }
  async function receive(input,options={}){
    const t=JSON.parse(JSON.stringify(input??null))
    validate(t)
    const {format='ailo',text=''}=options
    check(['ailo','json'].includes(format) && typeof text==='string','BAD_FORMAT')
    async function readPinned(mode,question){
      const result=await fetchState(mode,question,t)
      const {ticket}=result
      check(ticket.task===t.task && ticket.state===t.state &&
        required.every(k=>ticket.versions[k]===t.versions[k]),'HANDOFF_CHANGED')
      return result
    }
    const {ticket,r}=await readPinned(format,text)
    const expected=r.candidate??null
    const finding=r.finding?{...r.finding}:{state:'unrecorded'}
    // Match only the three declared fields. This cannot authorize an action.
    function checkReading(answer){
      answer=parseReply(answer)
      const match=!!exact(answer,['task','state','next']) && answer.task===ticket.task &&
        answer.state===ticket.state && answer.next===expected
      return {match,authority:false}
    }
    // Re-read after inference only when explicitly requested. No authority or lock.
    async function verifyReading(answer){
      if(!checkReading(answer).match)return {match:false,current:null,authority:false}
      const {r:now}=await readPinned('json','')
      check((now.candidate??null)===expected,'HANDOFF_CHANGED')
      return {match:true,current:true,authority:false}
    }
    // Project only what is recorded. The untrusted view is separate from the reference.
    const record=()=>({task:ticket.task,state:ticket.state,next:expected,finding:{...finding}})
    function matchesFact(f){
      return !!exact(f,Object.keys(finding)) && Object.keys(finding).every(k=>finding[k]===f[k])
    }
    function checkReport(answer){
      answer=parseReply(answer)
      const match=!!exact(answer,['task','state','next','finding']) &&
        checkReading({task:answer.task,state:answer.state,next:answer.next}).match &&
        matchesFact(answer.finding)
      return {match,authority:false}
    }
    async function verifyReport(answer){
      if(!checkReport(answer).match)return {match:false,current:null,authority:false}
      const {r:now}=await readPinned('json','')
      check((now.candidate??null)===expected && matchesFact(now.finding??{state:'unrecorded'}),'HANDOFF_CHANGED')
      return {match:true,current:true,authority:false}
    }
    // A current revision alone says nothing about the time a claim applies to.
    async function reviewFinding(input){
      check(exact(input,['subject','scope','at']),'BAD_REVIEW')
      const {subject,scope,at}=input
      check([subject,scope].every(s=>typeof s==='string' && s.trim() && s.length<=1200) &&
        typeof at==='string' && at.length===24 && Number.isFinite(Date.parse(at)) &&
        new Date(at).toISOString()===at,'BAD_REVIEW')
      await verifyReport(record())
      return applicableFinding(finding,{subject,scope,at})
    }
    return {authority:false,state:ticket.state,checkReading,verifyReading,reviewFinding,finding:{...finding},
      record,checkReport,verifyReport,
      modelInput:{...r.modelInput,scope:{project,task:ticket.task},
        ...(ticket.state==='open'?{}:{availability:{state:ticket.state,next:null}})}}
  }
  return {send,receive}
}
// Pure comparison for a snapshot that has already passed the ticket checks.
function applicableFinding(f,{subject,scope,at}){
  const reason=f.state==='unrecorded'?'unrecorded':
    f.subject!==subject?'different-subject':
    f.scope!==undefined && f.scope!==scope?'different-scope':
    f.state==='unknown'?'unknown':!f.scope?'scope-unspecified':
    !f.validFrom||!f.validUntil?'period-unspecified':
    at<f.validFrom?'not-yet-valid':at>=f.validUntil?'expired':'in-window'
  const applicable=reason==='in-window'
  return {authority:false,at,reason,reviewRequired:!applicable,
    recordedState:f.state,applicableState:applicable?f.state:null}
}
// A raw reply must not have two names for the same member, including escapes.
// JSON.parse retains only the last value. Compare member counts before and
// after parsing, skipping quoted strings (which may themselves contain JSON).
function parseReply(raw){
  if(typeof raw!=='string')return raw
  if(raw.length>65536)return null
  const members=text=>(text.match(/"(?:[^"\\]|\\.)*"|:/g)||[]).filter(t=>t===':').length
  try{
    const value=JSON.parse(raw)
    return members(raw)===members(JSON.stringify(value))?value:null
  }catch{return null}
}
if(typeof module !== 'undefined') module.exports=Object.assign(bindHandoff,{applicableFinding,parseReply})
