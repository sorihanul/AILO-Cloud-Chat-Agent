// Keep this card in a trusted place outside the backup folder.
// Only the host holds the addresses. This neither grants access nor signs data.
function recoverySession(tools,card){
  const {format,source,backups,digest}=card||{}
  const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x)&&x!=='root'
  if(format!=='cca-recovery/1'||!id(source)||!id(backups)||source===backups||
     typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||
     Object.keys(card).sort().join()!=='backups,digest,format,source')throw Error('BAD_RECOVERY_CARD')
  const p=protectMemory(tools,source,{backups})
  return {
    inspect:()=>p.inspectBackup(digest),
    restore:({destination,confirmFolder,approved,resume,targetLayout}={})=>
      p.restore({digest,destination,confirmFolder,approved,resume,targetLayout})
  }
}
