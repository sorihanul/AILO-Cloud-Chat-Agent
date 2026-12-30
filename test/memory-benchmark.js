// No network. Seed valid immutable task envelopes, then use the actual
// production reindex, browse, source scan, and boot operations.
const assert=require('node:assert/strict')
const Fake=require('./drive-fake')
const cca=require('../cca')
async function bench(){
  const io=new Fake(1000), folder=io.mkdir('root','test'), project='p'
  const run=r=>cca({folder,allowWrite:true,...r},io)
  const a=await run({op:'init',layout:'partitioned',data:{name:'A',role:'review'}})
  const p=await run({op:'create',project,guard:a.guard,data:{goal:'scale'}})
  await run({op:'create',project:'empty',guard:a.guard,data:{goal:'empty'}})
  const buckets=new Map()
  const measure=async (label,req,target=Infinity)=>{
    io.stats={pages:0,reads:[],metas:0,uploads:0,moves:0}
    const r=await run(req),s=io.stats
    console.log(JSON.stringify({label,list:s.pages,meta:s.metas,bodies:s.reads.length,
      uploads:s.uploads,moves:s.moves,total:r.tasks?.total??r.index?.count,first:r.tasks?.items[0]}))
    assert(s.pages<=target)
    return r
  }
  for(let i=0;i<100000;i++){
    const key='p.p.t.'+i
    let h=2166136261
    for(const c of key) h=Math.imul(h^c.charCodeAt(0),16777619)
    const group='CCA2.tasks.'+(h&511).toString(16).padStart(3,'0')
    if(!buckets.has(group)) buckets.set(group,io.mkdir(folder,group))
    const parent=buckets.get(group),dir=io.mkdir(parent,'CCA1.history.'+key)
    const body={goal:'Sample '+i,status:i%2?'active':'done',next:'step '+i}
    if(i%7===0) body.correction='validate'
    if(i%5===0) body.pending='check'
    const raw=JSON.stringify({version:'0.2.0',folder,agent:a.guard.agent,dir,key,rev:1,
      previous:null,at:new Date(1700000000000+i).toISOString(),body})
    io.add(parent,'CCA1.live.'+key+'.1.'+io.sha256(raw)+'.json',raw)
    if(![100,1000,10000,100000].includes(i+1)) continue
    console.log('tasks',i+1)
    const scan=await measure('source scan',{op:'boot',project,scan:true})
    assert.equal(scan.tasks.total,i+1)
    const build=await measure('reindex',{op:'reindex',project,guard:p.guard})
    assert.equal(build.index.count,i+1)
    // A fresh read-only connection retains only verified index bytes, not candidates.
    const meta=io.meta.bind(io)
    io.meta=id=>{
      const m=meta(id),raw=io.files.get(id)?.raw
      if(raw && m.title.startsWith('CCA3.'))m.sha256_checksum=io.sha256(raw)
      return m
    }
    const read=require('../cloud-agent')(io.connector(),folder)
    async function open(offset){
      io.stats={pages:0,reads:[],metas:0,uploads:0,moves:0}
      const res=await read({op:'browse',project,offset})
      assert.equal(res.tasks.items[0],String(i-offset))
      const {pages,metas,reads,uploads,moves}=io.stats
      assert.equal(uploads+moves,0)
      return {calls:pages+metas+reads.length,bodies:reads.length,
        bytes:reads.reduce((n,id)=>n+Buffer.byteLength(io.files.get(id).raw),0)}
    }
    const cold=await open(0),warm=await open(0),next=await open(10)
    assert.equal(warm.bodies,2)
    assert.ok(cold.calls>warm.calls && warm.bytes<cold.bytes)
    read.clearIndex()
    assert.deepEqual(await open(0),cold)
    io.meta=meta
    console.log('repeat',JSON.stringify({size:i+1,cold,warm,next}))
    const x=await measure('first',{op:'boot',project},5)
    assert.equal(x.tasks.total,i+1)
    assert.equal(x.tasks.items[0],String(i))
    assert.equal(x.tasks.items.length,10)
    const y=await measure('second',{op:'browse',project,offset:10,cursor:x.tasks.cursor},3)
    assert.equal(y.tasks.items[0],String(i-10))
    const tail=await measure('last',{op:'browse',project,offset:i-9},3)
    assert.equal(tail.tasks.items.at(-1),'0')
    const active=await measure('active',{op:'browse',project,view:'active'},5)
    assert.equal(active.tasks.total,(i+1)/2)
    assert(active.tasks.candidates.every(r=>r.status==='active'))
    const empty=await measure('empty',{op:'boot',project:'empty'},3)
    assert.equal(empty.tasks.total,0)
    const named=await measure('pinned',{op:'boot',task:String(i),project,expectedHash:x.tasks.candidates[0].hash},4)
    assert.equal(named.task.goal,'Sample '+i)
    if(i===99999) {
      // Thousands of other experiences across the tree must not consume the
      // automatic lookup budget. Cover a real match in a rebuilt page too.
      const text='이 논문을 검증해 줘.'
      const absent=await measure('work no match',{op:'work',text,project},4)
      assert.equal(absent.state,'none')
      assert.equal(absent.coverage[0].blocks,0)
      await run({op:'create',project,task:'paper',guard:p.guard,data:{
        goal:'논문 검토',next:'완료',status:'done',failure:'표본 누락',correction:'분모 대조'}})
      const merged=await run({op:'compact',project,guard:p.guard})
      assert.equal(merged.index.count,100001)
      const hit=await measure('work after compact',{op:'work',text,project},6)
      assert.equal(hit.state,'ready')
      assert.equal(hit.source.task,'paper')
      assert(hit.metrics.calls<=72)
      console.log('work',hit.coverage[0].blocks,JSON.stringify(hit.metrics))
    }
  }
}
bench().catch(e=>{console.error(e);process.exitCode=1})
