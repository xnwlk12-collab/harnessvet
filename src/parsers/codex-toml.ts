import {invalid} from './invalid.js'
import {parse} from 'smol-toml'
import {isRecord} from '../config.js'
import type {ParsedDocument} from './index.js'
import {locate} from './text-doc.js'
import {collectHooks} from './hooks.js'
import {collectMcp} from './mcp-json.js'

export function parseCodex(doc:ParsedDocument,raw:string){
  const data=parse(raw)
  doc.parsedData=data
  const keyLines=new Map<string,number>()
  let table=''
  doc.lineIndex.lines.forEach((line,i)=>{
    const head=line.match(/^\s*\[\s*([^\]]+?)\s*\]/)
    if(head)table=head[1]!.split('.').map(p=>p.trim().replace(/^["']|["']$/g,'')).join('.')+'.'
    const key=line.match(/^\s*([a-zA-Z0-9_.-]+)\s*=/)?.[1]
    if(key&&!keyLines.has(table+key))keyLines.set(table+key,i+1)
  })
  function policies(values:Record<string,unknown>,prefix:string){
    const fields=['sandbox_mode','sandbox','approval_policy','ask_for_approval']
    const net=values.sandbox_workspace_write
    if(net!==undefined&&!isRecord(net))invalid(doc,'sandbox network settings')
    for(const key of [...fields,'sandbox_workspace_write.network_access']){
      const value=fields.includes(key)?values[key]:isRecord(net)?net.network_access:undefined
      if(value!==undefined&&(fields.includes(key)?typeof value!=='string':typeof value!=='boolean'))invalid(doc,'Codex permission setting')
      if(typeof value==='string'||typeof value==='boolean'){
        doc.permissions.push({agent:'codex',key:prefix+key,value:String(value),sourceFile:doc.file.relativePath,
          line:keyLines.get(prefix+key)??locate(doc.lineIndex,key.split('.').at(-1)!)})
      }
    }
  }
  policies(data,'')
  if(data.profiles!==undefined&&!isRecord(data.profiles))invalid(doc,'Codex profiles')
  if(isRecord(data.profiles))for(const [name,v] of Object.entries(data.profiles)){
    if(isRecord(v))policies(v,'profiles.'+name+'.')
    else invalid(doc,'Codex profile')
  }
  collectMcp(doc,data.mcp_servers)
  collectHooks(doc,data.hooks)
}
