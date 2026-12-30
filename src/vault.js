// Separate flat append-only folders. The connector owns credentials.
// Validate the current folder and file again on every open. No move/delete.
function privateVault(tools,source,folder,other,kind){
  const io=ccaDrive(tools,{write:false})
  const check=(ok,code='UNSAFE_VAULT')=>{if(!ok)throw Error(code)}
  const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x)&&x!=='root'
  const tag='CCA.'+kind+'.'
  const type='application/vnd.google-apps.folder'
  check(id(source)&&id(folder)&&source!==folder&&folder!==other)
  function owner(m,expected,mime){
    check(id(expected)&&m?.id===expected&&m.shared===false&&!m.drive_id&&!m.shortcut_target_id&&
      m.trashed!==true&&m.mime_type===mime&&m.permissions?.length===1&&
      m.permissions[0].role==='owner'&&m.permissions[0].type==='user')
  }
  async function scope(){
    const m=await io.meta(folder)
    owner(m,folder,type)
    check(m.can_list_children!==false&&!m.parent_ids?.includes(source)&&(!other||!m.parent_ids?.includes(other)))
  }
  async function list(){
    await scope()
    const rows=new Map(),seen=new Set(),ids=new Set()
    let token=null
    do{
      check(!seen.has(token)&&seen.size<10000,'INCOMPLETE_LIST')
      seen.add(token)
      const page=await io.list(folder,token)
      check(!page.incompleteSearch&&!page.incomplete_search &&
        page.nextPageToken==null && (!(page.has_more || page.hasMore) || page.next_page_token),'INCOMPLETE_LIST')
      for(const m of page.files){
        check(id(m.id)&&m.shared===false&&!m.drive_id&&!m.shortcut_target_id&&m.trashed!==true&&
          m.mime_type==='application/json'&&m.parent_ids?.length===1&&m.parent_ids[0]===folder&&
          typeof m.title==='string'&&m.title.startsWith(tag),'UNEXPECTED_VAULT_FILE')
        check(!rows.has(m.title)&&!ids.has(m.id),'VAULT_CONFLICT')
        rows.set(m.title,m.id);ids.add(m.id)
      }
      token=page.next_page_token??null
      check(token===null||typeof token==='string'&&token.length>0,'INCOMPLETE_LIST')
    }while(token!==null)
    return rows
  }
  async function get(name,file,expected){
    const m=await io.meta(file)
    owner(m,file,'application/json')
    check(m.title===name&&m.parent_ids?.length===1&&m.parent_ids[0]===folder&&Number(m.size||0)<=32768)
    const raw=await io.read(file)
    check(await io.sha256(raw)===expected&&(!m.sha256_checksum||m.sha256_checksum===expected),'VAULT_CORRUPT')
    return raw
  }
  async function put(name,raw,hash){
    await scope()
    const file=await ccaDrive(tools,{write:true}).upload(folder,name,raw)
    check(id(file),'UNCONFIRMED_UPLOAD')
    check(await get(name,file,hash)===raw,'VAULT_CORRUPT')
    return file
  }
  return {list,get,put,tag,hash:io.sha256,check}
}
