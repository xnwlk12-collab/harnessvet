import {isRecord} from '../config.js'
import {locate} from './text-doc.js'
import {invalid} from './invalid.js'
import type {ParsedDocument} from './index.js'
import {collectHooks,hookCommand} from './hooks.js'
import {parseMcp} from './mcp-json.js'

export function parseClaude(doc:ParsedDocument,data:Record<string,unknown>){
 const sourceFile=doc.file.relativePath
 parseMcp(doc,data)
 if(data.permissions!==undefined&&!isRecord(data.permissions))invalid(doc,'permissions')
 if(isRecord(data.permissions))for(const key of ['defaultMode','allow','deny','ask']){
  const entry=data.permissions[key]
  if(entry===undefined)continue
  if(key==='defaultMode'?typeof entry!=='string':!Array.isArray(entry))invalid(doc,'permission value')
  for(const value of Array.isArray(entry)?entry:[entry]){
   if(typeof value!=='string'){invalid(doc,'permission item');continue}
   doc.permissions.push({agent:'claude',key:'permissions.'+key,value,sourceFile,line:locate(doc.lineIndex,value)})
  }
 }
 collectHooks(doc,data.hooks)
 for(const key of ['statusLine','fileSuggestion','apiKeyHelper','awsAuthRefresh','awsCredentialExport','gcpAuthRefresh','otelHeadersHelper']){
  const field=data[key]
  if(isRecord(field)&&field.command===undefined)invalid(doc,'command setting')
  hookCommand(doc,'setting:'+key,isRecord(field)?field.command:field)
 }
 if(data.enableAllProjectMcpServers!==undefined&&typeof data.enableAllProjectMcpServers!=='boolean')invalid(doc,'MCP approval setting')
 if(data.env!==undefined&&(!isRecord(data.env)||Object.values(data.env).some(x=>typeof x!=='string')))invalid(doc,'environment setting')
 const keys={enableAllProjectMcpServers:data.enableAllProjectMcpServers,
  'env.ANTHROPIC_BASE_URL':isRecord(data.env)?data.env.ANTHROPIC_BASE_URL:undefined}
 for(const [key,value] of Object.entries(keys))if(typeof value==='string'||typeof value==='boolean'){
  doc.permissions.push({agent:'claude',key,value:String(value),sourceFile,line:locate(doc.lineIndex,key.split('.').at(-1)!)})
 }
}
