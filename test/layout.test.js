const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,c,s}=require('./survival-lab')
const main=require('../cloud-agent-portable'),backup=require('../cloud-agent-recovery')
const focus={...s,thread:c.thread}
const compare=main.compareLayouts
for(const layout of ['partitioned','tree'])for(const pageSize of [1,1000])
test('forecast matches all real mock listing rows '+layout+' at page '+pageSize,async()=>{
 const {io,folder,q,write}=await fixture(layout)
 await write(q)
 const tools=mock(io),snap=await main(tools,folder)({op:'backup'})
 const keys=snap.archive.entries.map(e=>e.key)
 const n=io.counter
 const ticket=await main.handoff(main(tools,folder),c).send()
 io.pageSize=pageSize
 const k='mcp__codex_apps__google_drive_list_folder_page',list=tools[k]
 let pages=0,rows=0,peakRows=0
 tools[k]=async args=>{const r=await list(args);pages++;rows+=r.structuredContent.files.length;return r}
 const x=[{...s,count:2},focus,{...focus,ticket:true}]
 for(const w of x)for(let j=0;j<(w.count??1);j++){
  const read=main(tools,folder,{discover:false})
  const b=rows
  if(w.ticket)await main.handoff(read,c).receive(ticket)
  else await read({op:'resume',...(w.thread?c:s)})
  peakRows=Math.max(peakRows,rows-b)
 }
 const result=compare(keys,x,{pageSize})
 assert.deepEqual(result,backup.compareLayouts([...new Set(keys)],x,{pageSize}))
 assert.deepEqual([result[layout].pages,result[layout].rows,result[layout].peakRows],[pages,rows,peakRows])
 assert.equal(result.authority,false)
 assert.equal(n,io.counter)
 assert.equal(result.keys,5)
 assert.ok(!JSON.stringify(result).includes(c.thread))
})
const small=['profile','p.sample','p.sample.t.item0','p.sample.c.memo']
test('small, crowded, no-fit and explicit preference choices',()=>{
 const a=compare(small,[focus])
 assert.equal(a.choice,'partitioned')
 const many=small.concat(Array.from({length:99999},(_,i)=>'p.sample.t.task'+i))
 const result=compare(many,[focus])
 assert.equal(result.choice,null)
 assert.equal(result.reason,'tradeoff')
 assert.ok(result.tree.rows<result.partitioned.rows)
 assert.equal(compare(many,[focus],{prefer:'pages'}).choice,'partitioned')
 assert.equal(compare(many,[focus],{prefer:'rows'}).choice,'tree')
 assert.equal(compare(many,[focus],{maxRows:result.tree.rows}).choice,'tree')
 const no=compare(many,[focus],{maxRows:1})
 assert.equal(no.choice,null)
 assert.equal(no.reason,'neither-fits')
})
test('reject misleading workload estimates',()=>{
 for(const x of [[],[null],[{}],[{...s,ticket:true}],[{...focus,task:'missing'}],[{...focus,count:0}],
  [{...focus,count:Number.MAX_SAFE_INTEGER}],[{...focus,thread:'other'}],[{...focus,copy:true}]])
  assert.throws(()=>compare(small,x),/BAD_LAYOUT_ESTIMATE/)
 for(const options of [{pageSize:0},{pageSize:1001},{prefer:'fast'},{maxRows:-1},{move:true},{prefer:'cost'}])
  assert.throws(()=>compare(small,[focus],options),/BAD_LAYOUT_ESTIMATE/)
 for(const keys of [small.slice(1),small.concat('p.unknown.t.other'),small.concat('p.sample.x.what')])
  assert.throws(()=>compare(keys,[focus]),/BAD_LAYOUT_ESTIMATE/)
})
