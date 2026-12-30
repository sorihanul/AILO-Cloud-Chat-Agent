// Rebuildable per-project index. Only a verified task boot is authoritative.
// Immutable generations hold sorted page trees. A successful write appends
// a small change, never rewrites a shared page or a sibling's change.
function createMemoryIndex(options) {
  'use strict'
  const {io,folder,agent,project,dir,check,privateItem,eachFile,id,digest,slug}=options
  const FILE='application/json', DIR='application/vnd.google-apps.folder'
  const scope={folder,agent,project,dir}
  const topicsForIndex=typeof workTopics==='undefined'?require('./topics'):workTopics
  const mask=topicsForIndex?.().mask
  const modes=['recent','active','pending','experience','archived']
  const sort=(x,y)=>y.time-x.time || (x.task<y.task?-1:x.task>y.task?1:0)
  function filter(row,mode) {
    switch (mode) {
      case 'recent': return true
      case 'pending': return row.flags.includes('p')
      case 'experience': return row.flags.includes('e')
      case 'active': return ['open','active','blocked'].includes(row.status)
      case 'archived': return ['done','cancelled'].includes(row.status)
      default: throw Error('BAD_VIEW')
    }
  }
  function card(task,record,hash) {
    const b=record.body
    const flags=(b.pending || b.status==='blocked'?'p':'')+(b.failure || b.correction?'e':'') || '-'
    // Bound all snippets. The full evidence and instructions stay in the source.
    const clip=(s,n)=>[...(s||'').replace(/\s+/gu,' ')].slice(0,n).join('')
    return {task,rev:record.rev,hash,time:Date.parse(record.at),status:b.status,flags,
      hint:[clip(b.goal,52),clip(b.next,44),clip(b.pending,28),clip(b.failure,24),
        clip(b.correction,32)].filter(Boolean).join(' · ')}
  }
  function valid(row) {
    return row && slug(row.task) && Number.isSafeInteger(row.rev) && row.rev>0 && digest(row.hash) &&
      Number.isSafeInteger(row.time) && /^(active|open|done|cancelled|blocked)$/.test(row.status) &&
      /^(-|p|e|pe)$/.test(row.flags) && typeof row.hint==='string' && row.hint.length<=500
  }
  async function verifyDirectory(parent,name,ancestor) {
    const meta=await io.meta(parent)
    privateItem(meta,parent,ancestor,DIR)
    check(meta.title===name,'INDEX_DIRECTORY_CHANGED')
  }
  function changeTitle(r,sum) {
    return ['CCA3','change',r.task,r.rev,r.time,r.status,r.flags,r.hash,sum,'json'].join('.')
  }
  async function scan() {
    await verifyDirectory(dir,'CCA1.history.p.'+project,options.parent||folder)
    const heads=[],changes=[],intents=[],unknown=[],seen=new Set()
    await eachFile(dir,f=>{
      if (!f.title?.startsWith('CCA3.')) return
      check(!seen.has(f.id),'INDEX_DUPLICATE_FILE')
      seen.add(f.id)
      if(f.title==='CCA3.pages') {
        privateItem(f,f.id,dir,DIR,true)
        return
      }
      privateItem(f,f.id,dir,FILE,true)
      const p=f.title.split('.')
      if(p[1]==='intent' && p.length===7 && slug(p[2]) && /^[1-9]\d{0,8}$/.test(p[3]) &&
          digest(p[4]) && digest(p[5]) && p[6]==='json')
        intents.push({id:f.id,title:f.title,task:p[2],rev:+p[3],hash:p[4]})
      else if(p[1]==='base' && p.length===4 && digest(p[2]) && p[3]==='json')
        heads.push({id:f.id,sum:p[2],title:f.title})
      else if(p[1]==='change' && p.length===10 && digest(p[8]) && p[9]==='json') {
        const row={task:p[2],rev:Number(p[3]),time:Number(p[4]),status:p[5],flags:p[6],hash:p[7],hint:''}
        if(valid(row) && changeTitle(row,p[8])===f.title)
          changes.push({id:f.id,sum:p[8],title:f.title,row})
        else unknown.push(f)
      } else unknown.push(f)
    })
    const notes=new Map()
    for(const {row} of changes)
      if((notes.get(row.task)?.rev??0)<row.rev) notes.set(row.task,row)
    const gaps=intents.filter(x=>{
      const row=notes.get(x.task)
      return !row || row.rev<x.rev || (row.rev===x.rev && row.hash!==x.hash)
    })
    return {heads,changes,unknown,intents,gaps}
  }
  async function load(ref,parent,title,written) {
    check(ref && id(ref.id) && digest(ref.sum),'INDEX_BAD_REF')
    const m=await io.meta(ref.id)
    privateItem(m,ref.id,parent,FILE)
    check(m.title===title && Number(m.size||0)<=32768,'INDEX_FILE_CHANGED')
    // Permissions and parent are checked above on every hit. Missing checksums
    // always take the full path. Parse fresh bytes so callers cannot edit a page.
    const cache=!written && m.sha256_checksum===ref.sum && io.indexPages
    const saved=cache && cache.get(ref.sum)
    const raw=saved || await io.read(ref.id)
    check(typeof raw==='string' && raw.length<=24576 && (!m.sha256_checksum || m.sha256_checksum===ref.sum) &&
      (saved || raw===written || await io.sha256(raw)===ref.sum),'INDEX_CORRUPT')
    const v=JSON.parse(raw)
    check(v?.schema===1 && Object.entries(scope).every(([k,value])=>v[k]===value),'INDEX_WRONG_SCOPE')
    if(cache){
      cache.delete(ref.sum)
      cache.set(ref.sum,raw)
      if(cache.size>32) cache.delete(cache.keys().next().value)
    }
    return v.body
  }
  async function put(parent,body,title) {
    const raw=JSON.stringify({schema:1,...scope,body})
    const sum=await io.sha256(raw)
    check(digest(sum),'INDEX_BAD_DIGEST')
    const name=title(sum)
    const ref={id:await io.upload(parent,name,raw),sum}
    check(id(ref.id),'INDEX_WRITE_UNCONFIRMED')
    await load(ref,parent,name,raw)
    return ref
  }
  // A grouped write can stop after the intent but before the source.
  // Preserve the timestamp so a retry can reproduce the exact source bytes.
  function intent(task,rev,hash,at) {
    return put(dir,{task,rev,hash,at},sum=>['CCA3','intent',task,rev,hash,sum,'json'].join('.'))
  }
  async function pending(task,rev){
    const list=await scan()
    const found=list.gaps.filter(x=>x.task===task && x.rev===rev)
    if(!found.length) return
    check(found.length===1,'INTENT_CONFLICT')
    const ref=found[0]
    const v=await load({...ref,sum:ref.title.split('.')[5]},dir,ref.title)
    check(v?.task===task && v.rev===rev && v.hash===ref.hash,'INDEX_CORRUPT')
    if(v.at===undefined) return
    check(typeof v.at==='string' && Number.isFinite(Date.parse(v.at)),'INDEX_CORRUPT')
    return v
  }
  async function note(row,repair=false) {
    const listing=await scan()
    if (!listing.heads.length) return {status:'not-built'}
    check(listing.heads.length===1 && !listing.unknown.length,'INDEX_REBUILD_REQUIRED')
    // Never issue a second note when a refreshed task already has a verified one.
    const current=repair&&listing.changes.find(c=>c.row.hash===row.hash&&c.row.task===row.task)
    if(current){
      const value=await load(current,dir,current.title)
      check(valid(value)&&value.hash===row.hash&&value.task===row.task,'INDEX_CORRUPT')
    } else await put(dir,row,sum=>changeTitle(row,sum))
    return {status:'updated',compactSuggested:listing.changes.length>=11}
  }
  // Keep the serialized payload under the portable adapter's argument limit.
  function groups(items) {
    const out=[]
    let current=[],bytes=0
    for(const item of items) {
      const n=encodeURIComponent(JSON.stringify(item)).replace(/%[0-9a-f]{2}/gi,'x').length+1
      if(bytes+n>16500 && current.length) {out.push(current);current=[];bytes=0}
      current.push(item)
      bytes+=n
    }
    if (current.length) out.push(current)
    return out
  }
  function counts(rows) {
    return modes.map(mode=>rows.reduce((n,r)=>n+Number(filter(r,mode)),0))
  }
  const sumCounts=refs=>modes.map((_,i)=>refs.reduce((n,r)=>n+r.counts[i],0))
  async function publish(rows,prior,ensureUnchanged) {
    check(prior.unknown.length===0,'INDEX_UNKNOWN_FILE')
    // A concurrent writer may have published an intent but not its source yet.
    // Preserve any intent not covered by the verified snapshot.
    const covered=new Map(rows.map(row=>[row.task,row]))
    const retired=prior.intents.filter(x=>{
      const row=covered.get(x.task)
      return row && (row.rev>x.rev || (row.rev===x.rev && row.hash===x.hash))
    })
    const store=await io.mkdir(dir,'CCA3.pages')
    check(id(store),'INDEX_DIRECTORY_CHANGED')
    await verifyDirectory(store,'CCA3.pages',dir)
    const allocations=[]
    async function block(body,tally) {
      const ref=await put(store,body,sum=>'CCA3.block.'+sum+'.json')
      allocations.push(ref.id)
      // Optional summary. Older readers ignore this field. Older generations
      // have no summary and always use the bounded, unpruned traversal.
      if(!mask) return {...ref,counts:tally}
      const topicsV1=body.children
        ?body.children.reduce((bits,r)=>bits | r.topicsV1,0)
        :body.rows.reduce((bits,r)=>r.status==='done' && filter(r,'experience')
          ?bits | mask(r.hint.split(' · ')[0]):bits,0)
      return {...ref,counts:tally,topicsV1}
    }
    let children=[]
    rows.sort(sort)
    for(const page of groups(rows)) children.push(await block({rows:page},counts(page)))
    let depth=0
    while(children.length>40) {
      const parents=[]
      for(const bank of groups(children)) parents.push(await block({children:bank},sumCounts(bank)))
      children=parents
      depth++
    }
    const main={store,depth,children,counts:sumCounts(children),built:Date.now()}
    await ensureUnchanged()
    const base=await put(dir,main,sum=>'CCA3.base.'+sum+'.json')
    // Retire only files observed before the rebuild. Never touch old task
    // revisions, another builder's generation, or a concurrent new change.
    for(const old of [...prior.heads,...retired,...prior.changes]) {
      const meta=await io.meta(old.id)
      privateItem(meta,old.id,dir,FILE)
      check(meta.title===old.title && old.title.startsWith('CCA3.'),'INDEX_FILE_CHANGED')
      await io.move(old.id,dir,store)
      privateItem(await io.meta(old.id),old.id,store,FILE)
    }
    const after=await scan()
    check(after.heads.length===1 && after.heads[0].id===base.id && !after.unknown.length,'INDEX_PUBLICATION_CONFLICT')
    return {status:'built',count:rows.length,blocks:allocations.length,concurrentChanges:after.changes.length,unindexed:after.gaps.length}
  }

  async function compact(prior,ensureUnchanged) {
    check(!prior.gaps.length,'INDEX_REBUILD_REQUIRED')
    // Merge verified index blocks and deltas only. This never replaces a
    // source audit. Use reindex if an old writer or a failed write lost a note.
    check(prior.heads.length===1 && !prior.unknown.length,'INDEX_REBUILD_REQUIRED')
    const head=prior.heads[0],base=await load(head,dir,head.title), rows=new Map()
    check(base && id(base.store) && Number.isInteger(base.depth) && base.depth>=0 &&
      base.depth<=6 && Array.isArray(base.children),'INDEX_CORRUPT')
    await verifyDirectory(base.store,'CCA3.pages',dir)
    async function visit(children,level) {
      for(const ref of children) {
        const node=await load(ref,base.store,'CCA3.block.'+ref.sum+'.json')
        if(level>0) {
          check(Array.isArray(node.children),'INDEX_CORRUPT')
          await visit(node.children,level-1)
        } else {
          check(Array.isArray(node.rows),'INDEX_CORRUPT')
          for(const row of node.rows){
            check(valid(row) && !rows.has(row.task),'INDEX_CORRUPT')
            rows.set(row.task,row)
          }
        }
      }
    }
    await visit(base.children,base.depth)
    check(JSON.stringify(counts([...rows.values()]))===JSON.stringify(base.counts),'INDEX_CORRUPT')
    for(const ref of prior.changes) {
      const row=await load(ref,dir,ref.title)
      check(valid(row) && changeTitle(row,ref.sum)===ref.title,'INDEX_CORRUPT')
      const other=rows.get(row.task)
      if(other && row.rev===other.rev) check(row.hash===other.hash,'INDEX_FORK')
      if(!other || row.rev>other.rev) rows.set(row.task,row)
    }
    return publish([...rows.values()],prior,async()=>{
      await ensureUnchanged()
      const latest=await scan()
      check(latest.heads.length===1 && latest.heads[0].id===head.id,'INDEX_PUBLICATION_CONFLICT')
    })
  }
  async function browse(request) {
    const mode=request.view??'recent', offset=request.offset??0
    const q=request.query??''
    check(modes.includes(mode),'BAD_VIEW')
    check(Number.isSafeInteger(offset)&&offset>=0,'BAD_OFFSET')
    check(typeof q==='string' && q.length<=160,'BAD_QUERY')
    const {heads,changes,unknown,gaps}=await scan()
    if(!heads.length && !changes.length && !unknown.length) return null
    check(heads.length===1 && !unknown.length,'INDEX_REBUILD_REQUIRED')
    const base=await load(heads[0],dir,heads[0].title)
    check(base && id(base.store) && Array.isArray(base.children) && Number.isInteger(base.depth) &&
      base.depth>=0 && base.depth<=6 && JSON.stringify(base.counts)===JSON.stringify(sumCounts(base.children)),
      'INDEX_CORRUPT')
    const latest=new Map()
    for(const ref of changes) {
      const old=latest.get(ref.row.task)
      if (old && ref.row.rev===old.row.rev) check(ref.row.hash===old.row.hash,'INDEX_FORK')
      if (!old || ref.row.rev>old.row.rev) latest.set(ref.row.task,ref)
    }
    const version=heads[0].sum+'.'+changes.length+'.'+gaps.length+'.'+mode+'.'+q
    if (request.cursor!==undefined) check(request.cursor===version,'INDEX_PAGE_CHANGED')
    const normalize=s=>s.normalize('NFKC').toLowerCase()
    const tokens=normalize(q).match(/[\p{L}\p{N}_-]+/gu)||[]
    const stop=new Set(['작업','찾아','찾아줘','알려줘','보여줘','이어서','하던','관련','최근','대해','어제','했던','다시','검토해','진행해','해줘'])
    const words=[...new Set(tokens.map(t=>t.replace(/(에서|으로|를|을|은|는|이|가|의|에)$/u,'')||t)
      .filter(t=>!stop.has(t)))]
    const ranked=[],pick=async row=>{
      if(!filter(row,mode)) return
      // Short search tokens may occur in unrelated failure text. Reserve the
      // ten slots for the requested subject before scoring work candidates.
      if(topicBit && (row.status!=='done' || !(mask(row.hint.split(' · ')[0])&topicBit))) return
      if (!words.length) {ranked.push(row);return}
      const name=normalize(row.task), text=normalize(project+' '+row.hint)
      const score=words.reduce((n,t)=>n+(name===t?10:name.includes(t)?5:text.includes(t)?2:0),0)
      if (score>0) ranked.push({...row,score})
    }
    async function hydrate(ref) {
      const row=await load(ref,dir,ref.title)
      check(valid(row) && changeTitle(row,ref.sum)===ref.title,'INDEX_CORRUPT')
      return row
    }
    // Changes are sorted and merged separately. Never count an overwritten
    // snapshot row twice. The fast path uses subtree counts for direct offsets.
    const topicBit=mask && mode==='experience' && words.length && Number.isInteger(request.topicBit)
      ?request.topicBit:0
    const wanted=modes.indexOf(mode), skipAllowed=!latest.size && !words.length
    let skip=skipAllowed?offset:0,visited=0, baseDone=false,storeChecked=false
    const budget=request.maxPages??(words.length?16:64)
    check(Number.isSafeInteger(budget) && budget>=1 && budget<=10000,'BAD_PAGE_LIMIT')
    const overlay=[...latest.values()].filter(x=>filter(x.row,mode)).sort((a,b)=>sort(a.row,b.row))
    let limited=false
    for(const ref of words.length?overlay:overlay.slice(0,offset+11)) {
      if (words.length && visited>=budget) {limited=true;break}
      if (words.length) visited++
      await pick(words.length?await hydrate(ref):ref.row)
    }
    const overlayCount=ranked.length
    async function visit(children,level) {
      for(const ref of children) {
        const n=ref.counts[wanted]
        if(!n) continue
        if(topicBit && Number.isSafeInteger(ref.topicsV1) && !(ref.topicsV1 & topicBit)) continue
        if(skipAllowed && skip>=n) {skip-=n;continue}
        if(!words.length && ranked.length-overlayCount>=(skipAllowed?11:offset+11)) {
          baseDone=true
          return
        }
        if(visited>=budget) {limited=true;return}
        if(!storeChecked) {await verifyDirectory(base.store,'CCA3.pages',dir);storeChecked=true}
        const node=await load(ref,base.store,'CCA3.block.'+ref.sum+'.json')
        visited++
        if(level>0) {
          check(Array.isArray(node.children) && JSON.stringify(sumCounts(node.children))===JSON.stringify(ref.counts),'INDEX_CORRUPT')
          await visit(node.children,level-1)
          if(limited||baseDone) return
        } else {
          check(Array.isArray(node.rows) && node.rows.every(valid) &&
            JSON.stringify(counts(node.rows))===JSON.stringify(ref.counts),'INDEX_CORRUPT')
          for(const row of node.rows) {
            const delta=latest.get(row.task)
            if(delta) {
              check(delta.row.rev>row.rev || (delta.row.rev===row.rev && delta.row.hash===row.hash),'INDEX_FORK')
              continue
            }
            if(!filter(row,mode)) continue
            if(skip>0) {skip--;continue}
            await pick(row)
          }
        }
      }
    }
    if(!limited) await visit(base.children,base.depth)
    ranked.sort((a,b)=>(b.score||0)-(a.score||0)||sort(a,b))
    const start=skipAllowed?0:offset, page=ranked.slice(start,start+10)
    if(!words.length && request.details===true) for(let i=0;i<page.length;i++) {
      const ref=latest.get(page[i].task)
      if(ref) page[i]=await hydrate(ref)
    }
    const total=skipAllowed?base.counts[wanted]:limited||baseDone?null:ranked.length
    return {items:page.map(r=>r.task),candidates:page,total:gaps.length?null:total,view:mode,offset,cursor:version,
      more:limited || ranked.length>start+10 || baseDone,partial:limited||!!gaps.length,
      ...(gaps.length?{unindexed:[...new Set(gaps.map(x=>x.task))].slice(0,10),gapCount:gaps.length,repair:'refresh'}:{}),verification:'index-only',
      compactSuggested:changes.length>=12,blocksRead:visited,built:base.built}
  }
  return {card,scan,intent,pending,note,publish,browse,compact}
}
if (typeof module !== 'undefined') module.exports = createMemoryIndex
