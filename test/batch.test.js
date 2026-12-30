'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const {lab}=require('./work-cases')
const project='sample',thread='log',task='item0'
async function batch(n=3,layout='partitioned'){
  const x=await lab(Array.from({length:n},(_,i)=>({goal:'g'+i,next:'old',status:'active',evidence:['first'+i]})),project,layout)
  const items=[]
  for(let i=0;i<n;i++){
    const name='item'+i,t=await x.run({op:'boot',project,task:name})
    const item={task:name,data:{next:'new'+i},guard:t.guard}
    if(!i){
      const link=await x.write({op:'pin',project,task:name,thread,guard:t.guard,data:{quote:'actual'}})
      Object.assign(item,{thread,guard:link.guard,memo:{note:'later'}})
    }
    items.push(item)
  }
  return {...x,q:{op:'saveBatch',project,items},items}
}
for(const layout of ['flat','partitioned']) test('selective batch preserves unselected work in '+layout,async()=>{
  const x=await batch(3,layout)
  x.io.pageSize=2
  x.io.stats.reads=[]
  const q={...x.q,items:x.items.slice(0,2)}
  const result=await x.write(q)
  assert.equal(result.confirmed,true)
  assert.equal(result.authority,false)
  assert.equal(result.guard,undefined)
  assert.deepEqual(result.results.map(r=>r.task),[task,'item1'])
  assert.ok(x.io.stats.reads.every(id=>!x.io.files.get(id).title.includes('.item2.')))
  const b=await x.run({op:'boot',project,task:'item2'})
  assert.deepEqual(b.guard,x.items[2].guard)
  const n=x.io.counter
  assert.equal((await x.write({...q,resume:true})).confirmed,true)
  assert.equal(n,x.io.counter)
})
test('batch validates late entries, distinct keys, bounds and all guards before mutation',async()=>{
  const x=await batch(9)
  const [a,b,c]=x.items,n=x.io.counter
  for(const items of [[],{},x.items,[a,a],[a,{...a,task:b.task}],[a,{...b,data:{status:'lost'}}],
    [a,{...b,guard:c.guard}],[a,{...b,unset:['next']}],[a,{...b,guard:null}],[a,{...b,project:'elsewhere'}],
    [a,{...b,memo:{note:'no thread'}}],[a,{...b,data:{goal:''}}],[a,null],[a,{...b,data:{private:'no'}}]]){
    await assert.rejects(x.write({...x.q,items}))
  }
  assert.equal(x.io.counter,n)
  const result=await x.write({...x.q,items:x.items.slice(0,8)})
  assert.equal(result.confirmed,true)
  assert.equal(result.results.length,8)
})
test('a conflicting writer between selected tasks stops later writes',async()=>{
  const x=await batch(),move=x.io.move.bind(x.io)
  x.io.move=(id,from,to)=>{
    move(id,from,to)
    if(x.io.files.get(id).title.includes('.c.log.')){
      const f=[...x.io.files.values()].find(v=>v.title.startsWith('CCA1.live.p.sample.t.item1.'))
      x.io.add(f.parent_ids[0],f.title,f.raw)
    }
  }
  const out=await x.write(x.q)
  assert.equal(out.confirmed,false)
  assert.equal(out.stopped.task,'item1')
  assert.equal(out.results.length,2)
  assert.equal(out.results[0].link.confirmed,true)
  assert.equal((await x.run({op:'boot',project,task:'item2'})).task.next,'old')
})
test('reused receipt cannot hide another edit or a changed shared project',async()=>{
  const x=await batch(),out=await x.write(x.q)
  assert.equal(out.confirmed,true)
  await x.write({op:'save',project,guard:x.p.guard,data:{goal:'changed'}})
  await assert.rejects(x.write({...x.q,resume:true}),/STALE_CONTEXT/)
})
// A cut can lose either the request or its acknowledgement. Recover on a
// fresh invocation with the same selection. No in-memory response is needed.
for(const after of [false,true]) for(let at=1;at<=10;at++){
  test('ordered batch cut '+(after?'after ':'before ')+at,async()=>{
    const x=await batch(2)
    let count=0,cut=false
    for(const method of ['upload','move']){
      const call=x.io[method].bind(x.io)
      x.io[method]=(...args)=>{
        if(++count!==at) return call(...args)
        if(after) call(...args)
        cut=true
        throw Error('CUT')
      }
    }
    const first=await x.write(x.q)
    assert.ok(cut)
    if(first.confirmed){
      assert.ok(first.results.some(r=>r.source.index?.status==='rebuild-required'))
    }else assert.equal(first.stopped.code,'CUT')
    for(const scope of [{task},{thread},{task:'item1'}]){
      try { await x.run({op:'boot',project,...scope}) }
      catch(e){
        assert.equal(e.message,'CONFLICT')
        const plan=await x.run({op:'recovery',project,...scope})
        assert.equal(plan.from,1)
        assert.equal(plan.to,2)
        assert.equal(plan.action,'repair')
        assert.equal((await x.write({op:'repair',project,...scope,guard:plan.guard})).confirmed,true)
      }
    }
    const retry=await x.write({...x.q,resume:true})
    assert.equal(retry.confirmed,true,JSON.stringify(retry.stopped))
    const m=await x.run({op:'resume',project,thread,format:'json',guard:retry.results[0].guard})
    assert.equal(m.modelInput.memory.conversation.quote,'actual')
    assert.equal(m.modelInput.memory.conversation.note,'later')
    assert.equal(m.modelInput.memory.conversation.rev,2)
    for(const [i,row] of retry.results.entries()){
      const job=await x.run({op:'boot',project,task:row.task,guard:row.guard})
      assert.equal(job.task.rev,2)
      assert.equal(job.task.next,'new'+i)
      assert.deepEqual(job.task.evidence,['first'+i])
      const old=await x.run({op:'inspect',project,task:row.task,revision:1})
      assert.equal(old.historicalHash,x.items[i].guard.task)
    }
    const v=await x.run({op:'browse',project})
    assert.equal(v.tasks.total,2)
    assert.equal(v.tasks.gapCount,undefined)
    const n=x.io.counter
    assert.equal((await x.write({...x.q,resume:true})).confirmed,true)
    assert.equal(x.io.counter,n)
  })
}
test('uncommitted source must match a durable pending intent byte for byte',async()=>{
  const x=await batch(2),up=x.io.upload.bind(x.io)
  x.io.upload=(p,n,s)=>{
    if(n.includes('CCA1.live.')) throw Error('CUT')
    return up(p,n,s)
  }
  assert.equal((await x.write(x.q)).confirmed,false)
  x.io.upload=up
  const n=x.io.counter
  const result=await x.write({...x.q,resume:true,items:[{...x.items[0],data:{next:'unrelated'}}]})
  assert.equal(result.confirmed,false)
  assert.equal(result.stopped.code,'RESUME_MISMATCH')
  assert.equal(x.io.counter,n)
  assert.equal((await x.write({...x.q,resume:true})).confirmed,true)
})
