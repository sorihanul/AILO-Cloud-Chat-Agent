// One immutable set per logical archive digest. The completion file is last.
// Fragments are plain JSON arrays. No untrusted filename selects a Drive ID.
function manageBackups(tools,source,receipts,backups,read,vault,proofs){
  const valid=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)
  async function directory(v){
    const rows=await v.list(),sets=new Map()
    for(const [name,id] of rows){
      const m=/^CCA\.backup\.([a-f0-9]{64})\.(0|[1-9]\d{0,8})\.([a-f0-9]{64})\.json$/.exec(name)
      v.check(m,'BAD_BACKUP_FILE')
      const [,digest,position,hash]=m
      if(!sets.has(digest))sets.set(digest,new Map())
      const files=sets.get(digest)
      v.check(!files.has(+position),'BACKUP_FORK')
      files.set(+position,{name,id,hash})
    }
    return sets
  }
  async function listBackups(){
    const sets=await directory(vault('backup'))
    return {authority:false,verified:false,sets:Array.from(sets,([digest,files])=>
      ({digest,parts:files.size-Number(files.has(0)),marker:files.has(0)}))}
  }
  async function open(digest){
    const v=vault('backup')
    v.check(valid(digest),'TRUSTED_DIGEST_REQUIRED')
    const files=(await directory(v)).get(digest)
    v.check(files?.has(0),'INCOMPLETE_BACKUP')
    async function fetchPart(i){
      const row=files.get(i)
      v.check(row,'INCOMPLETE_BACKUP')
      return JSON.parse(await v.get(row.name,row.id,row.hash))
    }
    const head=await fetchPart(0)
    v.check(head?.format==='cca-set/1'&&head.digest===digest&&valid(head.source)&&
      head.parts===files.size-1&&head.parts>0,'INCOMPLETE_BACKUP')
    const archive={format:'cca-archive/1',source:head.source,entries:[]}
    let sum=await v.hash(archive.format+'|'+head.source)
    for(let i=1;i<=head.parts;i++){
      const entries=await fetchPart(i)
      v.check(Array.isArray(entries)&&entries.length,'BAD_BACKUP_FILE')
      for(const rec of entries){
        sum=await v.hash(sum+'|'+JSON.stringify(rec))
        archive.entries.push(rec)
      }
    }
    v.check(sum===digest&&archive.entries.length===head.revisions&&
      archive.source===await v.hash(archive.format+'|'+source),'BACKUP_MISMATCH')
    const end=(await directory(v)).get(digest)
    v.check(end?.size===files.size&&[...files].every(([i,f])=>end.get(i)?.id===f.id&&end.get(i)?.hash===f.hash),'BACKUP_CHANGED')
    return {archive,parts:head.parts}
  }
  async function inspectBackup(digest){
    const {archive,parts}=await open(digest)
    return {authority:false,verified:true,digest,parts,revisions:archive.entries.length}
  }
  async function storeBackup({approved,pin}={}){
    const v=vault('backup')
    v.check(approved===true&&valid(pin),'APPROVAL_REQUIRED')
    const anchor=await proofs.receipt(pin)
    const snap=await read({op:'backup'})
    v.check(snap.digest===anchor.digest&&snap.archive.source===anchor.source,'SOURCE_CHANGED')
    const {archive,digest,revisions}=snap
    const files=(await directory(v)).get(digest)||new Map()
    let written=0,reused=0
    async function part(i,raw){
      const hash=await v.hash(raw),name=v.tag+digest+'.'+i+'.'+hash+'.json'
      const prior=files.get(i)
      if(prior){
        v.check(name===prior.name&&await v.get(name,prior.id,hash)===raw,'BACKUP_FORK')
        reused++
      }else{
        v.check(!files.has(0),'INCOMPLETE_BACKUP')
        await v.put(name,raw,hash)
        written++
      }
    }
    let parts=0,chunk=[]
    for(const e of archive.entries){
      if(chunk.length&&JSON.stringify([...chunk,e]).length>5200){
        await part(++parts,JSON.stringify(chunk))
        chunk=[]
      }
      chunk.push(e)
    }
    await part(++parts,JSON.stringify(chunk))
    v.check([...files.keys()].every(i=>i<=parts),'BACKUP_FORK')
    await proofs.receipt(pin)
    await part(0,JSON.stringify({format:'cca-set/1',source:archive.source,digest,revisions,parts}))
    const proof=await inspectBackup(digest)
    return {...proof,confirmed:true,written,reused}
  }
  async function restore({digest,destination,confirmFolder,approved,resume=false,targetLayout}={}){
    const v=vault('backup')
    v.check(approved===true&&typeof destination==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(destination)&&
      destination===confirmFolder&&!['root',source,receipts,backups].includes(destination)&&
      typeof resume==='boolean','DESTINATION_APPROVAL_REQUIRED')
    const {archive}=await open(digest)
    const writer=connectCloudAgent(tools,destination,{write:true})
    return writer({op:'restoreBackup',archive,expectedDigest:digest,allowWrite:true,confirmFolder,resume,...targetLayout!==undefined?{targetLayout}:{}})
  }
  async function recoveryCard(digest){
    await inspectBackup(digest)
    return {format:'cca-recovery/1',source,backups,digest}
  }
  return {storeBackup,inspectBackup,listBackups,restore,recoveryCard}
}
