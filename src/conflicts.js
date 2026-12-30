// Only the host sees the review. The caller must resubmit the original request.
// The token binds the folder, proposal and observed heads. It grants no authority.
function makeConflicts(tools,folder,read){
  const hash=ccaDrive(tools).sha256
  function check(ok,msg='BAD_RESOLUTION'){if(!ok)throw Error(msg)}
  function copy(x){return JSON.parse(JSON.stringify(x))}
  function args(input){
    const q=copy(input)
    check(q&&typeof q==='object'&&Object.keys(q).every(k=>['project','task','guard','data','unset'].includes(k)))
    const {agent,project,profile,task}=q.guard||{}
    return {project:q.project,task:q.task,guard:{agent,profile,project,task},data:q.data??{},...q.unset!==undefined?{unset:q.unset}:{}}
  }
  async function reviewConflict(input){
    const q=args(input)
    const v=await read({op:'reconcile',...q})
    const heads=v.variants?v.variants.map(x=>x.hash).sort():[v.observedHash]
    const token=await hash(JSON.stringify(['review/1',folder,q,v.state,heads]))
    if(v.variants)return {...v,token}
    const cell=(body,k)=>Object.hasOwn(body,k)?{value:body[k]}:{absent:true}
    const fields=[...new Set([...v.changed,...Object.keys(q.data),...(q.unset||[])])].map(k=>({
      field:k,base:cell(v.base,k),latest:cell(v.latest,k),proposed:cell(v.proposed,k),
      kind:v.conflicting.includes(k)?'choose':v.applied.includes(k)?'same':v.changed.includes(k)?'other':'proposed'
    }))
    return {state:v.state,token,fields,observedHash:v.observedHash,authority:false}
  }
  async function resolveConflict(input,decision={}){
    const q=args(input)
    const {approved,token,choices={},variant,newTask}=copy(decision)
    check(approved===true&&typeof token==='string','APPROVAL_REQUIRED')
    const view=await reviewConflict(q)
    check(view.token===token,'STALE_REVIEW')
    check(choices&&typeof choices==='object'&&!Array.isArray(choices))
    const target={project:q.project,task:q.task}
    const guard={...q.guard}
    let op='save',data={},unset=[]
    if(view.variants){
      check(view.state==='fork'&&Object.keys(choices).length===0&&typeof newTask==='string'&&
        newTask!==q.task&&typeof variant==='string')
      const chosen=view.variants.find(x=>x.hash===variant&&x.parent===q.guard.task)
      check(chosen)
      op='create';target.task=newTask;data=chosen.body;delete guard.task
    }else{
      check(!variant&&!newTask)
      const conflicts=view.fields.filter(f=>f.kind==='choose')
      check(Object.keys(choices).length===conflicts.length&&conflicts.every(f=>
        Object.hasOwn(choices,f.field)&&['latest','proposed'].includes(choices[f.field])),'CHOICE_REQUIRED')
      for(const f of view.fields){
        if(f.kind==='proposed'||(f.kind==='choose'&&choices[f.field]==='proposed')){
          if(f.proposed.absent)unset.push(f.field)
          else data[f.field]=f.proposed.value
        }
      }
      if(['open','active'].includes(data.status) && !Object.hasOwn(data,'next')){
        const next=view.fields.find(f=>f.field==='next')
        if(next?.kind==='same'||(next?.kind==='choose'&&choices.next==='latest'))
          data.next=next.latest.value
      }
      guard.task=view.observedHash
      if(!Object.keys(data).length&&!unset.length)return {authority:false,written:false,state:'unchanged'}
    }
    const write=connectCloudAgent(tools,folder,{write:true})
    const result=await write({op,...target,guard,data,...unset.length?{unset}:{},allowWrite:true})
    const saved=await read({op:'boot',...target,guard:result.guard})
    check(saved.guard.task===result.guard.task&&Object.keys(data).every(k=>
      JSON.stringify(saved.task[k])===JSON.stringify(data[k]))&&unset.every(k=>!Object.hasOwn(saved.task,k)),'UNCONFIRMED_RESOLUTION')
    return {authority:false,written:true,state:op==='save'?'saved':'copied',...target,guard:saved.guard}
  }
  return {reviewConflict,resolveConflict}
}
