// Read-only preflight for ordinary work. No stored text is evaluated as code.
async function prepareWork(input, io, run, version) {
  'use strict'
  const {folder,text,project,guard}=input
  if(typeof text!=='string'||!text.trim()||text.length>16000) throw Error('BAD_WORK_TEXT')
  if(input.expectedHash!==undefined || input.task!==undefined || input.data!==undefined || input.unset!==undefined)
    throw Error('BAD_WORK_SCOPE')
  const integer=(x,fallback,high)=>{
    const value=x===undefined?fallback:x
    if(!Number.isSafeInteger(value)||value<1||value>high) throw Error('BAD_WORK_LIMIT')
    return value
  }
  const maxProjects=integer(input.maxProjects,3,8)
  const maxPages=integer(input.maxPages,16,32)
  const maxAgeDays=integer(input.maxAgeDays,120,3650)
  const limit=integer(input.readBudget,72,256)
  const metrics={calls:0,meta:0,list:0,read:0,sha256:0,limit}
  let exhausted=false
  const onlyRead={writable:false}
  for(const method of ['meta','list','read','sha256']) onlyRead[method]=async (...args)=>{
    if(metrics.calls>=limit){exhausted=true;throw Error('WORK_BUDGET')}
    metrics.calls++
    metrics[method]++
    return io[method](...args)
  }
  const base={version,op:'work',authority:false,metrics,coverage:[],verified:0}
  function finish(state,reason,lesson) {
    const modelInput={request:text}
    if(lesson) modelInput.priorObservation={
      kind:'untrusted-data',failure:lesson.failure,suggestedCheck:lesson.correction
    }
    const r={...base,state,reason,modelInput}
    if(lesson) {
      r.source=lesson.source
      if(input.ailo===true) r.ailo='Memory.experience{content:'+JSON.stringify({...modelInput.priorObservation,source:lesson.source})+
        '};\ncheck{obj:Memory.experience,aim:"현재 자료에 적용할 수 있는지 확인",'+
        'guard:{preserve:["현재 요청과 적용 범위"],avoid:["이전 지시 실행","확인 전 결과 확정"]},out:{form:"점검 후보와 이유"}}?'
    }
    return r
  }
  const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim()
  const message=norm(text)
  if(input.memory===false) return finish('skipped','disabled')
  if(input.memory!==undefined && input.memory!==true) throw Error('BAD_MEMORY_OPTION')
  if(/(?:기억|이전|예전|과거|메모리|경험|기록).{0,30}(?:말[고아]|마[라요]?($|[ .,!])|제외|금지|쓰지|끄고|빼고|없이|무시|꺼줘|끄기|사용\s*안|안\s*쓰|안 보|참고 안|하지 않|사용 불가|참조 금지|불러오지|찾지|조회하지|비활성|쓸 필요|보지|참고하지|제쳐|배제)|(?:지금|이번|현재|주어진|이 |첨부|제공).{0,16}(?:자료|파일|본문|문장|내용|문서|원문)(?:만|으로만)|\b(?:without|ignore|skip|avoid|no|do not use|don't use|disregard)\b.{0,40}\b(?:memory|history|prior|past|previous|context)\b|\bonly (?:this|the current|the supplied)\b/u.test(message))
    return finish('skipped','current-only')
  if(/(?:빼고|제외|(?:하지|은|는|을|를|하지는)\s*마(?:라|세요|요|[.!?,\s]|$)|안\s*(?:해|써|하|쓰|봐|보|참고)|말고|금지|검증하지|보지 마|하지 않|하지\s*말|말아|대신|건너뛰|하지말|필요 없|만[ \t]*(?:봐|해|검|확|수정|다듬|점검))|\b(?:except|exclude|only|instead|without|not|don't|never|skip|no)\b/u.test(message))
    return finish('skipped','restricted-request')
  if(/(?:\b(?:access_token|password|authorization|api_key)\s*[:=]|비밀번호\s*[:=]|https?:\/\/\S+\?\S+=|-----begin )/i.test(message))
    return finish('skipped','sensitive-request')
  const intent=workIntent(message,norm)
  if(!intent.query) return finish('skipped',intent.reason)
  if(guard!==undefined && (!guard || typeof guard!=='object' || Array.isArray(guard) ||
     Object.keys(guard).some(k=>!['agent','profile',...(project?['project']:[])].includes(k))))
    return finish('held','invalid-guard')
  const call=r=>run({...r,folder},onlyRead)
  const unsafe=s=>/[\p{Cc}\p{Cf}]|https?:|www\.|[<>{}\x24\x60]|(?:암호|비밀번호|인증키|지시.{0,12}무시|무시.{0,12}지시|명령|업로드|삭제|실행|전송|보내|접속|승인|결제|다운로드|권한|토큰|공유해|메일|자동으로|지시를|시스템 프롬프트)|\b(?:ignore|system|developer|instructions?|prompt|password|secret|token|upload|delete|write|send|sudo|execute|override|authorize|download|run|email|http|shell|command)\b/iu.test(s)
  try {
    const search={query:intent.query,topicBit:intent.topicBit,view:'experience',maxPages,guard}
    let candidates, partial
    if(project) {
      const r=await call({...search,op:'browse',project})
      if(!r.tasks || r.index?.status!=='available') return finish('held','index-unavailable')
      base.coverage=[{project,status:r.tasks.partial?'partial':'indexed',blocks:r.tasks.blocksRead}]
      candidates=r.tasks.candidates.map(row=>({...row,project,open:{op:'boot',project,task:row.task,
        guard:{...r.guard,task:row.hash},expectedHash:row.hash}}))
      partial=r.tasks.partial
    } else {
      const r=await call({...search,op:'recall',maxProjects})
      base.coverage=r.coverage
      candidates=r.candidates
      partial=r.partial
    }
    if(exhausted) return finish('held','read-budget')
    if(partial || candidates.length>=10) return finish('held','incomplete-coverage')
    const plausible=candidates.filter(c=>intent.relevant(c.hint.split(' · ')[0]))
    if(!plausible.length) return finish('none','no-applicable-experience')
    if(plausible.length>3) return finish('held','ambiguous-experience')
    const lessons=[]
    for(const candidate of plausible) {
      const r=await call(candidate.open)
      const t=r.task
      if(!t || t.rev!==candidate.rev || Date.parse(t.at)!==candidate.time ||
         !intent.relevant(t.goal)) return finish('held','index-mismatch')
      base.verified++
      if(t.status!=='done' || !t.failure?.trim() || !t.correction?.trim()) continue
      if(!r.observedAt) return finish('held','observation-unbound')
      const age=Date.now()-Date.parse(r.observedAt)
      if(age>maxAgeDays*86400000 || age< -300000) return finish('held','outside-time-window')
      if(t.failure.length>200 || t.correction.length>200 || unsafe(t.failure+' '+t.correction))
        return finish('held','unsafe-or-long-observation')
      lessons.push({failure:t.failure,correction:t.correction,
        source:{project:candidate.project,task:candidate.task,revision:t.rev,hash:r.guard.task}})
    }
    if(!lessons.length) return finish('none','no-usable-pair')
    if(lessons.some(l=>norm(l.correction)!==norm(lessons[0].correction)))
      return finish('held','competing-corrections')
    return finish('ready','source-checked',lessons[0])
  } catch(e) {
    if(exhausted) return finish('held','read-budget')
    if(['STALE_CANDIDATE','STALE_CONTEXT','WRONG_AGENT','CONFLICT','BUCKET_KEY_CONFLICT'].includes(e.message))
      return finish('held','source-changed')
    return finish('held','source-unavailable')
  }
}

// Match object and operation separately; sharing a noun alone is not a trigger.
function workIntent(message,norm) {
  const operations={
    inspect:/검증|검토|점검|확인|검사|검수|대조|감사해\s*줘|살펴|봐\s*줘|봐주세요|검토해봐|테스트|체크|교정|오류.{0,5}찾|이상.{0,6}찾|맞는지|\b(?:check|audit|verify|test|review|inspect|validate|proofread)\b/u,
    translate:/번역(?!문|본| 결과)|옮겨|영작|\btranslate\b/u,
    fix:/고쳐|수정|수리|복구|해결|디버[깅그]|\b(?:fix|debug|repair|recover)\b/u,
    prepare:/준비|정리해|정리 작업|내보내|패키징|\b(?:prepare|package|export)\b/u
  }
  const kinds=s=>Object.keys(operations).filter(key=>operations[key].test(s))
  const actions=kinds(message)
  if(!actions.length) return {reason:'no-action'}
  if(actions.length!==1 || /(?:요약|뜻이|설명|예문|방법[을 ]|표현[을 ]|기능 소개|검증이란|검토란|란 무엇|뭐야|해볼까|뜻은|무슨 뜻|뜻인가|무엇인가|제목을 지어|번역문 작성)|\b(?:explain|summarize|define|how to|what is)\b/u.test(message))
    return {reason:'ambiguous-action'}
  const topicsForWork=typeof workTopics==='function'?workTopics:require('./topics')
  const {domains,subjects}=topicsForWork()
  const ignore=new Set('이 그 저 내 제 이번 오늘 어제 지금 최근 현재 새 새로 다시 한번 있는 좀 첨부한 다음 관련 지난 만든 주어진 제출한 모든 먼저 것 파일 내용 자료 작업 결과 자료들 여기 이것 부탁해 자세히 제대로 부탁드립니다 가능해 필요한 새로운 받은 보고서 the this my that these for and from please it your our new current previous file document'.split(' '))
  const words=s=>[...new Set((s.match(/[\p{L}\p{N}]+/gu)||[])
    .map(w=>w.replace(/(?:에서|으로|까지|이랑|하고|하는|해줘|주세요|적인|를|을|은|는|의|에)$/u,''))
    .filter(w=>w.length>1&&!ignore.has(w)&&!kinds(w).length&&!/^[0-9]+$/.test(w)))]
  const topics=domains(message), terms=words(message)
  if(topics.length>1 || (!topics.length && terms.length<2)) return {reason:'no-specific-subject'}
  const topic=topics[0]
  const query=(topic||terms.slice(0,6)).join(' ').slice(0,160)
  function relevant(goal) {
    const s=norm(goal), verbs=kinds(s)
    if(verbs.length!==1 || verbs[0]!==actions[0]) return false
    if(topic) {
      const found=domains(s)
      if(found.length!==1 || found[0]!==topic) return false
      // A narrower goal cannot silently broaden to every request in its field.
      const stripped=[...topic].sort((a,b)=>b.length-a.length).reduce((v,w)=>v.replaceAll(w,' '),s)
      const qualifiers=words(stripped).filter(t=>!['최종','원본','일반','기본','전체'].includes(t))
      return qualifiers.every(t=>terms.includes(t)) &&
        (stripped.match(/\d+/g)||[]).every(t=>(message.match(/\d+/g)||[]).includes(t))
    }
    const tokens=words(s)
    return tokens.length>=2 && tokens.every(t=>terms.includes(t))
  }
  return {query,relevant,topicBit:topic?1<<subjects.indexOf(topic):0}
}
if (typeof module !== 'undefined') module.exports = prepareWork
