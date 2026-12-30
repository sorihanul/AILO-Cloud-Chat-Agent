// Host-provided labels identify a read-only scope. Text cannot supply queries,
// file IDs, dates, functions or authority. No global fallback on a missed match.
function selectReview(input){
  const scopeCheck=typeof reviewScope==='function'?reviewScope:require('./comparison').reviewScope
  const {project,at,question,routes}=input||{}
  const check=ok=>{if(!ok)throw Error('BAD_REVIEW_ROUTES')}
  const keys=(obj,allowed)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
    Object.keys(obj).every(k=>allowed.includes(k))
  check(keys(input,['project','at','question','routes'])&&typeof question==='string'&&
    question.trim()&&question.length<=2000&&Array.isArray(routes)&&routes.length&&routes.length<=32)
  const normalize=x=>x.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu,' ')
  const text=normalize(question)
  const contains=label=>{
    const phrase=normalize(label)
    let pos=0
    while((pos=text.indexOf(phrase,pos))>=0){
      const left=text.slice(0,pos),right=text.slice(pos+phrase.length)
      // A label embedded in a longer identifier must not select its shorter route.
      if(!/[\p{L}\p{N}\p{M}_][\p{Pd}./\\:#@]?$/u.test(left)&&
        /^(?:(?:에서는|에는|에서|에|의|을|를|은|는|이|가|도|와|과|만|로|으로|까지|쪽|엔|라고|이나|나|이랑|랑|인지|에선))?(?![\p{Pd}./\\:#@]?[\p{L}\p{N}\p{M}_])/u.test(right))return true
      pos++
    }
    return false
  }
  function matches(value,names=[]){
    check(Array.isArray(names)&&names.length<=8&&[...names].every(n=>
      typeof n==='string'&&n.trim()&&n.length<=120&&/[\p{L}\p{N}]/u.test(n)))
    return [...new Set([value,...names].filter(contains).map(normalize))]
  }
  const hits=[],subjects=new Set(),scopes=new Set(),rows=new Set()
  for(const route of routes){
    check(keys(route,['tasks','scope','subject','subjectNames','scopeNames']))
    const {tasks,scope,subject,subjectNames,scopeNames}=route
    const query=scopeCheck({project,at,tasks,scope,subject})
    const key=JSON.stringify([subject,scope])
    check(!rows.has(key));rows.add(key)
    const a=matches(subject,subjectNames),b=matches(scope,scopeNames)
    if(a.length)subjects.add(subject)
    if(b.length)scopes.add(scope)
    if(a.some(x=>b.some(y=>!x.includes(y)&&!y.includes(x))))hits.push(query)
  }
  const hold=reason=>({state:'clarify',authority:false,reason})
  if(!/[?]|확인|알려|비교|검토|조회|보여|궁금|찾아|살펴|있어|없어|\b(?:check|show|review|compare)\b/u.test(text))
    return hold('no-question')
  if(/말고|제외|아닌|아니라|아니고|빼고|대신|지\s*(?:는|도)?\s*(?:마|말|않)|취소|작년|재작년|예시|하지\s*못|안\s*(?:보|읽|열|해|봐|찾)|금지|삭제|저장|수정|변경해|업로드|전송|실행|어제|지난|언제|이전|내일|[0-9]{1,4}([./-][0-9]|년|월|일)|\b(?:except|exclude|instead|not|never|don['’]t|cancel|ignore|delete|save|update|send|yesterday|tomorrow|previous|last|when)\b/u.test(text))
    return hold('confirm-intent')
  if(subjects.size>1||scopes.size>1||hits.length>1)return hold('multiple-matches')
  if(!subjects.size)return hold('subject-needed')
  if(!scopes.size)return hold('scope-needed')
  if(hits.length!==1)return hold('no-matching-pair')
  return {state:'selected',authority:false,query:hits[0]}
}
async function reviewQuestion(read,input){
  const plan=selectReview(input)
  if(plan.state!=='selected')return plan
  const compare=typeof compareTasks==='function'?compareTasks:require('./comparison')
  const comparison=await compare(read,plan.query)
  return {state:'reviewed',authority:false,comparison,modelInput:comparison.modelInput}
}
if(typeof module!=='undefined')module.exports=Object.assign(reviewQuestion,{selectReview})
