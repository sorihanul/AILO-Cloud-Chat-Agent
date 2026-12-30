// AILO Cloud Chat Agent. Only the host owns Drive access. No globals or credentials.
// Coalesce overlapping first creates on one connector. Independent sessions
// can still race, so correctness also depends on rescanning all matching IDs.
  // Stable routing only. This is not a content digest.
  function memoryBucket(k) {
    let h = 2166136261
    for (const c of k) h = Math.imul(h ^ c.charCodeAt(0),16777619)
    return 'CCA2.tasks.' + (h & 511).toString(16).padStart(3,'0')
  }

const pendingBuckets = new WeakMap()
async function provisionBucket(io, folder, name) {
  if (!pendingBuckets.has(io)) pendingBuckets.set(io,new Map())
  const jobs = pendingBuckets.get(io), key = folder+'/'+name
  if (!jobs.has(key)) {
    const job = Promise.resolve().then(()=>io.mkdir(folder,name)).finally(()=>jobs.delete(key))
    jobs.set(key,job)
  }
  return jobs.get(key)
}

// Only the internal bookmark pass may postpone the shared bodies.
// A serialized request cannot select this private mode.
const bookmarkPass = Symbol('bookmark')
const importPass = Symbol('import')
const groupPass = Symbol('group-save')
const taskPass = Symbol('linked-task')
async function cca(request, io, pass) {
  'use strict'
  const VERSION = '6.1.0'
  const SPLIT_FORMAT = '0.2.0'
  const LEGACY = '0.1.0'
  const FOLDER = 'application/vnd.google-apps.folder'
  const JSONFILE = 'application/json'
  const {op, folder, project, task, thread, guard, data} = request
  const check = (ok, code) => { if (!ok) throw new Error(code) }
  const id = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(s) && s !== 'root'
  const digest = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
  const slug = s => typeof s === 'string' && /^[A-Za-z0-9가-힣_-]{1,40}$/.test(s)
  const plain = v => !!v && Object.getPrototypeOf(v) === Object.prototype
  const fields = (v, keys) => plain(v) && Object.keys(v).every(k => keys.includes(k))
  const readerOnly=typeof CCA_READER!=='undefined' && CCA_READER
  if(readerOnly)check(!request.allowWrite&&(op==='resume'||(op==='boot'&&(!project||task||thread))),'READER_ONLY')
  const tree=typeof treeLayout==='undefined'?require('./src/tree'):treeLayout
  if(op==='pin'||op==='resume') {
    const handle=typeof routeSession==='function'?routeSession:require('./src/session')
    return handle(request,io,cca,{check,slug,digest,fields,VERSION,
      pinned:tree&&!io.writable&&request.pin!==undefined?
        ()=>tree.pinned(request,io,cca,taskPass,{check,slug,digest,fields}):null,
      bookmark:location=>cca({op:'boot',folder,project,thread,guard},io,{kind:bookmarkPass,location}),
      linked:(target,expected,b)=>cca({op:'boot',folder,project,task:target,guard:expected},
        io,{kind:taskPass,route:b?.location,link:b?.link})})
  }
  const grouped=pass?.kind===groupPass
  let plan
  if(op==='saveLinked'||op==='saveBatch'){
    check(request.allowWrite===true && io.writable===true,'WRITE_NOT_ENABLED')
    check(id(folder)&&slug(project),'BAD_TARGET')
    const prepare=typeof prepareSave==='function'?prepareSave:require('./src/save')
    plan=prepare(request,{check,slug,fields,digest,patch})
  }
  if(!plan && thread!==undefined) check(slug(project)&&slug(thread)&&task===undefined &&
    ['boot','create','save','inspect','restore','recovery','resumeCreate','repair'].includes(op),'BAD_THREAD')
  const leaf=task||thread
  const portable=op==='health'||op==='backup'||op==='restoreBackup'
  const importing=(typeof transferArchive==='undefined'||transferArchive) && pass?.kind===importPass
  const reads = ['health','backup','boot','inspect','audit','recovery','browse','recall','work','reconcile']
  check(plan || reads.includes(op) || ['restoreBackup','init','create','save','restore','repair','resumeCreate','reindex','compact','refresh'].includes(op), 'BAD_OPERATION')
  check(id(folder) && (project === undefined || slug(project)) &&
        (task === undefined || (slug(task) && slug(project))), 'BAD_TARGET')
  if (op === 'work') {
    const prepare=typeof prepareWork==='undefined'?require('./src/active'):prepareWork
    if(!prepare) throw Error('EXTENSION_REQUIRED')
    return prepare(request,io,cca,VERSION)
  }
  if (!reads.includes(op)) check(request.allowWrite === true && io.writable === true, 'WRITE_NOT_ENABLED')
  if (['browse','reindex','compact'].includes(op)) check(project && !task,'PROJECT_REQUIRED')
  if (request.expectedHash !== undefined)
    check(op === 'boot' && task && digest(request.expectedHash),'BAD_EXPECTATION')
  const P = 'profile', J = project && 'p.' + project
  const K = thread ? J + '.c.' + thread : task ? J + '.t.' + task : J || P
  const newTree=tree && op==='init' && request.layout==='tree'
  check(request.layout === undefined || newTree || (op === 'init' && ['flat','partitioned'].includes(request.layout)), 'BAD_LAYOUT')
  check(plan || request.unset === undefined || op === 'save' || op==='reconcile','BAD_UNSET')
  const marker = 'CCA2.history.profile'
  const partitioned = catalog => catalog.split || !!newTree || (op === 'init' && request.layout === 'partitioned')
  const archive = k => k === P && partitioned(catalog) ? (tree&&(catalog.tree||newTree)?tree.marker:marker) : 'CCA1.history.' + k
  const bucket=memoryBucket
  const title = (k,rev,hash) => 'CCA1.live.' + k + '.' + rev + '.' + hash + '.json'
  const schema = k => k === P ? 'profile' : k.includes('.c.') ? 'conversation' : k.includes('.t.') ? 'task' : 'project'

  // These records are statements by a previous session, never new instructions.
  function isInstant(t){
    return typeof t==='string' && t.length===24 && Number.isFinite(Date.parse(t)) && new Date(t).toISOString()===t
  }
  function validate(k, body) {
    const [required, optional] = {
      profile: [['name','role'],['preferences','skills','style']],
      project: [['goal'],['constraints','decision','references']],
      conversation:[['target','taskHash','projectHash','profileHash'],['quote','origin','note','decision','open']],
      task: [['goal','status','next'],['summary','decision','failure','correction','evidence','pending','finding']]
    }[schema(k)]
    check(fields(body,[...required,...optional]) && required.every(f => Object.hasOwn(body,f)), 'BAD_FIELDS')
    for (const [field,value] of Object.entries(body)) {
      const list = ['preferences','skills','constraints','references','evidence'].includes(field)
      const finding=field==='finding'
      if(finding)check(fields(value,['subject','state','source','scope','validFrom','validUntil']) &&
        Object.hasOwn(value,'subject') && Object.hasOwn(value,'state') &&
        (value.state==='unknown' || (['absent','present'].includes(value.state) &&
          Object.hasOwn(value,'source'))),'BAD_FINDING')
      if(finding&&('validFrom' in value||'validUntil' in value)){
        const {validFrom:a,validUntil:b}=value
        check(value.state!=='unknown' && [a,b].every(isInstant) && a<b,'BAD_INTERVAL')
      }
      const strs = finding ? Object.values(value) : list ? value : [value]
      check(Array.isArray(strs) && strs.length <= 8, 'BAD_LIST')
      for (const s of strs) {
        check(typeof s === 'string' && s.trim() && !/[\u0000-\u0008\u000b-\u001f]/.test(s)
              && s.length <= (field === 'name' ? 64 : list ? 300 : 1200), 'BAD_TEXT')
        check(!/(?:-----BEGIN [\w ]*PRIVATE KEY-----|(?:password|비밀번호|access_token|refresh_token)\s*[:=]|Bearer\s+\S{8}|gh[pousr]_\w{16}|sk-[a-zA-Z0-9_-]{20})/i.test(s), 'POSSIBLE_SECRET')
      }
    }
    if(schema(k)==='conversation') check(slug(body.target) &&
      [body.taskHash,body.projectHash,body.profileHash].every(digest),'BAD_BOOKMARK')
    if (schema(k) === 'task') check(['open','active','blocked','done','cancelled'].includes(body.status),'BAD_STATUS')
    check(JSON.stringify(body).length <= 4800, 'TOO_LARGE')
  }

  function privateItem(m, expected, parent, mime, listed) {
    check(m && id(expected) && m.id === expected && !m.drive_id && !m.shortcut_target_id &&
          m.trashed !== true && m.mime_type === mime && m.shared === false, 'PRIVATE_ITEM_REQUIRED')
    // List rows may omit permissions. A direct metadata read must prove ownership.
    if (!listed || m.permissions != null) {
      const p = m.permissions
      check(Array.isArray(p) && p.length === 1 && p[0].type === 'user' && p[0].role === 'owner','NON_OWNER_ACCESS')
    }
    if (parent) check(m.parent_ids?.length === 1 && m.parent_ids[0] === parent, 'WRONG_PARENT')
  }
  async function verifyRoot() {
    const m = await io.meta(folder)
    privateItem(m,folder,null,FOLDER)
    check(m.can_list_children !== false, 'NO_LIST_ACCESS')
  }

  async function eachFile(parent,visit) {
    const tokens = new Set()
    let token = null
    do {
      check(!tokens.has(token) && tokens.size < 10000, 'INCOMPLETE_LIST')
      tokens.add(token)
      const page = await io.list(parent,token)
      check(Array.isArray(page?.files) && !page.incompleteSearch && !page.incomplete_search &&
        page.nextPageToken==null && (!(page.has_more || page.hasMore) || page.next_page_token), 'INCOMPLETE_LIST')
      for (const f of page.files) visit(f)
      token = page.next_page_token ?? null
      check(token === null || (typeof token === 'string' && token.length > 0), 'INCOMPLETE_LIST')
    } while (token !== null)
  }
  const bookmark=pass?.kind===bookmarkPass
  const pinned=tree && pass?.kind===taskPass && pass.pin
  // A location is only a hint about one partition. It cannot select a file,
  // change the bound root, or supply any part of the accepted receipt.
  async function knownParent(hint) {
    if(!fields(hint,['version','folder','bucket','parent'])||hint.version!==1||
       hint.folder!==folder||hint.bucket!==bucket(K)||!id(hint.parent)||hint.parent===folder) return
    let m
    try { m=await io.meta(hint.parent) } catch { return }
    if(!m || m.id!==hint.parent || m.title!==hint.bucket || m.trashed===true ||
       m.parent_ids?.length!==1 || m.parent_ids[0]!==folder) return
    privateItem(m,hint.parent,folder,FOLDER)
    check(m.can_list_children!==false,'NO_LIST_ACCESS')
    return m
  }
  // Read all root entries. In partitioned mode, fetch just the target task
  // bucket unless a full audit or a project's list of task names is requested.
  async function index(full=false,extra) {
    await verifyRoot()
    const ids = new Set(), map = new Map()
    map.buckets = new Map()
    map.diagnostics = []
    map.conflicts = new Set()
    const groups = new Map()
    map.split = false
    const collect = (parent, group) => f => {
      check(id(f?.id) && !ids.has(f.id) && typeof f.title === 'string', 'DUPLICATE_OR_BAD_FILE')
      ids.add(f.id)
      if (!group && /^CCA2\.tasks\.[01][a-f0-9]{2}$/.test(f.title)) {
        privateItem(f,f.id,folder,FOLDER,true)
        if (!groups.has(f.title)) groups.set(f.title,[])
        groups.get(f.title).push(f.id)
        return
      }
      if (f.title === marker) map.split = true
      const name = f.title === marker ? 'CCA1.history.profile' : f.title
      const match = /^CCA1\.(history|live)\.(profile|p\.[A-Za-z0-9가-힣_-]{1,40}(?:\.[tc]\.[A-Za-z0-9가-힣_-]{1,40})?)(?:\.([1-9]\d{0,8})\.([a-f0-9]{64})\.json)?$/.exec(name)
      check(match && (match[1] === 'live') === !!match[3], 'UNRECOGNIZED_FILE')
      const [,type,k,n,hash] = match
      if(group)check(tree&&map.tree?group===tree.path(k).at(-1):
        ['task','conversation'].includes(schema(k))&&group===bucket(k),'WRONG_BUCKET')
      privateItem(f,f.id,parent,type === 'history' ? FOLDER : JSONFILE,true)
      if (!map.has(k)) map.set(k,{heads:[],parent})
      const row = map.get(k)
      if (row.parent !== parent) {
        map.conflicts.add(k)
        return
      }
      if (type === 'history') {
        if (row.dir && group) {
          map.conflicts.add(k)
          return
        }
        check(!row.dir, 'DUPLICATE_HISTORY')
        row.dir = f.id
      } else row.heads.push({id:f.id,rev:Number(n),hash})
    }
    if(tree && bookmark && !io.writable && pass.location===undefined){
      const preview=tree.preview(io.resumeRecords,folder,K)
      if(preview)return preview
    }
    const hint=bookmark && (pass.location===undefined ? await io.locate?.(folder,bucket(K)) : pass.location)
    const direct=hint && await knownParent(hint)
    if(bookmark&&(!direct||pass.location===null))io.forget?.(bucket(K))
    if(direct){
      map.direct=true
      map.split=true
      collect(folder)(direct)
    }else if(tree){
      const roots=[]
      await eachFile(folder,f=>roots.push(f))
      if(roots.some(f=>f?.title===tree.marker)){
        map.direct=bookmark
        return tree.scan({folder,roots,map,ids,check,id,privateItem,eachFile,collect,FOLDER,
          full:full||op==='audit'||(!leaf&&project&&['recovery','resumeCreate'].includes(op)),
          projects:!project&&['boot','recall'].includes(op),
          keys:[bookmark?null:J,K,...(extra||[]),...(plan?.keys||[]),pass?.peer?.key,pass?.link?.key],
          route:pass?.route,link:pass?.link,pinned,restoring:importing||portable})
      }
      roots.forEach(collect(folder))
    }else await eachFile(folder,collect(folder))
    if(tree && pass?.link?.tree)throw Error('STALE_CONTEXT')
    if(pass?.kind===taskPass && pass.route){
      // The authoritative pass always enumerates the complete current root.
      const {bucket:name,parent}=pass.route
      const matches=groups.get(name)
      check(map.split && matches?.includes(parent),'STALE_CONTEXT')
      // A partition may have been duplicated after the hint was issued.
      if(matches.length!==1) throw Error('RECHECK_PARTITIONS')
    }
    if (map.split) {
      check(![...map.keys()].some(k=>['task','conversation'].includes(schema(k))),'WRONG_BUCKET')
      const all = full || op === 'audit' || (!leaf && project && ['recovery','resumeCreate'].includes(op))
      for (const [group,parents] of groups) {
        const scan = all || (leaf && bucket(K) === group) ||
          extra?.some(k=>bucket(k)===group) ||
          (plan && plan.keys.some(k=>bucket(k)===group)) ||
          (grouped && pass.peer && bucket(pass.peer.key)===group)
        parents.sort()
        const locations = []
        let selected
        if (scan) {
          for (const parent of parents) {
            let size = 0
            const accept = collect(parent,group)
            await eachFile(parent,f=>{ ++size; accept(f) })
            locations.push({id:parent,entries:size})
            if (size && !selected) selected = parent
          }
        }
        // Never split a single record across directories. An existing key's
        // physical parent always wins over the default for new tasks.
        map.buckets.set(group,selected || parents[0])
        if (parents.length > 1) map.diagnostics.push({group,locations,
          state:!scan?'unscanned':locations.every(x=>!x.entries)?'empty':
            locations.filter(x=>x.entries).length===1?'one-populated':'multiple-populated'})
      }
      if(map.direct && !map.has(K)) throw Error('LOCATION_MISS')
      if (leaf && map.conflicts.has(K) && op !== 'audit') throw Error('BUCKET_KEY_CONFLICT')
    } else check(!groups.size,'MISSING_LAYOUT')
    return map
  }
  const same = (a,b) => a && b && a.id === b.id && a.rev === b.rev && a.hash === b.hash
  function one(map,k) {
    check(!map.conflicts.has(k),'BUCKET_KEY_CONFLICT')
    const r = map.get(k)
    check(r,'NOT_FOUND')
    check(r.dir && r.heads.length, 'MISSING_HEAD_OR_HISTORY')
    check(r.heads.length === 1, 'CONFLICT')
    return r.heads[0]
  }
  function validRef(r) {
    return fields(r,['id','hash','rev']) && id(r.id) && digest(r.hash) && Number.isSafeInteger(r.rev) && r.rev > 0
  }
  const transfer=portable && (typeof transferArchive==='undefined'?require('./src/portable'):transferArchive)
  if(portable) check(transfer && !project && !leaf,'PORTABLE_REQUIRED')
  // During a single restore only: reuse the last verified catalog as a starting
  // point. The independent pre-write index below still runs for every record.
  let catalog = grouped ? pass.catalog : importing && pass.catalog && (!leaf || pass.catalog.has(J)) &&
    (op!=='save'||pass.catalog.has(K)) ? pass.catalog :
    await index(portable || request.scan===true && !task && !!project,pinned?[pinned.key]:undefined)
  if (op === 'audit') {
    const problems = [...catalog.conflicts].map(k=>[k,'BUCKET_KEY_CONFLICT'])
    if (!catalog.has(P)) problems.push([P,'NO_PROFILE'])
    for (const [k,row] of catalog) {
      if (catalog.conflicts.has(k)) continue
      if (!row.dir || !row.heads.length) problems.push([k,'MISSING_HEAD_OR_HISTORY'])
      if (row.heads.length > 1) problems.push([k,'CONFLICT'])
      if (['task','conversation'].includes(schema(k)) && !catalog.has(k.split('.').slice(0,2).join('.'))) problems.push([k,'NO_PROJECT'])
    }
    return {scope:'root-metadata-only',entries:catalog.size,problems,duplicateBuckets:catalog.diagnostics}
  }
  // This exact empty result is available only after complete enumeration.
  if(op==='boot' && request.probeEmpty===true && !project && !guard && !catalog.size)
    return {empty:true,authority:false}
  if (op === 'init') check(!project && catalog.size === 0, 'DEDICATED_EMPTY_FOLDER_REQUIRED')
  else if(!portable && !catalog.direct) check(catalog.get(P)?.dir, 'PROFILE_REQUIRED')
  let agent = catalog.get(P)?.dir
  // Equal bytes need no second local digest, but must still be read back.
  async function read(k,ref,past=false,witness) {
    check(validRef(ref),'BAD_REFERENCE')
    const dir = catalog.get(k).dir, parent = past ? dir : catalog.get(k).parent
    // Each invocation captures the current reader generation. A concurrent
    // clear detaches this map, so an outstanding request cannot refill it.
    const cache=!io.writable && !past && (bookmark||pass?.kind===taskPass) && io.resumeRecords
    const m = await io.meta(ref.id)
    // Never fetch a body through an old address. A moved head, missing
    // checksum or concurrent eviction restarts normal discovery exactly once.
    if(tree && catalog.preview && (!m || m.sha256_checksum!==ref.hash ||
        m.parent_ids?.[0]!==parent || m.title!==title(k,ref.rev,ref.hash) ||
        cache?.get(ref.id)?.hash!==ref.hash))throw Error('LOCATION_MISS')
    privateItem(m,ref.id,parent,JSONFILE)
    check(m.title === title(k,ref.rev,ref.hash) && Number(m.size || 0) <= 32768, 'WRONG_RECORD')
    // Reuse only a record already checked in this operation, and only when
    // Drive itself confirms the same content at the expected live path.
    if(witness?.record && m.sha256_checksum===ref.hash) return witness.record
    if(importing && !past && m.sha256_checksum===ref.hash){
      const recent=pass.records.get(schema(k))
      if(recent && same(ref,recent.ref) && recent.value.key===k && recent.value.dir===dir &&
         recent.value.agent===agent) return recent.value
    }
    // Only the bound reader can supply these previously verified bytes.
    // Keep the live metadata check above and all envelope checks below.
    const reusable=cache && m.sha256_checksum===ref.hash
    const prior=reusable && cache.get(ref.id)
    const hit=prior && prior.hash===ref.hash
    const raw=hit ? prior.raw : await io.read(ref.id)
    check(typeof raw === 'string' && raw.length <= 32768, 'CORRUPT_RECORD')
    const hash = hit || witness?.raw===raw ? ref.hash : await io.sha256(raw)
    check(hash === ref.hash && (!m.sha256_checksum || m.sha256_checksum === hash),'CORRUPT_RECORD')
    const v = JSON.parse(raw)
    // A direct bookmark has not seen the agent directory yet. This provisional
    // binding must match the authoritative root before a result can escape.
    if(catalog.direct){
      check(id(v?.agent)&&(!tree||!catalog.tree||agent===v.agent),'BINDING_OR_VERSION')
      agent=v.agent
    }
    check(fields(v,['version','folder','agent','dir','key','rev','previous','at','body','observedAt']) &&
          v.version === (partitioned(catalog) ? SPLIT_FORMAT : LEGACY) && v.folder === folder && v.agent === agent && v.dir === dir &&
          v.key === k && v.rev === ref.rev && Number.isFinite(Date.parse(v.at)), 'BINDING_OR_VERSION')
    check(v.rev === 1 ? v.previous === null :
      validRef(v.previous) && v.previous.rev === v.rev-1, 'BROKEN_CHAIN')
    check(v.observedAt == null || (typeof v.observedAt==='string' && Number.isFinite(Date.parse(v.observedAt))),'BAD_OBSERVATION')
    validate(k,v.body)
    if(reusable){
      cache.delete(ref.id)
      cache.set(ref.id,{hash,raw})
      if(cache.size>4)cache.delete(cache.keys().next().value)
    }
    return v
  }
  if(op==='health'){
    const scan=typeof healthScan==='undefined'?require('./src/health'):healthScan
    check(scan,'RECOVERY_REQUIRED')
    return scan(request,{io,catalog,check,read,privateItem,archive,one,same,index,eachFile,FOLDER,schema})
  }
  if(portable){
    const scope={kind:importPass,catalog,records:new Map()}
    return transfer(request,{io,folder,catalog,check,validate,fields,digest,read,
    privateItem,archive,one,same,index,eachFile,FOLDER,
    write:(params,revision,deferCard)=>{
      scope.deferCard=deferCard
      scope.revision=revision
      return cca({...params,folder,allowWrite:true},io,scope)
    },
    reread:()=>cca({op:'backup',folder},io)})
  }
  const path = catalog.direct ? [K] : [P,J,leaf && K].filter(Boolean)
  if(pinned)path.push(pinned.key)
  const context = {}, refs = new Map()
  function ensureContext(map,skipLast=false) {
    check(partitioned(map)===partitioned(catalog)&&(!tree||!!(map.tree||newTree)===!!(catalog.tree||newTree)),'STALE_CONTEXT')
    if (leaf && catalog.split && catalog.has(K))
      check(map.get(K)?.parent === catalog.get(K).parent,'STALE_CONTEXT')
    if(grouped && pass.peer){
      const {key,ref}=pass.peer
      check(!map.conflicts.has(key) && same(one(map,key),ref) &&
        map.get(key).dir===catalog.get(key).dir && map.get(key).parent===catalog.get(key).parent,'STALE_CONTEXT')
    }
    for (const [k,ref] of refs) {
      if (skipLast && k === K) continue
      if(plan) check(!map.conflicts.has(k) && map.get(k)?.parent===catalog.get(k).parent,'BUCKET_KEY_CONFLICT')
      check(same(one(map,k),ref) && map.get(k).dir === catalog.get(k).dir,'STALE_CONTEXT')
    }
  }
  // A completed re-pin moves the old live file into history. Confirm its
  // parent again after resolving the task, even if the task itself is unchanged.
  async function checkLink({ref,key,parent}){
    const m=await io.meta(ref.id)
    check(m?.parent_ids?.length===1 && m.parent_ids[0]===parent &&
      m.title===title(key,ref.rev,ref.hash),'STALE_CONTEXT')
    privateItem(m,ref.id,parent,JSONFILE)
    check(!m.sha256_checksum || m.sha256_checksum===ref.hash,'CORRUPT_RECORD')
  }
  async function together(work){
    const all=await Promise.allSettled(work)
    for(const item of all) if(item.status==='rejected') throw item.reason
    return all.map(s=>s.value)
  }
  if(plan){
    // One snapshot for validation. Every write still rescans live locations.
    const keys=[P,J,...plan.keys], records=new Map()
    for(const k of keys){
      check(!catalog.conflicts.has(k),'BUCKET_KEY_CONFLICT')
      refs.set(k,one(catalog,k))
    }
    for(let n=0;n<keys.length;n+=3){
      const batch=keys.slice(n,n+3)
      const values=await together(batch.map(k=>read(k,refs.get(k))))
      batch.forEach((k,i)=>records.set(k,values[i]))
    }
    const base={agent,profile:refs.get(P).hash,project:refs.get(J).hash}
    // An immediately adjacent post-move check can also validate the next
    // operation. Carry it at most once, never through a refresh or retry.
    let adjacent,note
    async function flush(){
      if(!note) return
      const fn=note
      note=adjacent=undefined
      await fn()
    }
    return plan.commit({
      base,refs,records,
      previous:(k,ref)=>read(k,ref,true),
      verify:async()=>ensureContext(adjacent?.final || await index()),
      save:async (key,opts,peer,next)=>{
        const scope={kind:groupPass,catalog,records,peer,resume:request.resume,flush,
          initial:adjacent?.key===key?adjacent.map:undefined,
          next:request.resume?undefined:next}
        adjacent=undefined
        let out
        try{
          out=await cca({op:'save',folder,project,allowWrite:true,...opts},io,scope)
        }finally{
          // Publish the preceding confirmed task even if the next write failed.
          await flush()
        }
        if(scope.latest) refs.set(key,scope.latest)
        if(scope.after && scope.next){
          adjacent={key:scope.next[0],map:scope.after}
          note=scope.note
        }else if(scope.after && opts.thread && plan.keys.length===2 && !request.resume){
          adjacent={final:scope.after}
        }
        return out
      },
      refresh:async(task,guard)=>{
        if(!catalog.split) return
        const scan=await memory().scan()
        if(scan.gaps.some(row=>row.task===task && row.hash===guard.task))
          return (await cca({op:'refresh',folder,project,task,guard,allowWrite:true},io)).index
      }
    })
  }
  const linked=pass?.kind===taskPass
  const concurrent=linked || op==='save'
  if (op === 'create') check(K !== P && !catalog.has(K), 'ALREADY_EXISTS')
  if (op !== 'init') {
    for (const k of path) {
      if (k === K && ['create','repair','recovery','resumeCreate','reconcile'].includes(op)) continue
      const ref = one(catalog,k)
      if(pinned)check(ref.hash===pinned.versions[schema(k)],'HANDOFF_CHANGED')
      refs.set(k,ref)
      // The task pass reads and validates both bodies after the bookmark.
      // Retain the original root heads to detect a changed generation.
      if(!concurrent && (!bookmark || k===K)) context[schema(k)] = await read(k,ref)
    }
    if(catalog.direct){
      if(tree&&catalog.tree)check(one(catalog,P).hash===context.conversation.body.profileHash,'STALE_CONTEXT')
      refs.set(P,{hash:context.conversation.body.profileHash})
      refs.set(J,{hash:context.conversation.body.projectHash})
    }
    if (!reads.includes(op) || (['browse','boot','recall'].includes(op) && guard !== undefined)) {
      check(guard?.agent === agent,'WRONG_AGENT')
      for (const [k,r] of refs) check(guard[schema(k)] === r.hash,'STALE_CONTEXT')
    }
    if(concurrent){
      // After all heads and caller guards match, immutable records can be
      // read independently. Drain in-flight work before returning an error.
      const pending=path.map(k=>grouped ? pass.records.get(k) : read(k,refs.get(k)))
      if(linked && pass.link) pending.push(checkLink(pass.link))
      const values=await together(pending)
      path.forEach((k,i)=>{context[schema(k)]=values[i]})
      if(pinned){
        const key=pinned.key,row=catalog.get(key),ref=refs.get(key)
        await checkLink({key,ref,parent:row.parent})
        if(catalog.tree&&io.resumeRecords?.get(ref.id)?.hash===ref.hash)
          io.resumeRecords.treeHint={key,ref,parent:row.parent,dir:row.dir,folder,agent,profile:refs.get(P).hash}
      }
    }
  }
  function receipt() {
    return {agent,...Object.fromEntries([...refs].map(([k,r])=>[schema(k),r.hash]))}
  }
  // Compare one caller's patch to a verified common base. A preview never
  // selects a fork or supplies an executable write request.
  if(op==='reconcile'){
    check(task && digest(guard?.task) && guard.agent===agent &&
      guard.profile===refs.get(P).hash && guard.project===refs.get(J).hash,'STALE_CONTEXT')
    const row=catalog.get(K), heads=row?.heads
    check(row?.dir && heads.length && heads.length<=3,'CONFLICT')
    const versions=await together(heads.map(h=>read(K,h)))
    const checkFresh=async()=>{
      const m=await index(), after=m.get(K)
      ensureContext(m)
      check(after?.dir===row.dir && heads.length===after.heads.length &&
        heads.every(h=>after.heads.some(v=>same(h,v))),'STALE_CONTEXT')
    }
    if(heads.length>1){
      await checkFresh()
      const versionsSeen=versions.map((v,i)=>({revision:v.rev,hash:heads[i].hash,
        parent:v.previous?.hash,body:v.body}))
      const successors=versions.filter(v=>v.previous?.hash===guard.task)
      const fork=successors.length>1 && successors.every(v=>same(v.previous,successors[0].previous))
      return {state:fork?'fork':'conflict',variants:versionsSeen,authority:false}
    }
    const current=versions[0], head=heads[0], latest=current.body
    let prior=current
    for(let n=0,h=head.hash;h!==guard.task;n++){
      check(n<100 && prior.previous,'BASE_UNAVAILABLE')
      h=prior.previous.hash
      prior=await read(K,prior.previous,true)
    }
    const base=prior.body, proposed=patch(K,base,data,request.unset)
    const differs=(a,b,k)=>JSON.stringify(a[k])!==JSON.stringify(b[k])
    const changed=[...new Set([...Object.keys(base),...Object.keys(latest)])].filter(k=>differs(base,latest,k))
    const conflicting=[], applied=[], remove=[], updates={}
    for(const k of [...Object.keys(data),...(request.unset||[])]){
      if(!differs(latest,proposed,k)) applied.push(k)
      else if(changed.includes(k)) conflicting.push(k)
      else if(Object.hasOwn(proposed,k)) updates[k]=proposed[k]
      else remove.push(k)
    }
    const state=conflicting.length?'overlap':Object.keys(updates).length||remove.length?'review':'already-applied'
    if(state==='review'){
      // Preserve explicit reselection even when the same action is already stored.
      if(reopening(K,latest,updates)&&Object.hasOwn(data,'next'))updates.next=data.next
      patch(K,latest,updates,remove)
    }
    await checkFresh()
    return {state,base,latest,proposed,changed,conflicting,applied,observedHash:head.hash,authority:false,
      ...(state==='review'?{suggestion:{data:updates,unset:remove},guard:{...receipt(),task:head.hash}}:{})}
  }
  function view() {
    const result = {version:VERSION,layout:tree&&catalog.tree?'tree':catalog.split?'partitioned':'flat',key:K,guard:receipt(),verification:'record-only',authority:false}
    if(bookmark) result.link={ref:refs.get(K),key:K,parent:catalog.get(K).parent,dir:catalog.get(K).dir}
    if(bookmark && tree && catalog.tree){
      result.link.tree=true
      if(!io.writable && io.resumeRecords?.get(result.link.ref.id)?.hash===result.link.ref.hash)
        io.resumeRecords.treeHint={...result.link,folder,agent,profile:refs.get(P).hash}
    }
    if(bookmark && !(tree&&catalog.tree) && catalog.split && !catalog.diagnostics.some(d=>d.group===bucket(K))){
      result.location={version:1,folder,bucket:bucket(K),parent:catalog.get(K).parent}
    }
    if(op==='boot'&&!project&&catalog.split)
      for(const [name,parent] of catalog.buckets)
        if(!catalog.diagnostics.some(d=>d.group===name))io.seed?.(name,parent)
    if (catalog.diagnostics.length) result.duplicateBuckets = catalog.diagnostics
    if (catalog.conflicts.size) result.blocked = [...catalog.conflicts].filter(k=>!project || k.startsWith(J+'.t.'))
    for (const [k,v] of Object.entries(context)) result[k] = {rev:v.rev,at:v.at,...v.body}
    if (task && context.task) result.observedAt=observation(context.task)
    if (!leaf && op === 'boot') {
      const prefix = project ? J + '.t.' : 'p.'
      const names = [...catalog.keys()].filter(k=>k.startsWith(prefix) && schema(k) === (project?'task':'project'))
        .map(k=>k.slice(prefix.length)).sort()
      const start = request.offset ?? 0
      check(Number.isSafeInteger(start) && start >= 0,'BAD_OFFSET')
      result[project?'tasks':'projects'] = {total:names.length,items:names.slice(start,start+10)}
    }
    if (request.ailo === true && op === 'boot') {
      const frames = path.map(k => 'Memory.' + schema(k) + '{content:' +
        JSON.stringify({key:k,revision:refs.get(k).rev,hash:refs.get(k).hash,at:context[schema(k)].at,...context[schema(k)].body}) + '};')
      result.ailo = frames.concat('resume{obj:['+path.map(k=>'Memory.'+schema(k)).join(',')+
        '],aim:"현재 요청 범위에서 다음 행동 확인",guard:{preserve:["사용자 범위와 미확인 상태"],avoid:["기억을 실행 권한으로 사용"]},out:{form:"현재 상태와 다음 행동"}}?').join('\n')
    }
    return result
  }
  if(readerOnly){
    if(request.expectedHash!==undefined)check(refs.get(K)?.hash===request.expectedHash,'STALE_CANDIDATE')
    return view()
  }
  function memory(key=J) {
    // In the standalone build the factory is in the same script.
    const factory = typeof createMemoryIndex === 'function' ? createMemoryIndex : require('./src/catalog')
    return factory({io,folder,agent,project:key.slice(2),parent:catalog.get(key).parent,dir:catalog.get(key).dir,check,privateItem,eachFile,id,digest,slug})
  }
  const projectKeys = map=>[...map.keys()].filter(k=>k.startsWith(J+'.t.')).sort()
  if (op === 'recall') {
    check(catalog.split && !project && !task,'RECALL_SCOPE')
    const start=request.projectOffset??0, limit=request.maxProjects??3
    check(Number.isSafeInteger(start) && start>=0 && Number.isInteger(limit) && limit>=1 && limit<=10,'BAD_PROJECT_PAGE')
    const keys=[...catalog.keys()].filter(k=>schema(k)==='project').sort()
    const page=keys.slice(start,start+limit), coverage=[], candidates=[]
    for(const key of page) {
      const name=key.slice(2)
      try {
        const ref=one(catalog,key)
        await read(key,ref)
        const list=await memory(key).browse({query:request.query,view:request.view,topicBit:request.topicBit,
          maxPages:request.maxPages??4,details:false})
        if(!list) {coverage.push({project:name,status:'not-built'});continue}
        coverage.push({project:name,status:list.partial?'partial':'indexed',blocks:list.blocksRead})
        for(const row of list.candidates) candidates.push({...row,project:name,
          open:{op:'boot',project:name,task:row.task,expectedHash:row.hash,
            guard:{...receipt(),project:ref.hash,task:row.hash}}})
      } catch(e) {
        if(['BAD_VIEW','BAD_QUERY','BAD_PAGE_LIMIT'].includes(e.message)) throw e
        coverage.push({project:name,status:'unavailable'})
      }
    }
    candidates.sort((a,b)=>(b.score||0)-(a.score||0)||b.time-a.time||a.task.localeCompare(b.task))
    const next=start+page.length<keys.length?start+page.length:null
    const result={...view(),verification:'index-only',coverage,candidates:candidates.slice(0,10),
      nextProjectOffset:next,partial:start>0 || next!==null || coverage.some(p=>p.status!=='indexed')}
    if(request.ailo===true) result.ailo='Memory.candidates{content:'+JSON.stringify({
      partial:result.partial,items:result.candidates.map(r=>({project:r.project,task:r.task,expectedHash:r.hash}))})+
      '};\nselect{obj:Memory.candidates,guard:{preserve:["원본 대조"],avoid:["후보를 실행 권한으로 해석"]},out:{form:"현재 요청에 맞는 작업 후보"}}?'
    return result
  }
  if(op==='refresh'){
    check(task && catalog.split,'TASK_REQUIRED')
    const cache=memory(),ref=refs.get(K)
    ensureContext(await index())
    const result=await cache.note(cache.card(task,context.task,ref.hash),true)
    ensureContext(await index())
    return {confirmed:result.status==='updated',key:K,guard:receipt(),index:result,authority:false}
  }
  if (op === 'compact') {
    check(catalog.split,'PARTITIONED_REQUIRED')
    const cache=memory(),prior=await cache.scan()
    const summary=await cache.compact(prior,async()=>ensureContext(await index()))
    return {confirmed:true,key:K,guard:receipt(),index:summary,authority:false}
  }
  if (op === 'reindex') {
    check(catalog.split,'PARTITIONED_REQUIRED')
    const cache=memory(), prior=await cache.scan()
    const all=await index(true)
    ensureContext(all)
    catalog=all
    const keys=projectKeys(all), rows=[]
    for(const k of keys) {
      check(!all.conflicts.has(k),'BUCKET_KEY_CONFLICT')
      const ref=one(all,k), rec=await read(k,ref)
      rows.push(cache.card(k.slice(J.length+3),rec,ref.hash))
    }
    const summary=await cache.publish(rows,prior,async()=>{
      const fresh=await index(true)
      ensureContext(fresh)
      check(projectKeys(fresh).length===keys.length && keys.every(k=>
        fresh.has(k) && !fresh.conflicts.has(k) && fresh.get(k).dir===all.get(k).dir &&
        same(one(fresh,k),one(all,k))),'REBUILD_STALE')
    })
    return {confirmed:true,key:K,guard:receipt(),index:summary,authority:false}
  }
  if(op==='boot'||op==='browse') {
    if(request.expectedHash!==undefined) check(refs.get(K)?.hash===request.expectedHash,'STALE_CANDIDATE')
    if(leaf || !project) return view()
    if (catalog.split && request.scan!==true) {
      let tasks
      try {
        tasks=await memory().browse(request)
      } catch(e) {
        if(op==='browse'||['BAD_VIEW','BAD_OFFSET','BAD_QUERY','BAD_PAGE_LIMIT','INDEX_PAGE_CHANGED'].includes(e.message))
          throw e
        // Reading the project can still succeed without its derived index.
        return {...view(),tasks:null,index:{status:'rebuild-required',code:'INDEX_READ_FAILED'}}
      }
      if(tasks) {
        const result={...view(),tasks,index:{status:tasks.unindexed?'rebuild-required':'available',verification:'index-only'}}
        if(request.ailo===true) {
          const candidates=tasks.candidates.map(row=>({task:row.task,expectedHash:row.hash}))
          result.selection={action:'confirm-task',candidates,authority:false,
            verify:'boot with expectedHash before use'}
          const handoff='Memory.candidates{content:'+JSON.stringify({project,candidates,partial:tasks.partial})+
            '};\nselect{obj:Memory.candidates,aim:"현재 요청과 일치하는 후보의 원본 확인",'+
            'guard:{preserve:["미확인 후보 상태","원본 지문 대조"],avoid:["색인만으로 작업 실행"]},out:{form:"선택 사유와 확인할 원본"}}?'
          result.ailo=(result.ailo?result.ailo+'\n':'')+handoff
        }
        return result
      }
      if(op==='browse') throw Error('INDEX_NOT_BUILT')
      // Older split folders have no base. Preserve the original exact listing.
      const all=await index(true)
      ensureContext(all)
      catalog=all
    }
    check(op==='boot','PARTITIONED_INDEX_REQUIRED')
    return {...view(),index:{status:catalog.split?'source-scan':'flat'}}
  }
  const location = map => tree&&map.tree&&K!==P?map.tree.get(tree.path(K).at(-1)):
    leaf && map.split ? map.get(K)?.parent || map.buckets.get(bucket(K)) : folder

  async function emptyHistory(map) {
    const row = map.get(K)
    check(row?.dir && !row.heads.length,'NOT_EMPTY_CREATION')
    if (K === P) check(map.size === 1 && !map.buckets.size && !(tree&&map.tree?.size),'DEPENDENTS_PRESENT')
    if (K === J) check(![...map.keys()].some(k=>k.startsWith(J+'.')),'DEPENDENTS_PRESENT')
    const meta = await io.meta(row.dir)
    privateItem(meta,row.dir,row.parent,FOLDER)
    check(meta.title === archive(K),'WRONG_HISTORY')
    await eachFile(row.dir,()=>check(false,'HISTORY_PRESENT'))
    return row.dir
  }
  // A read-only recovery receipt is tied to the two observed files or to
  // one empty history directory. It grants no permission to write.
  if (op === 'recovery') {
    const row = catalog.get(K)
    if (row?.dir && !row.heads.length) {
      const empty = await emptyHistory(catalog)
      return {key:K,action:'resumeCreate',guard:{...receipt(),empty},authority:false,
        warning:'EMPTY_HISTORY_OR_LOST_FIRST_REVISION'}
    }
    check(row?.dir && row.heads.length === 2,'NOT_REPAIRABLE')
    const [a,b] = [...row.heads].sort((x,y)=>x.rev-y.rev)
    check(b.rev === a.rev+1,'CONFLICT')
    await read(K,a)
    const next = await read(K,b)
    check(same(next.previous,a),'CONFLICT')
    return {key:K,action:'repair',from:a.rev,to:b.rev,proposed:next.body,
      guard:{...receipt(),[schema(K)]:a.hash,successor:b},authority:false}
  }

  // Only a verified, direct predecessor may leave the live directory. Neither
  // the newer head nor a sibling fork can ever be moved by this operation.
  async function finish(previous, latest, dir, raw) {
    if(grouped) await pass.flush()
    const live = await index()
    ensureContext(live,true)
    const row = live.get(K)
    const expected = previous ? [previous,latest] : [latest]
    check(row?.dir === dir && row.heads.length === expected.length &&
          expected.every(e=>row.heads.some(h=>same(e,h))), 'CONFLICT')
    const [saved,,archiveMeta] = await together([
      read(K,latest,false,{raw}),
      ...(previous ? [read(K,previous,false,{record:context[schema(K)]}),Promise.resolve().then(()=>io.meta(dir))] : [])
    ])
    if (previous) {
      check(same(previous,saved.previous),'CONFLICT')
      privateItem(archiveMeta,dir,row.parent,FOLDER)
      check(archiveMeta.title === archive(K), 'WRONG_HISTORY')
      await io.move(previous.id,row.parent,dir)
      const moved = await io.meta(previous.id)
      privateItem(moved,previous.id,dir,JSONFILE)
      check(moved.title === title(K,previous.rev,previous.hash),'MOVE_UNVERIFIED')
      const after = await index(false,grouped?pass.next:undefined)
      ensureContext(after,true)
      check(after.get(K)?.dir === dir && same(one(after,K),latest),'UNCONFIRMED')
      catalog = after
    } else catalog = live
    if(importing){
      pass.catalog=catalog
      pass.records.set(schema(K),{ref:latest,value:saved})
    }
    if(grouped){pass.latest=latest;pass.after=catalog}
    refs.set(K,latest)
    context[schema(K)] = saved
    const result={confirmed:true,key:K,revision:saved.rev,guard:receipt(),authority:false}
    // A failed derived-index write does not undo a confirmed source commit.
    // Never repeat the source save merely because the projection needs repair.
    if (catalog.split && project && !thread && (task || saved.rev===1) && !(importing&&pass.deferCard)) {
      const publish=async()=>{
        try {
          const cache=memory()
          if(task) result.index=await cache.note(cache.card(task,saved,latest.hash))
          else {
            const prior=await cache.scan()
            check(!prior.heads.length&&!prior.changes.length&&!prior.unknown.length,'INDEX_ALREADY_EXISTS')
            result.index=await cache.publish([],prior,async()=>{})
          }
        } catch {
          result.index={status:'rebuild-required',sourceConfirmed:true,action:'reindex'}
        }
      }
      if(grouped && pass.next) pass.note=publish
      else await publish()
    }
    return result
  }

  if (op === 'repair') {
    const row = catalog.get(K)
    check(row?.dir && row.heads.length === 2,'NOT_REPAIRABLE')
    const [a,b] = [...row.heads].sort((x,y)=>x.rev-y.rev)
    check(b.rev === a.rev+1 && guard[schema(K)] === a.hash,'CONFLICT')
    if (guard.successor !== undefined) check(same(b,guard.successor),'STALE_RECOVERY')
    return finish(a,b,row.dir)
  }

  const old = refs.get(K) || null
  // Older initial records date the pair. Edited legacy records lack reliable provenance.
  function observation(v) {
    return Object.hasOwn(v,'observedAt')?v.observedAt:v.rev===1?v.at:null
  }
  let body = data, restored
  function patch(k,prior,data,unset=[]) {
    check(plain(data) && Array.isArray(unset) && new Set(unset).size === unset.length,'BAD_PATCH')
    check(Object.keys(data).length || unset.length,'EMPTY_PATCH')
    const body = {...prior,...data}
    for (const field of unset) {
      check(typeof field === 'string' && Object.hasOwn(body,field) && !Object.hasOwn(data,field),'BAD_UNSET')
      delete body[field]
    }
    validate(k,body)
    if(reopening(k,prior,body))check(Object.hasOwn(data,'next'),'REOPEN_NEXT_REQUIRED')
    return body
  }
  function reopening(k,b,a){
    return schema(k)==='task' && !['active','open'].includes(b.status) && ['active','open'].includes(a.status)
  }
  if (op === 'save' && !importing) body=patch(K,context[schema(K)].body,data,request.unset??[])
  if (op === 'inspect' || op === 'restore') {
    let n=request.revision
    if((typeof CCA_PORTABLE==='undefined'||CCA_PORTABLE) && request.revisions!==undefined){
      check(op==='inspect' && task && n===undefined && request.historicalHash===undefined &&
        request.direct===undefined,'BAD_HISTORY_QUERY')
      n=request.revisions?.[0]
    }
    check(Number.isSafeInteger(n) && n >= 1 && n < old.rev,'BAD_REVISION')
    const dir = catalog.get(K).dir
    const m = await io.meta(dir)
    privateItem(m,dir,catalog.get(K).parent,FOLDER)
    check(m.title === archive(K),'WRONG_HISTORY')
    let v = context[schema(K)]
    if((typeof CCA_PORTABLE==='undefined'||CCA_PORTABLE) && request.revisions!==undefined){
      const collect=typeof collectHistory==='function'?collectHistory:require('./src/history').collect
      return {key:K,guard:receipt(),authority:false,entries:await collect(request.revisions,v,
        {K,dir,check,read,digest,title,eachFile})}
    }
    let historicalHash,verification='linked'
    // Bounded traversal for recent history. For distant snapshots verify one named
    // archive file instead. This does not prove linkage through omitted versions.
    if(old.rev-n>100 || request.direct===true){
      const prefix='CCA1.live.'+K+'.'+n+'.',found=[]
      await eachFile(dir,f=>{
        if(f.title?.startsWith(prefix)){
          const hash=f.title.slice(prefix.length,-5)
          check(digest(hash)&&f.title===title(K,n,hash),'WRONG_RECORD')
          found.push({id:f.id,rev:n,hash})
        }
      })
      check(found.length===1,found.length?'ARCHIVE_CONFLICT':'ARCHIVE_MISSING')
      historicalHash=found[0].hash
      if(op==='restore')check(request.historicalHash===historicalHash,'HISTORY_CONFIRMATION_REQUIRED')
      v=await read(K,found[0],true)
      verification='snapshot-only'
    } else while(v.rev>n) {
      historicalHash=v.previous.hash
      v=await read(K,v.previous,true)
    }
    if(request.historicalHash!==undefined)check(request.historicalHash===historicalHash,'STALE_HISTORY')
    if(op==='inspect')return {key:K,historical:v.body,revision:n,at:v.at,guard:receipt(),
      historicalHash,verification,authority:false}
    restored=v
    body = v.body
  }
  if(op!=='save'||importing) validate(K,body)
  check(!old || old.rev < 999999999,'REVISION_LIMIT')
  // Recheck immediately before writing. Drive has no cross-file transaction.
  let fresh = (grouped && pass.initial) || await index()
  if(grouped||importing) check(!fresh.conflicts.has(K),'BUCKET_KEY_CONFLICT')
  ensureContext(fresh)
  if (op==='save' && !importing) {
    const before=context[schema(K)].body
    if (Object.keys(before).length===Object.keys(body).length &&
        Object.keys(before).every(k=>JSON.stringify(before[k])===JSON.stringify(body[k])))
      return {confirmed:true,unchanged:true,revision:old.rev,key:K,guard:receipt(),authority:false}
  }
  if (op === 'resumeCreate') {
    check(request.confirmEmpty === true && guard.empty === catalog.get(K)?.dir,'EMPTY_CONFIRMATION_REQUIRED')
    check(await emptyHistory(fresh) === guard.empty,'STALE_RECOVERY')
    catalog = fresh
  } else if (!old) {
    if(tree&&fresh.tree){
      let parent=folder
      for(const name of tree.path(K)){
        if(!fresh.tree.has(name)){
          const made=await provisionBucket(io,parent,name)
          check(id(made),'UNCONFIRMED_BUCKET')
          fresh=await index()
          ensureContext(fresh)
          check(fresh.tree?.get(name)===made,'UNCONFIRMED_BUCKET')
        }
        parent=fresh.tree.get(name)
      }
    }else if (leaf && fresh.split && !location(fresh)) {
      const newBucket = await provisionBucket(io,folder,bucket(K))
      check(id(newBucket),'UNCONFIRMED_BUCKET')
      fresh = await index()
      ensureContext(fresh)
      check(id(location(fresh)),'UNCONFIRMED_BUCKET')
    }
    check(!fresh.has(K) && (op !== 'init' || fresh.size === 0),'CONFLICT')
    const newDir = await io.mkdir(location(fresh),archive(K))
    check(id(newDir),'UNCONFIRMED_FOLDER')
    const after = await index()
    ensureContext(after)
    check(after.get(K)?.dir === newDir && after.get(K).parent === location(fresh) &&
          after.get(K).heads.length === 0,'CONFLICT')
    catalog = after
    if (op === 'init') agent = newDir
  }
  const dir = catalog.get(K).dir
  const rev = old ? old.rev+1 : 1
  const pendingIntent=grouped && pass.resume && task && catalog.split &&
    await memory().pending(task,rev)
  const at=importing?pass.revision.at:pendingIntent?.at??new Date().toISOString()
  let observedAt
  if(importing) observedAt=pass.revision.observedAt
  else if(task && body.failure && body.correction) {
    const prior=context.task?.body
    if (restored) observedAt=observation(restored)
    else if (!prior) observedAt=at
    else if (body.goal!==prior.goal || body.failure!==prior.failure)
      observedAt=data.failure && data.correction && body.correction!==prior.correction ? at : null
    else if (body.correction!==prior.correction) observedAt=at
    else observedAt=observation(context.task)
  }
  const raw = JSON.stringify({version:catalog.split ? SPLIT_FORMAT : LEGACY,folder,agent,dir,key:K,rev,previous:old,
    at,observedAt,body})
  const hash = await io.sha256(raw)
  check(digest(hash),'BAD_HASH')
  // Durable intent precedes the source. Even a crash after upload leaves a visible gap.
  if(pendingIntent) {
    check(hash===pendingIntent.hash,'RESUME_MISMATCH')
    ensureContext(await index())
  }else if (task && catalog.split) await memory().intent(task,rev,hash,grouped?at:undefined)
  const file = await io.upload(location(catalog),title(K,rev,hash),raw)
  check(id(file),'UNCONFIRMED_UPLOAD')
  return finish(old,{id:file,hash,rev},dir,raw)
}

if (typeof module !== 'undefined') module.exports = cca
