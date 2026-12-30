// Synthetic in-memory Drive with the same response fields as the connector.
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const {execFileSync} = require('node:child_process')
const folderType = 'application/vnd.google-apps.folder'

class MemoryDrive {
  constructor(pageSize = 1000) {
    this.pageSize = pageSize
    this.counter = 0
    this.files = new Map()
    this.children = new Map()
    this.writable = true
    this.stats = {pages:0,metas:0,reads:[],uploads:0,moves:0}
  }
  add(parent,title,raw) {
    const id = 'drive_' + ++this.counter
    const row = {id,title,mime_type:raw === undefined ? folderType : 'application/json',
      parent_ids:[parent],raw,shared:false,permissions:[{type:'user',role:'owner'}]}
    this.files.set(id,row)
    if (!this.children.has(parent)) this.children.set(parent,new Set())
    this.children.get(parent).add(id)
    return id
  }
  info(id) {
    const {raw,...metadata} = this.files.get(id) || {}
    return structuredClone(metadata)
  }
  meta(id) { this.stats.metas++; return this.info(id) }
  list(folder,token) {
    this.stats.pages++
    const rows = [...this.children.get(folder) || []]
    const start = Number(token || 0), end = start+this.pageSize
    return {files:rows.slice(start,end).map(i=>this.info(i)),
      next_page_token:end<rows.length ? String(end) : null}
  }
  read(id) { this.stats.reads.push(id); return this.files.get(id).raw }
  sha256(raw) { return createHash('sha256').update(raw).digest('hex') }
  mkdir(parent,title) { return this.add(parent,title) }
  upload(parent,title,raw) { this.stats.uploads++; return this.add(parent,title,raw) }
  move(id,from,to) {
    this.stats.moves++
    if (!this.children.get(from).delete(id)) throw Error('MISSING')
    if (!this.children.has(to)) this.children.set(to,new Set())
    this.children.get(to).add(id)
    this.files.get(id).parent_ids = [to]
  }
  find(parent,prefix) {
    return [...this.children.get(parent) || []].map(i=>this.files.get(i)).find(r=>r.title.startsWith(prefix))
  }
  connector(onStage) {
    const tools = {exec_command: ({cmd}) => ({
      output:execFileSync(process.platform==='win32'?'pwsh':'/bin/sh',
        process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],
        {encoding:'utf8',windowsHide:true}),exit_code:0})}
    const api = {
      get_file_metadata: x=>this.meta(x.fileId),
      list_folder_page: x=>this.list(x.url.split('/').at(-1),x.page_token),
      fetch: x=>{ const id = new URL(x.url).searchParams.get('id'); return {id,content:this.read(id)} },
      create_folder: x=>({success:true,id:this.mkdir(x.parent_folder,x.name)}),
      upload_file: x=>{
        if (onStage) onStage(x.file_uri)
        return {success:true,id:this.upload(x.parent_folder_id,x.file_name,fs.readFileSync(x.file_uri,'utf8'))}
      },
      update_file: x=>{
        this.move(x.fileId,x.removeParents,x.addParents)
        return {success:true,id:x.fileId}
      }
    }
    for (const [name,fn] of Object.entries(api))
      tools['mcp__codex_apps__google_drive_'+name] = async args=>({structuredContent:fn(args)})
    return tools
  }
}
module.exports = MemoryDrive
