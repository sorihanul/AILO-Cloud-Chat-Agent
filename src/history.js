// Optional task comparison, separate from routine resume. No mutations or LLM calls.
function compareHistory(read,input){return historyPoints(read,input,false)}
function decisionChanges(read,input){return historyPoints(read,input,true)}
// Only the integrated path may use the head captured from a verified JSON
// handoff. Its caller must finish with a second read of the entire ticket.
function pinnedChanges(read,input,head){return historyPoints(read,input,true,head)}
async function historyPoints(read,input,scan,head){
  'use strict'
  const check=(ok,code='BAD_HISTORY_QUERY')=>{if(!ok)throw Error(code)}
  const slug=v=>typeof v==='string' && /^[A-Za-z0-9가-힣_-]{1,40}$/.test(v)
  check(typeof read==='function' && input && typeof input==='object' && !Array.isArray(input) &&
    Object.keys(input).every(k=>(scan?['project','task','since','fields']:['project','task','revisions','full']).includes(k)))
  const {project,task}=input
  const full=!scan && input.full!==undefined?input.full:false
  const revisions=scan?[]:input.revisions
  check(slug(project)&&slug(task)&&typeof full==='boolean'&&Array.isArray(revisions)&&
    (scan||revisions.length>=1)&&revisions.length<=8)
  const wanted=[...revisions]
  check(wanted.every(v=>Number.isSafeInteger(v)&&v>=1)&&new Set(wanted).size===wanted.length)
  wanted.sort((a,b)=>a-b)
  const names=['status','goal','decision','finding','evidence','recordedNext']
  const requested=scan&&input.fields!==undefined?input.fields:names
  check(Array.isArray(requested)&&requested.length>0&&requested.length<=names.length)
  const fields=[...requested]
  check(new Set(fields).size===fields.length&&fields.every(k=>names.includes(k)))
  const since=scan?input.since:undefined
  const anchor=since===undefined?null:{revision:since?.revision,hash:since?.hash}
  if(anchor)check(Number.isSafeInteger(anchor.revision)&&anchor.revision>0&&
    typeof anchor.hash==='string'&&/^[a-f0-9]{64}$/.test(anchor.hash),'BAD_HISTORY_ANCHOR')
  const target={project,task},key='p.'+project+'.t.'+task
  const start=head||await read({op:'boot',...target})
  const guard={...start.guard}
  const stable=v=>check(v.key===key && v.authority===false &&
    ['agent','profile','project','task'].every(k=>typeof guard[k]==='string'&&guard[k]&&v.guard?.[k]===guard[k]),
    head?'HANDOFF_CHANGED':'STALE_CONTEXT')
  stable(start)
  const rev=start.task.rev
  check(Number.isSafeInteger(rev)&&rev>0&&(scan||wanted.at(-1)<rev),'BAD_REVISION')
  if(scan){
    const first=anchor?.revision??Math.max(1,rev-100)
    check(first<=rev,'HISTORY_ANCHOR_CHANGED')
    check(rev-first<=100,'HISTORY_WINDOW_EXCEEDED')
    for(let n=first;n<rev;n++)wanted.push(n)
  }
  const digest=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)
  const point=(body,revision,at,hash,verification)=>{
    check(digest(hash)&&body&&typeof at==='string','BAD_HISTORY_RESULT')
    const {status,finding}=body
    const state=['open','active'].includes(status)?'open':status==='blocked'?'blocked':'closed'
    return {revision,at,hash,verification,status,state,goal:body.goal,decision:body.decision??null,
      finding:finding?{state:finding.state,subject:finding.subject,...(finding.scope?{scope:finding.scope}:{}),
        ...(finding.validFrom?{validFrom:finding.validFrom,validUntil:finding.validUntil}:{}),
        ...(finding.source?{source:finding.source}:{})}:
        {state:'unrecorded'},evidence:[...(body.evidence||[])],
      recordedNext:state==='open'?body.next:null}
  }
  const previous=[]
  if(full){
    // Only the explicit full mode requests a whole-folder archive.
    const b=await read({op:'backup'})
    check(Array.isArray(b.archive?.entries)&&digest(b.digest),'BAD_HISTORY_RESULT')
    const chain=b.archive.entries.filter(x=>x.key===key)
    check(chain.length===rev&&chain.at(-1).hash===guard.task&&
      chain.every((r,i)=>r.rev===i+1),'STALE_CONTEXT')
    for(const n of wanted){
      const v=chain[n-1]
      previous.push(point(v.body,n,v.at,v.hash,'full-history'))
    }
  }else if(wanted.length){
    const batch=await read({op:'inspect',...target,revisions:[...wanted]})
    stable(batch)
    check(Array.isArray(batch.entries)&&batch.entries.length===wanted.length,'BAD_HISTORY_RESULT')
    for(const [i,revision] of wanted.entries()){
      const v=batch.entries[i]
      check(v?.revision===revision && v.verification===(rev-revision>100?'snapshot-only':'linked'),'BAD_HISTORY_RESULT')
      previous.push(point(v.historical,revision,v.at,v.historicalHash,v.verification))
    }
  }
  const end=head||await read({op:'boot',...target,guard:{...guard}})
  stable(end)
  check(end.task?.rev===rev,'STALE_CONTEXT')
  const current=point(end.task,rev,end.task.at,guard.task,'current')
  if(anchor)check((previous[0]||current).hash===anchor.hash,'HISTORY_ANCHOR_CHANGED')
  const comparisons=previous.map((old,i)=>{
    const newer=previous[i+1]||current
    return {from:old.revision,to:newer.revision,omittedRevisions:newer.revision-old.revision-1,
      differingFields:fields
        .filter(k=>JSON.stringify(old[k])!==JSON.stringify(newer[k]))}
  })
  if(!scan)return {authority:false,project,task,previous,current,comparisons}
  const changes=[]
  for(const [i,pair] of comparisons.entries()){
    if(!pair.differingFields.length)continue
    const old=previous[i],now=previous[i+1]||current
    const delta=Object.fromEntries(pair.differingFields.map(k=>[k,{before:old[k],after:now[k]}]))
    changes.push({from:old.revision,to:now.revision,at:now.at,delta})
  }
  const from=(previous[0]||current).revision
  return {authority:false,project,task,from,through:rev,earlierUnexamined:from-1,fields,
    cursor:{revision:rev,hash:current.hash},changes,current}
}
// Reuse the already verified task, identity and archive directory for this call only.
async function collectHistory(revisions,head,{K,dir,check,read,digest,title,eachFile}){
  check(Array.isArray(revisions)&&revisions.length>0&&revisions.length<=100,'BAD_HISTORY_QUERY')
  const nums=[...revisions]
  check(nums.every((v,i)=>Number.isSafeInteger(v)&&v>=1&&v<head.rev&&(!i||v>nums[i-1])),'BAD_REVISION')
  if(nums.length>8)check(head.rev-nums[0]<=100&&nums.at(-1)===head.rev-1&&
    nums.length===head.rev-nums[0],'BAD_REVISION')
  const refs=new Map(),rows=new Map()
  const keep=(v,ref,verification)=>rows.set(v.rev,{revision:v.rev,historical:v.body,
    at:v.at,historicalHash:ref.hash,verification})
  const distant=nums.filter(n=>head.rev-n>100)
  if(distant.length){
    const start='CCA1.live.'+K+'.'
    await eachFile(dir,f=>{
      if(!f.title?.startsWith(start))return
      const n=Number(f.title.slice(start.length).split('.')[0])
      if(!distant.includes(n))return
      const hash=f.title.slice((start+n+'.').length,-5)
      check(digest(hash)&&f.title===title(K,n,hash),'WRONG_RECORD')
      check(!refs.has(n),'ARCHIVE_CONFLICT')
      refs.set(n,{id:f.id,rev:n,hash})
    })
    for(const n of distant){
      const ref=refs.get(n)
      check(ref,'ARCHIVE_MISSING')
      keep(await read(K,ref,true),ref,'snapshot-only')
    }
  }
  const oldest=nums[distant.length]??head.rev
  for(let v=head;v.rev>oldest;){
    const ref=v.previous
    v=await read(K,ref,true)
    if(nums.includes(v.rev))keep(v,ref,'linked')
  }
  return nums.map(n=>rows.get(n))
}
if(typeof module!=='undefined')module.exports=Object.assign(compareHistory,{collect:collectHistory,decisionChanges,pinnedChanges})
