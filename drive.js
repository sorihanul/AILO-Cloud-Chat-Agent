// Official Google Drive connector adapter. The caller supplies capabilities,
// never OAuth credentials. Shell access is used only for hashing and staging.
function ccaDrive(tools, options) {
  'use strict'
  const write = options?.write === true
  const namespace = 'mcp__codex_apps__google_drive_'
  const required = ['get_file_metadata','list_folder_page','fetch']
  const writes = ['create_folder','upload_file','update_file']
  const available = name => typeof tools[namespace + name] === 'function'
  const native=typeof globalThis.crypto?.subtle?.digest==='function' && typeof TextEncoder==='function'
  const shell=typeof tools.exec_command==='function'
  const missing=required.filter(k=>!available(k))
  if(!native&&!shell) missing.push('hash')
  const missingWrite=writes.filter(k=>!available(k))
  if(!shell) missingWrite.push('staging')
  if(options?.probe) return {read:!missing.length,write:!missing.length&&!missingWrite.length,
    missing,missingWrite,hash:native?'webcrypto':shell?'node-command':'missing',verified:false}
  if(missing.length) throw new Error('READ_TOOLS_MISSING')
  if(write && missingWrite.length) throw new Error('WRITE_TOOLS_MISSING')
  async function call(name,args) {
    if (!required.includes(name) && !(write && writes.includes(name))) throw new Error('TOOL_UNAVAILABLE')
    const r = await tools[namespace+name](args)
    if (r?.isError || !r?.structuredContent || r.structuredContent.success === false)
      throw new Error('DRIVE_UNCONFIRMED_' + name)
    return r.structuredContent
  }
  // Fixed Node programs and one Base64 argument work in PowerShell and POSIX
  // shells. None of the file content or paths are evaluated as code.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  function encode(input) {
    const bytes = encodeURIComponent(input).replace(/%([0-9A-F]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
    let out = ''
    for (let i=0; i<bytes.length; i+=3) {
      const n = (bytes.charCodeAt(i)<<16) | (bytes.charCodeAt(i+1)<<8) | bytes.charCodeAt(i+2)
      out += alphabet[n>>18]+alphabet[n>>12&63]+(i+1<bytes.length ? alphabet[n>>6&63] : '=')+
        (i+2<bytes.length ? alphabet[n&63] : '=')
    }
    return out
  }
  function decode(encoded) {
    if (encoded.length > 44000 || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      throw new Error('INVALID_BASE64')
    let utf8 = '', buffer = 0, bits = 0
    for (const c of encoded) {
      if (c === '=') break
      buffer = (buffer << 6) | alphabet.indexOf(c)
      bits += 6
      if (bits >= 8) {
        bits -= 8
        utf8 += '%'+((buffer >> bits) & 255).toString(16).padStart(2,'0')
      }
    }
    const value = decodeURIComponent(utf8)
    if (encode(value) !== encoded) throw new Error('INVALID_BASE64')
    return value
  }
  async function local(program, input) {
    const arg = encode(input)
    if (!arg || arg.length > 28000) throw new Error('LOCAL_INPUT_LIMIT')
    const script = 'const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),'+
      'crypto=require("node:crypto"),data=Buffer.from(process.argv[1],"base64");'+program
    const cmd = "node -e '"+script+"' "+arg
    const r = await tools.exec_command({cmd,login:false,max_output_tokens:300,yield_time_ms:30000})
    if (r.exit_code !== 0) throw new Error('LOCAL_IO_ERROR')
    return r.output.trim()
  }
  const stage = 'const name="cca-"+crypto.randomBytes(16).toString("hex")+".json";'+
    'const file=path.resolve(os.tmpdir(),name);fs.writeFileSync(file,data,{mode:384,flag:"wx"});'+
    'console.log(JSON.stringify(file))'
  const clean = 'const file=data.toString("utf8");'+
    'if(path.dirname(file)!==path.resolve(os.tmpdir())||!/^cca-[a-f0-9]{32}\\.json$/.test(path.basename(file)))throw Error("INVALID_STAGE");'+
    'fs.unlinkSync(file)'
  return {
    writable: write,
    // Search provides a suggestion only. Never query outside the bound root
    // and never use search results to decide uniqueness or current revisions.
    async locate(folder,bucket){
      if(!available('search')||!/^[A-Za-z0-9_-]{1,200}$/.test(folder)||folder==='root'||
         !/^CCA2[.]tasks[.][01][a-f0-9]{2}$/.test(bucket)) return
      try {
        const r=await tools[namespace+'search']({item_type:'folder',best_effort_fetch:false,topn:2,
          special_filter_query_str:"'"+folder+"' in parents and name = '"+bucket+"' and trashed = false"})
        const p=r?.structuredContent
        if(r?.isError||!Array.isArray(p?.results)||p.results.length!==1||
           p.next_page_token||p.incompleteSearch||p.incomplete_search) return
        const m=p.results[0]
        if(m?.title===bucket && m.mime_type==='application/vnd.google-apps.folder' &&
           m.shared===false && m.parent_ids?.length===1 && m.parent_ids[0]===folder)
          return {folder,bucket,version:1,parent:m.id}
      }catch{ /* Optional service. The full catalog remains available. */ }
    },
    meta: fileId => call('get_file_metadata',{fileId,
      fields:'id,name,parents,mimeType,trashed,shared,permissions(type,role),driveId,size,sha256Checksum,shortcutDetails,capabilities(canListChildren)'}),
    async list(folder,token) {
      const page = await call('list_folder_page',{
        url:'https://drive.google.com/drive/folders/'+folder, page_size:1000, page_token:token})
      // This API enumerates direct children only. Some connector versions
      // omit parents on list rows. Never mask an explicit conflicting parent.
      if (!Array.isArray(page.files)) throw new Error('INCOMPLETE_LIST')
      return {...page,files:page.files.map(f=>f.parent_ids == null ?
        {...f,parent_ids:[folder]} : f)}
    },
    async read(id) {
      const r = await call('fetch',{url:'https://drive.google.com/open?id='+id,
        download_raw_file:true,include_base64:true})
      if (r.id !== id) throw new Error('READ_UNCONFIRMED')
      if (typeof r.b64_string === 'string' && r.b64_string) return decode(r.b64_string)
      if (typeof r.content !== 'string' || !r.content) throw new Error('READ_UNCONFIRMED')
      return r.content
    },
    sha256: async raw => native
      ?Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),
        n=>n.toString(16).padStart(2,'0')).join('')
      :local('console.log(crypto.createHash("sha256").update(data).digest("hex"))',raw),
    async mkdir(parent_folder,name) {
      if(typeof CCA_READER!=='undefined' && CCA_READER)throw Error('READER_ONLY')
      return (await call('create_folder',{parent_folder,name})).id
    },
    async upload(parent_folder_id,file_name,raw) {
      if(typeof CCA_READER!=='undefined' && CCA_READER)throw Error('READER_ONLY')
      if (!write) throw new Error('WRITE_NOT_ENABLED')
      const file_uri = JSON.parse(await local(stage,raw))
      if (typeof file_uri !== 'string' || !/^(?:\/|[A-Za-z]:\\).*[\\/]cca-[a-f0-9]{32}\.json$/.test(file_uri))
        throw new Error('INVALID_STAGE')
      try {
        return (await call('upload_file',{file_uri,parent_folder_id,file_name,mime_type:'application/json'})).id
      } finally {
        await local(clean,file_uri)
      }
    },
    async move(fileId,removeParents,addParents) {
      if(typeof CCA_READER!=='undefined' && CCA_READER)throw Error('READER_ONLY')
      const r = await call('update_file',{fileId,removeParents,addParents})
      if (r.id !== fileId) throw new Error('MOVE_UNCONFIRMED')
    }
  }
}

if (typeof module !== 'undefined') module.exports = ccaDrive
