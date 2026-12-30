// Bind one reviewed connector and a single Drive folder for this caller.
function connectCloudAgent(tools, target, options) {
  'use strict'
  const url = typeof target === 'string' &&
    /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{1,200})\/?(?:\?[^#\s]*)?$/.exec(target)
  // The portable JS host need not supply URL or URLSearchParams.
  const open = typeof target === 'string' &&
    /^https:\/\/drive\.google\.com\/open\?([^#\s]+)$/.exec(target)
  let folder = url ? url[1] : target
  if (open) {
    const params = open[1].split('&')
    if (params.some(x=>!/^[a-zA-Z0-9_-]+=/.test(x))) throw Error('BAD_TARGET')
    const ids = params.filter(x=>x.startsWith('id='))
    if (ids.length !== 1) throw Error('BAD_TARGET')
    folder = ids[0].slice(3)
  }
  if (typeof folder !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(folder) || folder === 'root')
    throw new Error('BAD_TARGET')
  if(typeof CCA_READER!=='undefined' && CCA_READER && options?.write)throw Error('READER_ONLY')
  const io = ccaDrive(tools,{write:options?.write === true})
  // Keep only verified, immutable index payloads on this reader.
  // Source tasks, guard values and locations are never inferred from these bytes.
  if(!io.writable){
    io.indexPages=new Map()
    if(options?.reuseRecords!==false)io.resumeRecords=new Map()
  }
  // Only copy a scope, never accept operation/write flags from a focus option.
  let focus
  if(options?.focus!==undefined){
    const f=options.focus,key=/^[A-Za-z0-9가-힣_-]{1,40}$/
    if(!f || typeof f.project!=='string' || !key.test(f.project) ||
       (f.thread===undefined)===(f.task===undefined) ||
       typeof (f.thread??f.task)!=='string'||!key.test(f.thread??f.task) ||
       Object.keys(f).some(k=>!['project','thread','task'].includes(k))) throw Error('BAD_FOCUS')
    if(options?.workProject!==undefined || options?.checks!==undefined ||
       options?.respond!==undefined || options?.memory!==undefined) throw Error('MIXED_MODES')
    focus={...f}
  }
  const extended=typeof prepareWork==='function'
  if(!extended && (options?.workProject!==undefined || options?.checks!==undefined ||
      options?.respond!==undefined || options?.memory!==undefined)) throw Error('EXTENSION_REQUIRED')
  // At most one advisory address per partition. No note, task name or body.
  const locations=new Map(),lookup=io.locate
  const remember=h=>{
    if(h && h.version===1 && h.folder===folder && typeof h.bucket==='string' &&
       /^CCA2[.]tasks[.][01][a-f0-9]{2}$/.test(h.bucket) && typeof h.parent==='string' &&
       /^[A-Za-z0-9_-]{1,200}$/.test(h.parent) && ![folder,'root'].includes(h.parent))
      locations.set(h.bucket,{version:1,folder,bucket:h.bucket,parent:h.parent})
  }
  if(options?.locations!==undefined){
    if(!Array.isArray(options.locations)||options.locations.length>512) throw Error('BAD_LOCATIONS')
    for(const h of options.locations) remember(h)
  }
  remember(options?.location)
  io.locate=(root,bucket)=>root===folder?
    locations.get(bucket)??(options?.discover===false?undefined:lookup(root,bucket)):undefined
  // On explicit project discovery retain only unambiguous partition addresses.
  if(!io.writable)io.seed=(bucket,parent)=>remember({version:1,folder,bucket,parent})
  io.forget=bucket=>locations.delete(bucket)
  const workProject=options?.workProject
  if(workProject!==undefined && (typeof workProject!=='string'||!/^[A-Za-z0-9가-힣_-]{1,40}$/.test(workProject)))
    throw Error('BAD_WORK_PROJECT')
  const memory=options?.memory
  if(memory!==undefined && typeof memory!=='boolean') throw Error('BAD_MEMORY_OPTION')
  const respond=options?.respond
  if (respond!==undefined && typeof respond!=='function') throw Error('BAD_RESPONDER')
  const checks=options?.checks
  let checklist
  if(extended && checks!==undefined) {
    if(respond || typeof checks?.select!=='function' || !Array.isArray(checks.labels) ||
       checks.labels.length<2 || checks.labels.length>32 ||
       new Set(checks.labels).size!==checks.labels.length ||
       [...checks.labels].some(x=>typeof x!=='string'||!x.trim()||x.length>160))
      throw Error('BAD_CHECKLIST')
    checklist={labels:[...checks.labels],select:checks.select}
  }
  async function request(input = {op:'boot'}) {
    if(typeof input==='string'){
      if(focus) input={...focus,op:'resume',text:input}
      else if(extended) input={op:'work',text:input}
      else return {state:'select',reason:'target-required',authority:false,modelInput:{request:input}}
    }
    if (!input || Object.getPrototypeOf(input) !== Object.prototype || Object.hasOwn(input,'folder'))
      throw new Error('BOUND_TARGET_REQUIRED')
    // Snapshot arguments before the first Drive await, even for in-process callers.
    const copy = JSON.parse(JSON.stringify(input,(_,value)=>{
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol')
        throw new Error('JSON_REQUIRED')
      return value
    }))
    if (copy.op === 'init' && copy.layout === undefined) copy.layout = 'partitioned'
    if(extended && copy.op==='work') {
      if(memory===false) copy.memory=false
      if(workProject!==undefined) {
        if(copy.project!==undefined && copy.project!==workProject) throw Error('BOUND_WORK_PROJECT')
        copy.project=workProject
      }
    }
    const result=await cca({...copy,folder},io)
    if(extended && copy.op==='work' && checklist) {
      const plan=await planChecks(result.modelInput,checklist)
      return {...result,plan}
    }
    if(extended && copy.op==='work' && respond) {
      // Do not pass Drive handles, file IDs or storage guards to the responder.
      const response=await respond(JSON.parse(JSON.stringify(result.modelInput)))
      return {...result,response}
    }
    if(copy.op==='resume' && copy.thread) remember(result.location)
    return result
  }
  request.locations=()=>Array.from(locations.values(),h=>({...h}))
  request.clearLocations=()=>locations.clear()
  request.clearRecords=()=>{if(io.resumeRecords)io.resumeRecords=new Map()}
  request.clearIndex=()=>io.indexPages?.clear()
  return request
}
