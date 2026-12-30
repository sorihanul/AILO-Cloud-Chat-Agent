'use strict'
const test=require('node:test')
const {lab}=require('./work-cases')
const assert=require('node:assert/strict')
const code=require('../cca')
async function probe(v,pos,order){
 const x=await lab([{goal:'a'},{goal:'b'}]),{project,folder,io}=x
 const items=[]
 for(const task of ['item0','item1'])items.push({task,data:{next:'new'},guard:(await x.run({op:'boot',project,task})).guard})
 const read=io.read.bind(io)
 let injected=false
 io.read=id=>{
   const here=io.files.get(id),s=read(id)
   if(!injected&&here.title.startsWith('CCA3.change.item1.2.')){
     const row=[...io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.sample.t.'+pos+'.2.'))
     const dir=io.files.get(row.parent_ids[0])
     injected=true
     if(v==='sibling'||v==='empty'||v==='other'){
       const spare=io.mkdir(folder,dir.title),late=order+'_test'
       io.children.get(folder).delete(spare);io.children.get(folder).add(late)
       const d=io.files.get(spare);io.files.delete(spare);io.files.set(late,{...d,id:late})
       if(v==='sibling')io.add(late,row.title,row.raw)
       if(v==='other'){
        const label='p.sample.t.'+pos
        let h=key=>{let n=2166136261;for(const c of key)n=Math.imul(n^c.charCodeAt(0),16777619);return n&511}
        for(let i=0;i<20000;i++)if(h('p.sample.t.z'+i)===h(label)){
          io.add(late,row.title.replace(label,'p.sample.t.z'+i),row.raw);break
        }
       }
     }
     if(v==='same')io.add(dir.id,row.title,row.raw)
   }
   return s
 }
 const r=await code({folder,project,op:'saveBatch',allowWrite:true,items},io)
 assert.ok(injected)
 let boot
 try{boot=(await code({folder,op:'boot',project,task:pos},io)).task.next}catch(e){boot=e.message}
 const want=['none','empty','other'].includes(v)
 assert.equal(boot==='new',want)
 assert.equal(r.confirmed,want)
 if(!want) assert.equal(r.stopped.stage,'verify')
}

for(const v of ['none','empty','other','same','sibling']){
  for(const pos of ['item0','item1'])for(const order of ['aa','zz']){
    test('final batch scan '+[v,pos,order].join(' '),()=>probe(v,pos,order))
  }
}
