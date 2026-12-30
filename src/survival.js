// Host operations are separate from model input. No automatic writes or repairs.
function protectMemory(tools,folder,options={}){
  const read=connectCloudAgent(tools,folder,{reuseRecords:false})
  async function check(level='current'){
    if(level!=='structure')return read({op:'health',level})
    const {entries,problems,duplicateBuckets}=await read({op:'audit'})
    return {level,authority:false,state:problems.length?'blocked':duplicateBuckets.length?'review':'ok',
      records:entries,checked:0,problems,warnings:duplicateBuckets}
  }
  const {receipts,backups}=options
  const vault=kind=>privateVault(tools,folder,kind==='receipt'?receipts:backups,
    kind==='receipt'?backups:receipts,kind)
  const proofs=makeReceipts(read,vault)
  return {check,...proofs,...makeConflicts(tools,folder,read),...manageBackups(tools,folder,receipts,backups,read,vault,proofs)}
}
