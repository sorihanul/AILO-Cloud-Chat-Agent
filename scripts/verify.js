// Check the extracted distribution against its LF manifest. Never run its contents.
'use strict'
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
const root=path.resolve(__dirname,'..')
const entries=fs.readFileSync(path.join(root,'SHA256SUMS'),'utf8').trimEnd().split(/\r?\n/)
const seen=new Set()
for(const line of entries){
  const match=/^([0-9a-f]{64})  ([A-Za-z0-9_.\/-]+)$/.exec(line)
  if(!match||match[2].split('/').some(p=>!p||p==='.'||p==='..')||seen.has(match[2]))
    throw Error('Invalid or duplicate manifest entry')
  const [,expected,file]=match
  const name=path.join(root,file)
  if(!fs.lstatSync(name).isFile()||!fs.realpathSync(name).startsWith(fs.realpathSync(root)+path.sep))
    throw Error('Expected a regular file inside the release')
  if(createHash('sha256').update(fs.readFileSync(name)).digest('hex')!==expected)
    throw Error('SHA-256 mismatch on '+file+' (check LF endings)')
  seen.add(file)
}
for(const f of ['BOOT.md','cloud-agent.js','cloud-agent-extended.js','cloud-agent-portable.js','cloud-agent-recovery.js','cloud-agent-reader.js','src/tree.js','handoff.js','workspace.js','start.js','START_HERE.md','OPERATIONS.md','test/operations.test.js','test/restore-drill.js','WORKSPACE.md','scripts/verify.js'])
  if(!seen.has(f))throw Error('Missing '+f+' in the manifest')
console.log(seen.size+' files match SHA256SUMS')
