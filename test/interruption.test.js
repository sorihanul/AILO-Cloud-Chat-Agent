'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,err,mock,project,s,c}=require('./survival-lab')
const bundle=require('../cloud-agent-portable')
async function probe(layout,at=-1,when='pre',direct=false){
 const {io,folder,q,intact,read,write:lowLevel}=await fixture(layout)

 const api=mock(io)
 const write=x=>bundle(api,folder,{write:true})({...x,allowWrite:true})
 const through=direct?lowLevel:write
 const trace=[],orig={}
 let down=false
 for(const k of ['upload','move','mkdir','list','read','meta']){
  orig[k]=io[k];io[k]=function(...args){
    if(down)throw Error('OUTAGE')
    const match=trace.length===at
    const name=k==='upload'?args[1]:k==='move'?io.files.get(args[0])?.title:''
    trace.push(k+(name?' '+name.slice(0,26):''))
    if(match&&when==='pre'){down=true;throw Error('OUTAGE')}
    const v=orig[k].apply(io,args)
    if(match){down=true;throw Error('OUTAGE')}
    return v
  }
 }
 const out=await err(through(q))
 Object.assign(io,orig)
 if(at>=0)assert.equal(down,true)
 if(at<0){assert.equal(out.confirmed,true);return trace}
 const initial=await err(read({op:'resume',...c,format:'json'}))
 let selected=typeof initial==='string'?initial:initial.candidate
 if(initial?.candidate)assert.equal(initial.modelInput.memory.conversation.note,initial.candidate+' note')
 await read({op:'audit'})
 const repairs=[]
 for(const where of [s,c]){
   const b=await err(read({op:'boot',...where}))
   if(b==='CONFLICT'){
    const plan=await read({op:'recovery',...where})
    assert.equal(plan.action,'repair')
    assert.equal(plan.from,1);assert.equal(plan.to,2)
    if(where===s){assert.equal(plan.proposed.next,'new');assert.equal(plan.guard.task,q.guard.task)}
    else {assert.equal(plan.proposed.note,'new note');assert.equal(plan.guard.conversation,q.guard.conversation)}
    await write({op:'repair',...where,guard:plan.guard})
    repairs.push(where===s?'task':'thread')
   }
 }
 const ok=await err(write({...q,resume:true}))
 const latest=await err(read({op:'resume',...c,format:'json'}))
 const audit=await read({op:'audit'})
 const old=await err(read({op:'inspect',...s,revision:1}))
 const oldC=await err(read({op:'inspect',...c,revision:1}))
 const sibling=await err(read({op:'boot',project,task:'item1'}))
 const browse=layout==='flat'?null:await err(read({op:'browse',project}))
 const success=ok.confirmed && latest.candidate==='new'&&latest.modelInput.memory.conversation.note==='new note'&&latest.modelInput.memory.task.rev===2&&latest.modelInput.memory.conversation.rev===2&&old.historicalHash===q.guard.task&&oldC.historicalHash===q.guard.conversation&&intact()&&sibling.task.next==='untouched'&&!audit.problems.length
 return {selected,repairs:repairs.join('')||'none',ok:!!success,kept:intact(),partial:browse?.partial||false,problem:typeof ok==='string'?ok:ok.stopped?.code,first:out.confirmed,at,when,k:trace[at]}
}

for(const layout of ['partitioned','flat','tree'])for(const direct of [false,true]){
 test(layout+' interrupted writes and lost replies, '+(direct?'synchronous adapter':'portable adapter'),async()=>{
   const trace=await probe(layout,-1,'pre',direct)
   let total=0
   for(const i of trace.keys()){
     const modes=/^(upload|move|mkdir)/.test(trace[i])?['pre','post']:['pre']
     for(const mode of modes){
       const row=await probe(layout,i,mode,direct)
       assert.equal(row.ok,true,JSON.stringify(row))
       assert.equal(row.partial,false)
       assert.ok(['new','old','CONFLICT','STALE_CONTEXT'].includes(row.selected))
       total++
     }
   }
   assert.equal(total,layout==='partitioned'?62:layout==='flat'?40:92)
   await new Promise(resolve=>setImmediate(resolve))
 })
}
