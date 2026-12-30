// A read-only starting point for the portable runtime. No automatic init,
// repair or first-item selection. Do not expose folder IDs or guards here.
function makeStart(connect){
  'use strict'
  return async function start(tools,target,focus,question,options){
    const capabilities=connect.capabilities(tools)
    const base={authority:false,capabilities}
    if(!capabilities.read)return {...base,state:'unavailable',verified:false}
    if(target===undefined)return {...base,state:'choose-folder',verified:false}
    // Never forward write capabilities from startup options.
    const read=connect(tools,target,{locations:options?.locations,discover:options?.discover,reuseRecords:options?.reuseRecords})
    const select=async(focus,question)=>{
      const ask=connect.workspace(read,focus)
      const view=question===undefined
        ?await ask('Show the current work without executing it.','json')
        :await ask(question)
      return {...base,state:'ready',verified:'selected-records',task:view.task,
        status:view.state,next:view.next,ask,locations:read.locations,clearRecords:read.clearRecords,...(question===undefined?{}:{turn:view})}
    }
    if(focus!==undefined)return select(focus,question)
    let root
    try{root=await read({op:'boot',probeEmpty:true})}
    catch(error){
      if(error.message==='PROFILE_REQUIRED')throw Error('REVIEW_EXISTING_FOLDER')
      throw error
    }
    if(root.empty)return {...base,state:'empty',verified:'empty-listing'}
    return {...base,state:'choose-project',verified:'profile',name:root.profile.name,
      projects:root.projects,layout:root.layout,select,clearRecords:read.clearRecords}
  }
}
if(typeof module!=='undefined')module.exports=makeStart
