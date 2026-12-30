const test = require('node:test')
const assert = require('node:assert/strict')
const Fake = require('./drive-fake')
const cca = require('../cca')
const connect = require('../cloud-agent')

async function setup() {
  const io = new Fake(2), folder = io.mkdir('root','private'), project='p'
  const run = (o,bridge=io) => cca({folder,allowWrite:true,...o},bridge)
  const a = await run({op:'init',layout:'partitioned',data:{name:'A',role:'research'}})
  const p = await run({op:'create',project,guard:a.guard,data:{goal:'review'}})
  const create = (task,bridge)=>run({op:'create',project,task,guard:p.guard,
    data:{goal:task,status:'active',next:'first'}},bridge)
  const dirs = ()=>[...io.children.get(folder)].filter(id=>io.files.get(id).title==='CCA2.tasks.021')
  return {io,folder,project,run,create,dirs}
}

for (const independent of [false,true]) {
  test('first creates 68 + 86 converge with '+(independent?'independent clients':'one connector'),async()=>{
    const {io,run,project,create,dirs}=await setup()
    const bridges=independent?[Object.create(io),Object.create(io)]:[io,io]
    // Two sessions share storage and counters, but have distinct connector identities.
    if (independent) for (const b of bridges) {
      b.mkdir=io.mkdir.bind(io)
      b.upload=io.upload.bind(io)
    }
    const tasks=['68','86']
    const rs=await Promise.all(tasks.map((t,i)=>create(t,bridges[i])))
    assert(rs.every(r=>r.confirmed))
    assert.equal(dirs().length,independent?2:1)
    for(const task of tasks) assert.equal((await run({op:'boot',project,task})).task.goal,task)
    const audit=await run({op:'audit'})
    assert.deepEqual(audit.problems,[])
    if (independent) assert.equal(audit.duplicateBuckets[0].state,'one-populated')
  })
}
test('pre-existing empty duplicates do not block unrelated access or a fresh save',async()=>{
  const {io,run,project,create,folder,dirs}=await setup()
  const prior=await create('0')
  for(let i=0;i<2;i++) io.mkdir(folder,'CCA2.tasks.021')
  assert.equal((await run({op:'audit'})).duplicateBuckets[0].state,'empty')
  assert.equal((await run({op:'boot'})).profile.name,'A')
  assert.equal((await run({op:'boot',project})).tasks.total,1)
  assert.equal((await run({op:'save',project,task:'0',guard:prior.guard,data:{next:'new'}})).revision,2)
  await create('68')
  assert.equal(dirs().length,2)
  assert.equal((await run({op:'audit'})).duplicateBuckets[0].state,'one-populated')
})
test('two populated folders keep original parent, independent keys and recoverability',async()=>{
  const {io,run,folder,create,dirs,project}=await setup()
  await create('68')
  const b=await create('86')
  const [first]=dirs(), second=io.mkdir(folder,'CCA2.tasks.021')
  for(const id of [...io.children.get(first)]) {
    if(io.files.get(id).title.includes('.t.86')) io.move(id,first,second)
  }
  assert.equal((await run({op:'audit'})).duplicateBuckets[0].state,'multiple-populated')
  const move=io.move
  io.move=()=>{throw Error('CUT')}
  await assert.rejects(run({op:'save',project,task:'86',guard:b.guard,data:{next:'kept'}}),/CUT/)
  io.move=move
  const plan=await run({op:'recovery',project,task:'86'})
  assert.equal(plan.action,'repair')
  await run({op:'repair',project,task:'86',guard:plan.guard})
  assert.equal((await run({op:'boot',project,task:'86'})).task.next,'kept')
  assert.equal((await run({op:'boot',project,task:'68'})).task.goal,'68')
  assert.deepEqual((await run({op:'audit'})).problems,[])
})
test('one ambiguous key blocks only that key, including when both histories are in one bucket',async()=>{
  for (const other of [true,false]) {
    const {io,run,folder,create,dirs,project}=await setup()
    await create('68')
    const b=await create('86')
    const dest=other?io.mkdir(folder,'CCA2.tasks.021'):dirs()[0]
    io.mkdir(dest,'CCA1.history.p.p.t.68')
    const n=io.stats.moves
    for(const op of ['boot','recovery','create','save'])
      await assert.rejects(run({op,project,task:'68'}),/BUCKET_KEY_CONFLICT/)
    assert.equal(io.stats.moves,n)
    assert.deepEqual((await run({op:'audit'})).problems,[['p.p.t.68','BUCKET_KEY_CONFLICT']])
    assert.equal((await run({op:'save',project,task:'86',guard:b.guard,data:{next:'safe'}})).revision,2)
    assert.equal((await run({op:'boot',project,task:'86'})).task.next,'safe')
  }
})
test('open?id accepts one unambiguous ID and still verifies folder type',async()=>{
  const {io,folder,run}=await setup(), tools=io.connector()
  for(const target of ['https://drive.google.com/open?id='+folder+'&usp=drive_fs',
      'https://drive.google.com/open?usp=sharing&id='+folder]) {
    const read=connect(tools,target)
    assert.equal((await read()).profile.name,(await run({op:'boot'})).profile.name)
  }
  const id=io.find(folder,'CCA1.live.profile.').id
  await assert.rejects(connect(tools,'https://drive.google.com/open?id='+id)(),/PRIVATE_ITEM_REQUIRED/)
  for (const target of ['https://other.example/open?id=x','https://drive.google.com/open?id=a&id=b',
      'https://drive.google.com/open?id=root','https://drive.google.com/open?%69d=x&id=y',
      'https://drive.google.com/open?id=../file','https://drive.google.com/open?id=',
      'https://drive.google.com/open?id=a#id=b','https://drive.google.com/open?usp=a'])
    assert.throws(()=>connect(tools,target),/BAD_TARGET/)
})
