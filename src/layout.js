// Offline projection for a clean restore. No connector, bodies or guards.
function makeLayoutAdvisor(memoryBucket,treeLayout){
  'use strict'
  return function compareLayouts(keys,work,options={}){
    const ok=v=>{if(!v)throw Error('BAD_LAYOUT_ESTIMATE')}
    const fields=(v,n)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).every(k=>n.includes(k))
    const slug=v=>typeof v==='string'&&/^[A-Za-z0-9가-힣_-]{1,40}$/.test(v)
    const pos=v=>Number.isSafeInteger(v)&&v>0
    ok(Array.isArray(keys)&&keys.length&&Array.isArray(work)&&work.length&&fields(options,['pageSize','maxRows','prefer']))
    const {pageSize=1000,maxRows=Number.MAX_SAFE_INTEGER,prefer='balanced'}=options
    ok(pos(pageSize)&&pageSize<=1000&&pos(maxRows)&&['balanced','pages','rows'].includes(prefer))
    const set=new Set(keys)
    ok(set.has('profile'))
    for(const k of set){
      ok(typeof k==='string')
      if(k==='profile')continue
      const [p,j,t,n,...more]=k.split('.')
      ok(p==='p'&&slug(j)&&!more.length&&(t===undefined||(['c','t'].includes(t)&&slug(n)&&set.has('p.'+j))))
    }
    const cases=work.map(w=>{
      ok(fields(w,['project','task','thread','ticket','count'])&&slug(w.project)&&slug(w.task))
      const {thread,ticket=false,count=1}=w
      ok((thread===undefined||slug(thread))&&typeof ticket==='boolean'&&(!ticket||thread)&&pos(count))
      const project='p.'+w.project,task=project+'.t.'+w.task,conversation=thread&&project+'.c.'+thread
      ok(set.has(task)&&(!thread||set.has(conversation)))
      return {project,task,conversation,ticket,count}
    })
    function project(split){
      const route=k=>split?(k.split('.').length===4?[memoryBucket(k)]:[]):treeLayout.path(k)
      const size=new Map([['',0]])
      for(const k of set){
        let dir=''
        for(const name of route(k)){
          if(!size.has(name)){
            size.set(dir,size.get(dir)+1)
            size.set(name,0)
          }
          dir=name
        }
        size.set(dir,size.get(dir)+2)
      }
      const pages=n=>Math.max(1,Math.ceil(n/pageSize))
      let totalPages=0,totalRows=0,peakRows=0
      for(const {project,task,conversation,ticket,count} of cases){
        const passes=!conversation?[[project,task]]:ticket?[[project,task,conversation]]:
          [[conversation],split?[project,task]:[project,task,conversation]]
        let rows=0
        for(const pass of passes){
          const dirs=new Set(['',...pass.flatMap(route)])
          for(const d of dirs){
            const n=size.get(d)
            rows+=n
            totalPages+=count*pages(n)
          }
        }
        peakRows=Math.max(peakRows,rows)
        totalRows+=count*rows
      }
      ok(pos(totalRows)&&pos(totalPages))
      return {pages:totalPages,rows:totalRows,peakRows,extraFolders:size.size-1,
        catalogPages:[...size.values()].reduce((s,n)=>s+pages(n),0),fits:peakRows<=maxRows}
    }
    const partitioned=project(true),tree=project(false)
    const dominates=(a,b)=>a.pages<=b.pages&&a.rows<=b.rows&&a.extraFolders<=b.extraFolders&&
      (a.pages<b.pages||a.rows<b.rows||a.extraFolders<b.extraFolders)
    let choice=null,reason='tradeoff'
    if(!partitioned.fits&&!tree.fits)reason='neither-fits'
    else if(partitioned.fits!==tree.fits){choice=tree.fits?'tree':'partitioned';reason='row-limit'}
    else if(prefer!=='balanced'&&partitioned[prefer]!==tree[prefer]){
      choice=partitioned[prefer]<tree[prefer]?'partitioned':'tree';reason=prefer
    }else if(dominates(partitioned,tree)||dominates(tree,partitioned)){
      choice=dominates(tree,partitioned)?'tree':'partitioned';reason='dominance'
    }
    return {authority:false,scope:'list-pages-only',keys:set.size,partitioned,tree,choice,reason}
  }
}
if(typeof module!=='undefined')module.exports=makeLayoutAdvisor
