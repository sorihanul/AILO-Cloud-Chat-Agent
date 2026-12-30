function makeReceipts(read,vault){
  function summary(s){
    return {source:s.archive.source,digest:s.digest,records:s.records,revisions:s.revisions}
  }
  async function latest(v,pin){
    const {check}=v,rows=await v.list(),ordered=[]
    const valid=h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h)
    for(const [name,id] of rows){
      const m=/^CCA\.receipt\.([1-9]\d{0,8})\.([0-9a-f]{64})\.json$/.exec(name)
      check(m,'BAD_RECEIPT')
      ordered.push({seq:+m[1],hash:m[2],id,name})
    }
    ordered.sort((a,b)=>a.seq-b.seq)
    check(ordered.every((x,i)=>x.seq===i+1),'RECEIPT_CONFLICT')
    const last=ordered.at(-1)
    if(pin!==undefined)check((pin===null||valid(pin))&&pin===(last?.hash??null),'RECEIPT_CHANGED')
    if(!last)return null
    const r=JSON.parse(await v.get(last.name,last.id,last.hash))
    check(r?.format==='cca-receipt/1'&&r.seq===last.seq&&valid(r.source)&&valid(r.digest)&&
      Number.isSafeInteger(r.records)&&r.records>0&&Number.isSafeInteger(r.revisions)&&r.revisions>=r.records&&
      r.previous===(ordered.at(-2)?.hash??null)&&Number.isFinite(Date.parse(r.at)),'BAD_RECEIPT')
    return {...r,pin:last.hash}
  }
  function compare(prior,now){
    if(!prior)return 'unanchored'
    if(prior.source!==now.source)return 'different-source'
    if(prior.digest===now.digest)return 'same'
    if(now.records<prior.records||now.revisions<prior.revisions)return 'regressed'
    return now.revisions===prior.revisions?'diverged':'changed'
  }
  async function verify(pin){
    const v=vault('receipt')
    const previous=await latest(v,pin)
    const current=summary(await read({op:'backup'}))
    await latest(v,previous?.pin??null)
    return {state:compare(previous,current),previous,current,authority:false}
  }
  async function issue({previous,digest,approved,reviewedChange}={}){
    const v=vault('receipt')
    v.check(approved===true&&previous!==undefined,'APPROVAL_REQUIRED')
    const view=await verify(previous)
    v.check(view.current.digest===digest,'STALE_CONTEXT')
    if(view.state==='same')return {confirmed:true,reused:true,receipt:view.previous,authority:false}
    v.check(view.state==='unanchored'||(view.state==='changed'&&reviewedChange===true),'RECEIPT_REVIEW_REQUIRED')
    const seq=(view.previous?.seq||0)+1
    const raw=JSON.stringify({format:'cca-receipt/1',seq,previous,at:new Date().toISOString(),...view.current})
    const pin=await v.hash(raw)
    await latest(v,previous)
    await v.put(v.tag+seq+'.'+pin+'.json',raw,pin)
    const receipt=await latest(v,pin)
    return {confirmed:true,reused:false,receipt,authority:false}
  }
  return {verify,issue,receipt:pin=>latest(vault('receipt'),pin)}
}
