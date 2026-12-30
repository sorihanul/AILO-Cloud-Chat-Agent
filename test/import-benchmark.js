const {fixture,mock,project,c}=require('./survival-lab')

async function bench(kit,n,layout){
 const {io,write,q,folder}=await fixture('tree')
 let guard=q.guard
 for(let i=1;i<=n;i++)guard=(await write({...q,guard,data:{next:'st'+i},memo:{note:'note'+i}})).guard
 const api=mock(io)
 const source=await kit(api,folder)({op:'backup'})
 let calls=0,counts={}
 for(const [key,fn] of Object.entries(api))if(key!=='exec_command')api[key]=async a=>{calls++;let k=key.split('drive_').at(-1);counts[k]=(counts[k]||0)+1;return fn(a)}
 const d=io.mkdir('root','target')
 const input={op:'restoreBackup',targetLayout:layout,archive:source.archive,expectedDigest:source.digest,confirmFolder:d,allowWrite:true}
 const r=await kit(api,d,{write:true})(input)
 const stats={n,layout,calls,types:{...counts},revisions:r.written}
 if(!r.confirmed||r.indexWarnings.length)throw Error('restore')
 const b=await kit(api,d)({op:'resume',...c})
 if(b.candidate!=='st'+n)throw Error('mismatch')
 const rr=await kit(api,d,{write:true})({...input,resume:true})
 if(rr.written||rr.reused!==stats.revisions)throw Error('replay')
 return stats
}
;(async()=>{const kit=require(process.argv[2]||'../cloud-agent-portable');for(const n of [2,20])for(const layout of ['partitioned','tree'])console.log(JSON.stringify(await bench(kit,n,layout)))})()
