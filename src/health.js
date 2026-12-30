// Read-only. A complete scan can verify only the history still present.
async function healthScan({level},{io,catalog,check,read,privateItem,archive,one,same,index,eachFile,FOLDER,schema}){
  check(['current','history'].includes(level),'BAD_LEVEL')
  const problems=[],warnings=[],links=[],seen=new Map(),live=new Map()
  let checked=0
  const add=(key,code,revision)=>problems.push({key,code,revision})
  if(!catalog.has('profile'))add('profile','NO_PROFILE')
  for(const [key,row] of catalog){
    let ref,first=true
    try{
      check(!catalog.conflicts.has(key),'BUCKET_KEY_CONFLICT')
      const parent=key.split('.').slice(0,2).join('.')
      if(['task','conversation'].includes(schema(key)))check(catalog.has(parent),'NO_PROJECT')
      ref=one(catalog,key)
      const dir=await io.meta(row.dir)
      privateItem(dir,row.dir,row.parent,FOLDER)
      check(dir.title===archive(key),'WRONG_HISTORY')
      const files=new Set()
      if(level==='history')await eachFile(row.dir,f=>{
        if(schema(key)==='project'&&f.title?.startsWith('CCA3.'))return
        check(!files.has(f.id),'DUPLICATE_HISTORY')
        files.add(f.id)
      })
      do{
        if(!first)check(files.delete(ref.id),'ARCHIVE_MISSING')
        const v=await read(key,ref,!first)
        checked++
        seen.set(ref.hash,key)
        if(first)live.set(key,ref.hash)
        if(schema(key)==='conversation'){
          const {profileHash,projectHash,taskHash,target}=v.body
          links.push({key,first,rev:ref.rev,refs:[['profile',profileHash],[parent,projectHash],[parent+'.t.'+target,taskHash]]})
        }
        first=false
        ref=v.previous
      }while(ref&&level==='history')
      check(!files.size,'UNLINKED_HISTORY')
    }catch(e){
      const code=/^[A-Z_]{2,60}$/.test(e?.message)?e.message:'READ_FAILED'
      add(key,code,ref?.rev)
    }
  }
  for(const {key,first,rev,refs} of links){
    if(level==='history'&&refs.some(([k,h])=>seen.get(h)!==k))add(key,'REFERENCE_UNVERIFIED',rev)
    if(first&&refs.some(([k,h])=>live.get(k)!==h))warnings.push({key,code:'STALE_CONTEXT',revision:rev})
  }
  const end=await index(true)
  const changed=end.size!==catalog.size||end.split!==catalog.split||end.conflicts.size||
    [...catalog].some(([k,r])=>{
      const n=end.get(k)
      return !n||r.dir!==n.dir||r.parent!==n.parent||r.heads.length!==n.heads.length||
        r.heads.some(h=>!n.heads.some(v=>same(h,v)))
    })
  if(changed)add(null,'RECHECK_REQUIRED')
  if(end.diagnostics.length)warnings.push({code:'DUPLICATE_BUCKET',count:end.diagnostics.length})
  return {level,authority:false,state:problems.length?'blocked':warnings.length?'review':'ok',
    records:catalog.size,checked,problems,warnings}
}
if(typeof module!=='undefined')module.exports=healthScan
