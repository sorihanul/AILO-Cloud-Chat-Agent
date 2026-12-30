// Optional host-side dialogue helper. Free text is input, never write authority.
function openWorkspace(read,focus){
  'use strict'
  const check=(ok,code)=>{if(!ok)throw Error(code)}
  const id=v=>typeof v==='string' && /^[A-Za-z0-9가-힣_-]{1,40}$/.test(v)
  const {project,task,thread}=focus||{}
  check(typeof read==='function' && id(project) && Object.keys(focus).length===2 &&
    Object.hasOwn(focus,'project') && Object.hasOwn(focus,thread===undefined?'task':'thread') &&
    (thread===undefined?id(task):task===undefined&&id(thread)),'BAD_FOCUS')
  const scope=thread?{project,thread}:{project,task}
  const copy=x=>JSON.parse(JSON.stringify(x))
  // Only an entire, unambiguous quoted request gets a draft. Anything else
  // is still available to the host for interpretation as ordinary dialogue.
  function extract(text){
    const q=text.trim()
    const m=/^(?:다음\s*(?:할\s*일|작업|행동)(?:은|는|을|를)?\s*(?:"([^"“”\r\n]+)"|“([^"“”\r\n]+)”|‘([^‘’“”"\r\n]+)’)(?:으로|로)?\s*(?:저장|기록|변경)(?:해(?:\s*줘|주세요)?|해주세요)|(?:save|set) (?:the )?next (?:step|task) (?:to |as )?"([^"“”\r\n]+)")\.?$/iu.exec(q)
    return m && (m[1]||m[2]||m[3]||m[4])
  }
  return async function ask(text,format='ailo'){
    check(typeof text==='string' && text.trim() && text.length<=16000,'BAD_WORK_TEXT')
    check(format==='json'||format==='ailo','BAD_FORMAT')
    const r=await read({op:'resume',...scope,text,format})
    check(r?.op==='resume' && r.authority===false && r.project===project && id(r.task) &&
      (thread || task===r.task) && ['open','closed','blocked'].includes(r.state),'INVALID_READER')
    const result={authority:false,state:r.state,task:r.task,next:r.candidate??null,modelInput:r.modelInput}
    if(typeof CCA_READER!=='undefined' && CCA_READER)return result
    const next=extract(text)
    if(!next || r.state!=='open')return result
    if(!next.trim() || next!==next.trim() || next.length>1200 || /[\u0000-\u001f]/.test(next))
      return {...result,reason:'review-text'}
    if(next===r.candidate)return {...result,reason:'unchanged'}
    const draft={...scope,task:r.task,previous:r.candidate,next}
    const item={...scope,task:r.task,data:{next},guard:copy(r.guard)}
    const recovery=thread?{op:'saveLinked',...item}:{op:'saveBatch',project,
      items:[{task:r.task,data:{next},guard:item.guard}]}
    let used=false
    async function commit(write,approval){
      check(!used,'ALREADY_ATTEMPTED')
      check(typeof write==='function' && approval?.approved===true &&
        Object.keys(approval).length===Object.keys(draft).length+1 &&
        Object.entries(draft).every(([k,v])=>Object.hasOwn(approval,k)&&approval[k]===v),
        'APPROVAL_REQUIRED')
      used=true
      const receipt=await write({...copy(recovery),allowWrite:true})
      if(receipt?.confirmed!==true)return {authority:false,confirmed:false,receipt}
      const guard=receipt.results?.[0]?.guard
      check(guard?.task && (!thread || guard.conversation),'RECHECK_REQUIRED')
      const now=await read({op:'resume',...scope,guard,format:'json'})
      check(now.authority===false && now.project===project && now.task===r.task &&
        now.state==='open' && now.candidate===next && now.guard?.task===guard.task &&
        (!thread || now.guard?.conversation===guard.conversation),'RECHECK_REQUIRED')
      return {authority:false,confirmed:true,receipt,task:r.task,next}
    }
    return {...result,draft:copy(draft),recovery:copy(recovery),commit}
  }
}
if(typeof module!=='undefined') module.exports=openWorkspace
