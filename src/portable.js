// Portable, verified logical history. Keep Drive identifiers out of the backup.
// The digest must be retained separately by the caller. It is not a signature.
async function transferArchive(request,api){
  'use strict'
  const {io,folder,catalog,check,validate,fields,digest,read,privateItem,archive,
    one,same,index,eachFile,FOLDER,write,reread}=api
  const format='cca-archive/1'
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const kind=k=>k==='profile'?'profile':k.includes('.t.')?'task':k.includes('.c.')?'conversation':'project'
  const order=['profile','project','task','conversation']
  function compare(a,b){
    return order.indexOf(kind(a))-order.indexOf(kind(b)) || (a<b?-1:a>b?1:0)
  }
  function linked(body,key,refs){
    if(kind(key)!=='conversation')return body
    const base=key.split('.c.')[0],fields={...body}
    for(const [name,k] of [['profileHash','profile'],['projectHash',base],['taskHash',base+'.t.'+body.target]]){
      const target=refs.get(body[name])
      check(target?.key===k,'BACKUP_LINK_MISSING')
      fields[name]=target.hash
    }
    return fields
  }
  const state=await io.sha256(format+'|'+folder)
  // Digest an ordered stream of bounded records. The shell adapter never
  // receives the entire archive as one argument.
  async function inspect(a){
    check(fields(a,['format','source','entries']) && a.format===format && digest(a.source) &&
      Array.isArray(a.entries) && a.entries.length && a.entries[0]?.key==='profile','BAD_BACKUP')
    let sum=await io.sha256(format+'|'+a.source),last='',rev=0
    const refs=new Map(),keys=new Set()
    for(const rec of a.entries){
      check(fields(rec,['key','rev','hash','body','at','observedAt']),'BAD_BACKUP')
      const {key,hash,at,observedAt}=rec
      check(typeof key==='string' && /^(profile|p\.[A-Za-z0-9가-힣_-]{1,40}(?:\.[tc]\.[A-Za-z0-9가-힣_-]{1,40})?)$/.test(key) &&
        digest(hash) && !refs.has(hash) && typeof at==='string' && at.length<=64 && Number.isFinite(Date.parse(at)) &&
        (observedAt==null || (typeof observedAt==='string' && observedAt.length<=64 &&
          Number.isFinite(Date.parse(observedAt)))),'BAD_BACKUP')
      if(key!==last){
        check(!last || compare(last,key)<0,'BACKUP_ORDER')
        check(key==='profile'||kind(key)==='project'||keys.has(key.split('.').slice(0,2).join('.')),'BACKUP_PARENT')
        keys.add(key)
        last=key
        rev=0
      }
      check(rec.rev===++rev,'BACKUP_REVISION')
      validate(key,rec.body)
      linked(rec.body,key,refs)
      refs.set(hash,{key,hash})
      sum=await io.sha256(sum+'|'+JSON.stringify(rec))
    }
    return sum
  }
  async function snapshot(){
    check(catalog.has('profile') && !catalog.conflicts.size,'BACKUP_CONFLICT')
    const entries=[],keys=[...catalog.keys()].sort(compare)
    // History excludes search indexes. Use only the names already listed to
    // flag obvious gaps, including on a replay with no new writes. A clean
    // listing is not proof that index contents can be opened.
    const indexWarnings=[],pending=new Set(),published=new Set()
    for(const key of keys){
      const row=catalog.get(key),history=[]
      let ref=one(catalog,key)
      const m=await io.meta(row.dir)
      privateItem(m,row.dir,row.parent,FOLDER)
      check(m.title===archive(key),'WRONG_HISTORY')
      const files=new Set()
      const project=kind(key)==='project'
      let bases=0
      await eachFile(row.dir,f=>{
        if(project && f.title?.startsWith('CCA3.')){
          const fields=f.title.split('.')
          if(fields[1]==='base'&&fields.length===4&&digest(fields[2]))bases++
          if(fields[1]==='intent')pending.add(key+'.t.'+fields[2])
          if(fields[1]==='change'&&fields.length===10&&digest(fields[8]))
            published.add(key+'.t.'+fields[2]+'.'+fields[3]+'.'+fields[7])
          return
        }
        check(!files.has(f.id),'DUPLICATE_HISTORY')
        files.add(f.id)
      })
      if(catalog.split && (project && bases!==1 ||
          pending.has(key) && !published.has(key+'.'+ref.rev+'.'+ref.hash)))
        indexWarnings.push({key,rev:ref.rev,status:project?'check-base':'check-card'})
      while(ref){
        if(history.length)check(files.delete(ref.id),'ARCHIVE_MISSING')
        const r=await read(key,ref,history.length>0)
        history.push({key,rev:r.rev,hash:ref.hash,at:r.at,
          ...(r.observedAt===undefined?{}:{observedAt:r.observedAt}),body:r.body})
        ref=r.previous
      }
      check(!files.size,'UNLINKED_HISTORY')
      for(let i=history.length-1;i>=0;i--)entries.push(history[i])
    }
    const data={format,source:state,entries}
    const sum=await inspect(data)
    const end=await index(true)
    check(end.split===catalog.split && !end.conflicts.size && end.size===keys.length && keys.every(k=>
      end.get(k)?.dir===catalog.get(k).dir && end.get(k).parent===catalog.get(k).parent &&
      same(one(end,k),one(catalog,k))),'BACKUP_CHANGED')
    return {authority:false,archive:data,digest:sum,records:keys.length,revisions:entries.length,indexWarnings}
  }
  if(request.op==='backup')return snapshot()
  const layout=request.targetLayout??(catalog.tree?'tree':'partitioned')
  check(['partitioned','tree'].includes(layout)&&(!catalog.size||!!catalog.tree===(layout==='tree')),'BAD_LAYOUT')
  const a=request.archive
  check(request.confirmFolder===folder && digest(request.expectedDigest) &&
    request.expectedDigest===await inspect(a),'BACKUP_CONFIRMATION_REQUIRED')
  check(a.source!==state,'SAME_DESTINATION')
  check(request.resume===undefined||typeof request.resume==='boolean','BAD_RESUME')
  check(!catalog.size || request.resume,'DEDICATED_EMPTY_FOLDER_REQUIRED')
  const before=catalog.size?await snapshot():null
  const existing=before?.archive.entries??[]
  check(existing.length<=a.entries.length,'DESTINATION_DIVERGED')
  const routes=new Map(),heads=new Map(),warnings=[]
  function convert(rec){
    const {key,rev,at,observedAt,body}=rec
    return {key,rev,at,observedAt,body:linked(body,key,routes)}
  }
  function accept(rec,actual){
    check(actual && equal(convert(rec),{key:actual.key,rev:actual.rev,at:actual.at,
      observedAt:actual.observedAt,body:actual.body}),'DESTINATION_DIVERGED')
    routes.set(rec.hash,{key:rec.key,hash:actual.hash})
    heads.set(rec.key,actual.hash)
  }
  // Only a complete, identical prefix can be reused in a partial destination.
  for(let i=0;i<existing.length;i++)accept(a.entries[i],existing[i])
  let agent=catalog.get('profile')?.dir
  for(let i=existing.length;i<a.entries.length;i++){
    const rec=a.entries[i],{key,rev,body}=convert(rec)
    const [,project,letter,leaf]=key.split('.')
    const guard={agent,profile:heads.get('profile'),project:heads.get('p.'+project)}
    if(rev>1)guard[kind(key)]=heads.get(key)
    const params=key==='profile'&&rev===1?{op:'init',layout}:
      {op:rev===1?'create':'save',project,guard,
       ...(letter==='t'?{task:leaf}:letter==='c'?{thread:leaf}:{})}
    // Each task revision keeps its own durable intent. Publish just the
    // terminal card: an interrupted prefix must remain visibly incomplete.
    const deferCard=letter==='t'&&a.entries[i+1]?.key===key
    const result=await write({...params,data:body},rec,deferCard)
    check(result.confirmed && result.revision===rev && result.key===key,'IMPORT_UNCONFIRMED')
    if(result.index && !['built','updated'].includes(result.index.status))warnings.push({key,rev,status:result.index.status})
    agent=result.guard.agent
    const hash=result.guard[kind(key)]
    routes.set(rec.hash,{key,hash})
    heads.set(key,hash)
  }
  // A complete replay has just checked each byte, every historical link
  // and the closing catalog. This witness expires with this invocation.
  // Any writes still require a fresh, independent read of the destination.
  const final=existing.length===a.entries.length?before:await reread()
  check(final.revisions===a.entries.length,'DESTINATION_DIVERGED')
  routes.clear()
  for(let i=0;i<final.revisions;i++)accept(a.entries[i],final.archive.entries[i])
  const warned=new Set(warnings.map(w=>w.key))
  for(const gap of final.indexWarnings)if(!warned.has(gap.key))warnings.push(gap)
  return {confirmed:true,authority:false,records:final.records,revisions:final.revisions,
    reused:existing.length,written:final.revisions-existing.length,sourceDigest:request.expectedDigest,
    destinationDigest:final.digest,indexWarnings:warnings}
}
if(typeof module !== 'undefined') module.exports=transferArchive
