// A linked save is an ordered pair of independent, guarded commits.
// A retry proves each observed successor against its archived predecessor.
function prepareSave(r,api){
  'use strict'
  const {check,slug,fields,digest,patch}=api
  const common=['op','folder','allowWrite','project','resume']
  const itemFields=['task','data','guard','thread','memo','unset']
  check(r.resume===undefined || typeof r.resume==='boolean','BAD_RESUME')
  const batch=r.op==='saveBatch'
  const items=batch?r.items:[r]
  if(batch) check(fields(r,common.concat('items')) && Array.isArray(items) &&
    items.length>0 && items.length<=8 && items.every(v=>fields(v,itemFields)),'BAD_BATCH')
  else check(fields(r,common.concat(itemFields)) && slug(r.thread),'BAD_LINK')
  const prefix='p.'+r.project+'.'
  const keys=[],pending=[]
  for(const item of items){
    check(item && typeof item==='object','BAD_ITEM')
    const {task,thread,guard,data,memo,unset}=item
    check(slug(task) && digest(guard?.task),'BAD_ITEM')
    const t=prefix+'t.'+task,c=thread && prefix+'c.'+thread
    keys.push(t)
    if(thread!==undefined){
      check(slug(thread) && digest(guard.conversation) &&
        (memo===undefined || fields(memo,['quote','origin','note','decision','open'])),'BAD_LINK')
      keys.push(c)
    }else check(memo===undefined,'BAD_LINK')
    pending.push({task,thread,t,c,guard,data,memo,unset})
  }
  check(new Set(keys).size===keys.length,'DUPLICATE_TARGET')
  return {keys,commit}
  async function commit({base,refs,records,previous,save,verify,refresh}){
    async function before(k,expected){
      const current=records.get(k)
      if(refs.get(k).hash===expected) return current.body
      check(r.resume && current.previous?.hash===expected,'STALE_CONTEXT')
      return (await previous(k,current.previous)).body
    }
    const matches=(k,expected)=>{
      const b=records.get(k).body
      check(Object.keys(b).length===Object.keys(expected).length &&
        Object.keys(b).every(f=>JSON.stringify(b[f])===JSON.stringify(expected[f])),'RESUME_MISMATCH')
    }
    for(const p of pending){
      const {task,t,c,guard:g,data,memo,unset}=p
      check(g.agent===base.agent,'WRONG_AGENT')
      check(g.project===base.project && g.profile===base.profile,'STALE_CONTEXT')
      const body=await before(t,g.task)
      const after=patch(t,body,data,unset)
      p.saved=refs.get(t).hash!==g.task
      if(p.saved) matches(t,after)
      if(c){
        const b=await before(c,g.conversation)
        check(b.target===task && b.profileHash===g.profile && b.projectHash===g.project &&
          b.taskHash===g.task,'STALE_LINK')
        const target=patch(c,b,{...memo,taskHash:refs.get(t).hash})
        p.pinned=refs.get(c).hash!==g.conversation
        if(p.pinned){
          matches(t,after)
          matches(c,target)
        }
      }
    }
    // Every selected pair has passed validation before the first write.
    const results=[]
    let stage,active
    try{
      for(const p of pending){
        const {task,t,c,thread,guard:g,data,memo,unset}=p
        const next=pending[results.length+1]
        const following=next && [next.t,next.c].filter(Boolean)
        const row={task,thread}
        results.push(row)
        active=task
        const prior=k=>({confirmed:true,reused:true,revision:refs.get(k).rev})
        const peer=key=>key?{key,ref:refs.get(key)}:undefined
        stage='task'
        if(p.saved){
          row.source=prior(t)
          row.source.guard={...base,task:refs.get(t).hash}
          stage='index'
          row.source.index=await refresh(task,row.source.guard)
        }else row.source=await save(t,{task,data,unset,guard:g},peer(c),c?[c,t]:following)
        row.guard=row.source.guard
        if(c){
          stage='conversation'
          row.link=p.pinned?prior(c):await save(c,{thread,
            data:{...memo,taskHash:refs.get(t).hash},guard:g},peer(t),following)
          row.guard={...row.guard,conversation:refs.get(c).hash}
        }
      }
      stage='verify'
      active=undefined
      await verify()
      return {confirmed:true,authority:false,results,...(batch?{}:{guard:results[0].guard})}
    }catch(err){
      const code=/^[A-Z][A-Z_]{1,49}$/.test(err?.message)?err.message:'INTERRUPTED'
      return {confirmed:false,authority:false,results,stopped:{task:active,stage,code}}
    }
  }
}
if (typeof module !== 'undefined') module.exports = prepareSave
