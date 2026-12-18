import {isRecord} from '../config.js'
import {invalid} from './invalid.js'
import type {ParsedDocument} from './index.js'
import type {McpServerRecord} from '../types.js'

export function asMap(val:unknown) {
  if(!isRecord(val))return {}
  return Object.fromEntries(Object.entries(val).filter((e):e is [string,string]=>typeof e[1]==='string'))
}
export function collectMcp(doc:ParsedDocument,servers:unknown){
  if(servers===undefined)return
  if(!isRecord(servers)){invalid(doc,'MCP server map');return}
  for(const [name,s] of Object.entries(servers)){
    if(!isRecord(s)){invalid(doc,'MCP server entry');continue}
    for(const key of ['command','url','httpUrl','transport','type','bearer_token_env_var'])if(s[key]!==undefined&&typeof s[key]!=='string')invalid(doc,'MCP text field')
    for(const key of ['args','env_vars'])if(s[key]!==undefined&&(!Array.isArray(s[key])||(s[key] as unknown[]).some(x=>typeof x!=='string')))invalid(doc,'MCP list')
    for(const key of ['env','headers','http_headers','env_http_headers']){
      const v=s[key]
      if(v!==undefined&&(!isRecord(v)||Object.values(v).some(x=>typeof x!=='string')))invalid(doc,'MCP environment or headers')
    }
    const rawEnv=asMap(s.env)
    const headers={...asMap(s.headers),...asMap(s.http_headers),...asMap(s.env_http_headers)}
    const hasAuthConfig=(typeof s.bearer_token_env_var==='string' && !!s.bearer_token_env_var.trim())||
      Object.entries(headers).some(([k,v])=>/^(authorization|x-api-key|api-key|x-auth-token)$/i.test(k)&&!!v.trim())
    const args=Array.isArray(s.args)?s.args.filter((v):v is string=>typeof v==='string'):[]
    const gemini=doc.file.kind==='gemini-config'
    const endpoint=gemini&&typeof s.httpUrl==='string'?s.httpUrl:s.url
    const transport=gemini&&typeof s.httpUrl==='string'?'http':s.type==='sse'||s.transport==='sse'||(gemini&&typeof s.url==='string')?'sse':typeof endpoint==='string'?'http':typeof s.command==='string'?'stdio':'unknown'
    const envKeys=Array.from(new Set([...Object.keys(rawEnv),...(Array.isArray(s.env_vars)?s.env_vars.filter((v):v is string=>typeof v==='string'):[])])).sort()
    const record:McpServerRecord={name,sourceFile:doc.file.relativePath,transport,args,envKeys}
    if(typeof s.command==='string')record.command=s.command
    if(typeof endpoint==='string')record.url=endpoint
    doc.mcpEntries.push({record,rawEnv,headers,hasAuthConfig,line:doc.lineIndex.positions.get(name)??1})
  }
}
export function parseMcp(doc:ParsedDocument,data:Record<string,unknown>) {
  collectMcp(doc,data.mcpServers)
  collectMcp(doc,data.servers)
}
