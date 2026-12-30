// Read only the caller's bounded list. No index, implicit project or global search.
function reviewScope(input){
  const slug=v=>typeof v==='string' && /^[A-Za-z0-9가-힣_-]{1,40}$/.test(v)
  const {project,tasks,subject,scope,at}=input||{}
  if(!input||typeof input!=='object'||Array.isArray(input)||
    !Object.keys(input).every(k=>['project','tasks','subject','scope','at'].includes(k))||
    !slug(project)||!Array.isArray(tasks)||!tasks.length||tasks.length>8||
    ![subject,scope].every(v=>typeof v==='string'&&v.trim()&&v.length<=1200)||
    typeof at!=='string'||at.length!==24||!Number.isFinite(Date.parse(at))||
    new Date(at).toISOString()!==at)throw Error('BAD_COMPARISON')
  const keys=[...tasks]
  if(!keys.every(slug)||new Set(keys).size!==keys.length)throw Error('BAD_COMPARISON')
  return {project,tasks:keys,subject,scope,at}
}
async function compareTasks(read,input){
  const {project,tasks,subject,scope,at}=reviewScope(input)
  const evaluate=typeof applicableFinding==='function'?applicableFinding:require('../handoff').applicableFinding
  if(typeof read!=='function')throw Error('BAD_COMPARISON')
  const items=[],guards=[],versions=['agent','profile','project','task']
  async function current(task){
    const r=await read({op:'resume',project,task,format:'json'})
    const record=r?.modelInput?.memory?.task
    if(r?.authority!==false||r.op!=='resume'||r.project!==project||r.task!==task||
       !record||!Number.isSafeInteger(record.rev)||record.rev<1||
       !versions.every(k=>typeof r.guard?.[k]==='string'&&r.guard[k]&&
         (k==='agent'||/^[a-f0-9]{64}$/.test(r.guard[k]))))throw Error('INCOMPATIBLE_READER')
    return {guard:{...r.guard},record}
  }
  // Open all records before closing any. A change aborts the entire comparison.
  for(const task of tasks){
    const {guard,record}=await current(task)
    if(guards.length&&versions.slice(0,3).some(k=>guard[k]!==guards[0][k]))throw Error('COMPARISON_CHANGED')
    guards.push(guard)
    const f=record.finding?{...record.finding}:{state:'unrecorded'}
    const review=evaluate(f,{subject,scope,at})
    items.push({task,revision:record.rev,hash:guard.task,review,finding:f,
      decision:record.decision??null,evidence:[...(record.evidence||[])]})
  }
  for(let i=tasks.length-1;i>=0;i--){
    const {guard,record}=await current(tasks[i])
    if(versions.some(k=>guard[k]!==guards[i][k])||record.rev!==items[i].revision)
      throw Error('COMPARISON_CHANGED')
  }
  const selected=items.filter(x=>x.review.applicableState!==null)
  const {status,applicableState,reviewRequired}=reviewResult(items)
  const sources=new Map()
  for(const x of selected){
    const label=x.finding.source
    if(!sources.has(label))sources.set(label,[])
    sources.get(label).push(x.task)
  }
  const modelInput={kind:'untrusted-data',subject,scope,at,status,reviewRequired,applicableState,
    records:items.map(x=>({task:x.task,reason:x.review.reason,state:x.review.applicableState})),
    authority:false}
  return {authority:false,project,subject,scope,at,status,reviewRequired,applicableState,items,
    sourceLabels:[...sources].map(([label,tasks])=>({label,tasks})),modelInput}
}
function reviewResult(items){
  const selected=items.filter(x=>x.review.applicableState!==null)
  const states=new Set(selected.map(x=>x.review.applicableState))
  const status=states.size>1?'conflict':!selected.length?'unresolved':
    selected.length!==items.length?'partial':items.length===1?'single':'consistent'
  const reviewRequired=!['single','consistent'].includes(status)
  const applicableState=reviewRequired?null:selected[0].review.applicableState
  return {status,reviewRequired,applicableState}
}
if(typeof module!=='undefined')module.exports=Object.assign(compareTasks,{reviewScope,reviewResult})
