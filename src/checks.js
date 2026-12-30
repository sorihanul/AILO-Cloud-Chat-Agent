// Optional read-only checklist. Preserve the independent first selection.
// Only indexes into host-supplied labels can leave the selector.
async function planChecks(modelInput, checks) {
  'use strict'
  const {labels,select}=checks
  const slots=[...labels]
  async function pick(data,available) {
    const i=await select(JSON.parse(JSON.stringify(data)),[...available])
    return Number.isSafeInteger(i)&&i>=0&&i<available.length?slots.indexOf(available[i]):null
  }
  const first=await pick({request:modelInput.request},slots)
  if(first===null) return {indexes:[],reason:'invalid-primary'}
  const indexes=[first]
  if(!modelInput.priorObservation) return {indexes,reason:'primary-only'}
  const remaining=slots.filter((_,i)=>i!==first)
  try {
    const extra=await pick(modelInput,remaining)
    if(extra===null) return {indexes,reason:'invalid-extra'}
    indexes.push(extra)
    return {indexes,reason:'supplemented'}
  } catch {
    return {indexes,reason:'extra-unavailable'}
  }
}
if (typeof module !== 'undefined') module.exports = planChecks
