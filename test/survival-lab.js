const {lab}=require('./work-cases'),assert=require('node:assert/strict'),cca=require('../cca'),bundle=require('../cloud-agent-portable')
const project='sample',task='item0',thread='memo',s={project,task},c={project,thread}
async function fixture(layout='partitioned'){
 const {io,folder,run,write}=await lab([{goal:'test',status:'active',next:'old',evidence:['kept']},{goal:'other',status:'active',next:'untouched'}],project,layout)
 const t=await run({op:'boot',...s})
 const pin=await write({op:'pin',...s,thread,guard:t.guard,data:{quote:'old quote',note:'old note'}})
 const q={op:'saveLinked',...s,thread,guard:pin.guard,data:{next:'new'},memo:{note:'new note'}}
 const origins=[...io.files.values()].filter(x=>x.raw&&x.title.startsWith('CCA1.live.')).map(x=>[x.id,x.raw])
 const intact=()=>origins.every(([id,raw])=>io.files.get(id)?.raw===raw)
 const read=r=>bundle(io.connector(),folder)(r)
 return {io,folder,run,write,q,pin,t,intact,read}
}
const err=async p=>{try{return await p}catch(e){return e.message}}
function mock(io){
 // Memory-backed file staging in a synthetic adapter. No shell or external writes.
 const api=io.connector(),stage=new Map(),ns='mcp__codex_apps__google_drive_'
 let i=0
 api.exec_command=async ({cmd})=>{
   const input=Buffer.from(cmd.split(' ').at(-1),'base64')
   if(cmd.includes('fs.writeFileSync')){
     const id='/tmp/cca-'+String(++i).padStart(32,'0')+'.json'
     stage.set(id,input.toString('utf8'));return {exit_code:0,output:JSON.stringify(id)}
   }
   if(cmd.includes('unlinkSync')){stage.delete(input.toString('utf8'));return {exit_code:0,output:''}}
   throw Error('unknown mock request')
 }
 api[ns+'upload_file']=async a=>({structuredContent:{success:true,id:await io.upload(a.parent_folder_id,a.file_name,stage.get(a.file_uri))}})
 api[ns+'create_folder']=async a=>({structuredContent:{id:await io.mkdir(a.parent_folder,a.name)}})
 api[ns+'update_file']=async a=>{await io.move(a.fileId,a.removeParents,a.addParents);return {structuredContent:{id:a.fileId}}}
 return api
}
module.exports={fixture,mock,err,project,task,thread,s,c}
