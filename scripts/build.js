// All bundles are self-contained. The minifier runs only on the build machine.
'use strict'
const fs=require('node:fs'),path=require('node:path')
const {minify_sync}=require('terser')
// Pool repeated messages inside the generated closure. Only string values
// are eligible. Never rewrite property names, regexes or directives.
const {parse}=require('acorn')
function pool(code){
  const tree=parse(code,{ecmaVersion:2022}),groups=new Map()
  function visit(n,p){
    if(!n||typeof n!=='object')return
    if(n.type==='Literal'&&typeof n.value==='string'&&n.value.length>=5&&
       !p.directive&&p.key!==n&&p.source!==n){
      if(!groups.has(n.value))groups.set(n.value,[])
      groups.get(n.value).push(n)
    }
    for(const child of Object.values(n))visit(child,n)
  }
  visit(tree)
  const edits=[],names=[]
  for(const [s,nodes] of groups){
    if((nodes.length-1)*(s.length-1)<10)continue
    const id='__ccaString'+names.length
    if(code.includes(id))throw Error('Unexpected name collision')
    names.push(id+'='+JSON.stringify(s))
    for(const n of nodes)edits.push([n.start,n.end,' '+id+' '])
  }
  const at=tree.body[0].declarations[0].init.callee.body.start+1
  edits.push([at,at,'const '+names.join(',')+';'])
  for(const [a,b,v] of edits.sort((a,b)=>b[0]-a[0]))code=code.slice(0,a)+v+code.slice(b)
  return minify_sync(code,{ecma:2022,compress:false,mangle:true,format:{max_line_len:640}}).code
}
const root=path.resolve(__dirname,'..')
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r\n','\n')
const version=require('../package.json').version
if(!read('cca.js').includes("const VERSION = '"+version+"'")) throw Error('Version mismatch')
for(const mode of ['core','extended','portable','recovery','reader']){
  const reader=mode==='reader'
  const recovery=mode==='recovery',extended=mode==='extended',portable=mode==='portable'||recovery
  const files=reader?['cca.js','drive.js','src/session.js','src/connect.js','src/tree.js','handoff.js','workspace.js','start.js']:['cca.js','src/catalog.js','drive.js','src/session.js','src/save.js','src/connect.js']
  if(portable) files.push('src/tree.js','src/layout.js','src/portable.js','src/history.js','src/findings.js','src/comparison.js','src/question.js','src/exchange.js','handoff.js','workspace.js','start.js')
  if(recovery) files.push('src/health.js','src/vault.js','src/receipts.js','src/backups.js','src/conflicts.js','src/survival.js','src/rescue.js')
  if(extended) files.push('src/topics.js','src/active.js','src/checks.js')
  const source=files.map(f=>read(f).trimEnd().replace(/\n+if\s*\(typeof module\s*!==\s*['"]undefined['"]\)\s*module\.exports\s*=[^\n]+$/,'')).join('\n')
  const output=reader?'cloud-agent-reader.js':recovery?'cloud-agent-recovery.js':portable?'cloud-agent-portable.js':extended?'cloud-agent-extended.js':'cloud-agent.js'
  const optional=(reader?'const prepareSave=null;':'')+(recovery?'':'const healthScan=null;')+(reader?'const transferArchive=null;':portable?'':'const treeLayout=null,transferArchive=null;')+(extended?'':'const prepareWork=null,workTopics=null,planChecks=null;')
  const text='const connectCloudAgent=(()=>{'+optional+'\n'+source+(recovery?'\nconnectCloudAgent.protect=protectMemory;connectCloudAgent.rescue=recoverySession;':'')+(portable?'\nconnectCloudAgent.compareHistory=compareHistory;connectCloudAgent.decisionChanges=decisionChanges;connectCloudAgent.compareFindings=compareFindings;connectCloudAgent.reviewHandoff=reviewHandoff;connectCloudAgent.reviewMoments=reviewMoments;connectCloudAgent.compareTasks=compareTasks;connectCloudAgent.selectReview=selectReview;connectCloudAgent.reviewQuestion=reviewQuestion;connectCloudAgent.reviewExchange=reviewExchange;connectCloudAgent.compareLayouts=makeLayoutAdvisor(memoryBucket,treeLayout);connectCloudAgent.handoff=bindHandoff;connectCloudAgent.workspace=openWorkspace;connectCloudAgent.start=makeStart(connectCloudAgent);':'')+
    (reader?'\nconnectCloudAgent.handoff=bindHandoff;connectCloudAgent.workspace=openWorkspace;connectCloudAgent.start=makeStart(connectCloudAgent);connectCloudAgent.capabilities=tools=>({...ccaDrive(tools,{probe:true}),write:false,missingWrite:["read-only"]});':
      '\nconnectCloudAgent.capabilities=tools=>ccaDrive(tools,{probe:true});')+'return connectCloudAgent})()'
  const built=pool(minify_sync(text,{ecma:2022,compress:{passes:2,global_defs:{CCA_READER:reader,CCA_PORTABLE:portable}},mangle:{toplevel:false},
    format:{max_line_len:640}}).code)
  const result='// CCA '+version+' '+mode+' | MIT | generated from source by scripts/build.js\n'+
    built+'\nif(typeof module!=="undefined")module.exports=connectCloudAgent\n'
  if(reader && (Buffer.byteLength(result)>50000||result.includes('fs.writeFileSync')||
      result.includes('DEDICATED_EMPTY_FOLDER_REQUIRED')&&result.includes('UNCONFIRMED_FOLDER')))throw Error('Reader budget or write path')
  if(mode==='core' && (/manuscript|ambiguous-experience|invalid-primary|BAD_CHECKLIST/.test(result) ||
      Buffer.byteLength(result)>50000)) throw Error('Core budget exceeded')
  if(process.argv.includes('--check')){
    if(read(output)!==result) throw Error('Stale '+output)
  }else fs.writeFileSync(path.join(root,output),result)
  console.log(output,Buffer.byteLength(result),'bytes')
}
