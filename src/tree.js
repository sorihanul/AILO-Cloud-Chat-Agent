// A separate on-disk layout. A path chooses which complete child lists to
// read, never a winning file. The record, permission and link checks are shared.
const treeLayout=(()=>{
  const marker='CCA4.history.profile'
  function path(key){
    if(key==='profile')return []
    // Separate conversation routes; 64 project slots and 8192 task slots.
    let h=2166136261
    for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619)
    h^=h>>>16
    const x=(h&15).toString(16),y=x+((h>>>4)&15).toString(16)
    if(key.split('.')[2]==='c')return ['CCA4.c.'+x,'CCA4.b.'+y]
    const g='CCA4.g.'+x
    return key.split('.').length===2?[g,'CCA4.p.'+x+((h>>>4)&3)]:
      [g,'CCA4.d.'+y,'CCA4.t.'+y+((h>>>8)&31).toString(16).padStart(2,'0')]
  }
  async function scan({folder,roots,map,ids,full,projects,keys,check,id,privateItem,eachFile,collect,FOLDER,route,link,pinned,restoring}){
    check(!route,'STALE_CONTEXT')
    const wanted=new Set(keys.filter(Boolean).flatMap(path))
    const nodes=map.tree=new Map()
    map.split=true
    function directory(m,parent){
      check(id(m?.id)&&!ids.has(m.id),'DUPLICATE_OR_BAD_FILE')
      ids.add(m.id)
      privateItem(m,m.id,parent,FOLDER,true)
      check(m.can_list_children!==false,'NO_LIST_ACCESS')
      check(!nodes.has(m.title),'DUPLICATE_BRANCH')
      nodes.set(m.title,m.id)
    }
    // A linked read has at most three independent paths after the root.
    // Finish each parent's pages before dispatching any child. Commit sibling
    // results in directory order, even when transport completion is reversed.
    const parallel=restoring||((link||pinned)&&!projects&&!full)
    const pending=[]
    const readAll=async (parent,visit)=>{
      if(parallel){pending.push({parent,visit});return}
      const files=[]
      await eachFile(parent,m=>files.push(m))
      for(const f of files)await visit(f)
    }
    const leaf=async (m,parent)=>{
      directory(m,parent)
      if(full||wanted.has(m.title)||(projects&&m.title.startsWith('CCA4.p.')))
        await (parallel?readAll:eachFile)(m.id,collect(m.id,m.title))
    }
    for(const m of roots){
      const name=m?.title
      if(name===marker||name?.startsWith('CCA1.live.profile.')){
        collect(folder)(name===marker?{...m,title:'CCA1.history.profile'}:m)
        continue
      }
      if(/^CCA4\.c\.[a-f0-9]$/.test(name)){
        directory(m,folder)
        if(full||wanted.has(name))await readAll(m.id,async c=>{
          check(/^CCA4\.b\.[a-f0-9]{2}$/.test(c?.title)&&c.title[7]===name[7],'WRONG_BRANCH')
          await leaf(c,m.id)
        })
        continue
      }
      check(/^CCA4\.g\.[a-f0-9]$/.test(name),'WRONG_BRANCH')
      directory(m,folder)
      if(!full&&!projects&&!wanted.has(name))continue
      await readAll(m.id,async b=>{
        const n=b?.title
        check(typeof n==='string'&&n[7]===name[7],'WRONG_BRANCH')
        if(/^CCA4\.p\.[a-f0-9][0-3]$/.test(n))return leaf(b,m.id)
        check(/^CCA4\.d\.[a-f0-9]{2}$/.test(n),'WRONG_BRANCH')
        directory(b,m.id)
        if(full||wanted.has(n))await readAll(b.id,async t=>{
          check(/^CCA4\.t\.[a-f0-9]{2}[01][a-f0-9]$/.test(t?.title)&&
            t.title.slice(7,9)===n.slice(7),'WRONG_BRANCH')
          await leaf(t,b.id)
        })
      })
    }
    // Full backups can visit thousands of leaves. Do not repeatedly shift
    // the queue, or retain processed closures for the entire walk.
    for(let pos=0;pos<pending.length;){
      const batch=pending.slice(pos,pos+3)
      for(let i=0;i<batch.length;i++)pending[pos++]=null
      const rows=await Promise.allSettled(batch.map(async ({parent})=>{
        const files=[]
        await eachFile(parent,m=>files.push(m))
        return files
      }))
      for(const item of rows)if(item.status==='rejected')throw item.reason
      for(const [i,item] of rows.entries())for(const f of item.value)await batch[i].visit(f)
    }
    if(link){
      check(!map.conflicts.has(link.key),'BUCKET_KEY_CONFLICT')
      const r=map.get(link.key)
      check(r?.heads.length===1&&r.dir===link.dir&&r.parent===link.parent&&r.heads[0].id===link.ref.id&&
        r.heads[0].hash===link.ref.hash&&r.heads[0].rev===link.ref.rev,'STALE_CONTEXT')
    }
    return map
  }
  // One transient routing hint belongs to one private read cache. It never
  // supplies authority, a task choice, or an exported address. An authoritative
  // scan must still prove the full chain and compare the conversation head.
  function preview(records,folder,key){
    const h=records?.treeHint
    if(!h||h.folder!==folder||h.key!==key||records.get(h.ref.id)?.hash!==h.ref.hash)return
    const map=new Map()
    map.set(key,{parent:h.parent,dir:h.dir,heads:[h.ref]})
    map.set('profile',{dir:h.agent,heads:[{hash:h.profile}]})
    map.tree=map.direct=map.split=map.preview=true
    map.diagnostics=[]
    map.conflicts=new Set()
    return map
  }
  async function pinned(r,io,run,kind,{check,slug,digest,fields}){
    const {folder,project,thread,pin:t}=r
    const names=['profile','project','task','conversation']
    check(r.guard===undefined&&r.location===undefined&&fields(t,['protocol','project','thread','task','state','versions'])&&
      t.protocol==='cca-handoff/1'&&t.project===project&&t.thread===thread&&slug(t.task)&&
      fields(t.versions,names)&&names.every(k=>digest(t.versions[k])),'INVALID_TICKET')
    const pin={key:'p.'+project+'.c.'+thread,versions:t.versions}
    const x=await run({op:'boot',folder,project,task:t.task},io,{kind,pin})
    const b=x.conversation,g=x.guard
    check(b.target===t.task&&b.profileHash===g.profile&&b.projectHash===g.project&&b.taskHash===g.task,'STALE_CONTEXT')
    const s=x.task.status
    check(t.state===(s==='open'||s==='active'?'open':s==='blocked'?'blocked':'closed'),'HANDOFF_CHANGED')
    return x
  }
  return {marker,path,scan,preview,pinned}
})()
if(typeof module!=='undefined')module.exports=treeLayout
