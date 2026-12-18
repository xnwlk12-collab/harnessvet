import {safeArgs,safeData} from '../redaction.js'
import {isRecord} from '../config.js'
import {compare,type DiscoveredFile} from '../discovery.js'
import type {McpServerRecord,PermissionRecord,HookRecord,SecurityInventory,ScanWarning} from '../types.js'
import {buildLineIndex,stripJsonc,type LineIndex} from './text-doc.js'
import {parseCodex} from './codex-toml.js'
import {parseClaude} from './claude-json.js'
import {collectHooks} from './hooks.js'
import {parseMcp} from './mcp-json.js'

export interface ParsedMcpEntry {
  record:McpServerRecord
  rawEnv:Record<string,string>
  headers:Record<string,string>
  hasAuthConfig:boolean
  line:number
}
export interface ParsedDocument {
  file:DiscoveredFile
  lineIndex:LineIndex
  parsedData?:unknown
  parseError?:string
  errors?:string[]
  mcpEntries:ParsedMcpEntry[]
  permissions:Array<PermissionRecord & {line:number}>
  hooks:Array<HookRecord & {line:number}>
}
export interface ParseBundle {documents:ParsedDocument[];inventory:SecurityInventory;warnings:ScanWarning[]}
const jsonKinds=new Set(['mcp-config','claude-settings','codex-hooks','gemini-config'])
const structuredKinds=new Set(['codex-config',...jsonKinds])
export function parseHarnessDocuments(files:DiscoveredFile[]):ParseBundle{
  const documents:ParsedDocument[]=[],warnings:ScanWarning[]=[]
  const inventory:SecurityInventory={mcpServers:[],permissions:[],hooks:[]}
  for(const file of files){
    const doc:ParsedDocument={file,lineIndex:buildLineIndex(file.content,structuredKinds.has(file.kind)),mcpEntries:[],permissions:[],hooks:[]}
    documents.push(doc)
    const raw=file.content.replace(/^\uFEFF/,'')
    try{
      if(file.kind==='codex-config')parseCodex(doc,raw)
      if(jsonKinds.has(file.kind)){
        const data:unknown=JSON.parse(stripJsonc(raw))
        if(!isRecord(data))throw new Error('Expected object')
        doc.parsedData=data
        if(file.kind==='mcp-config'||file.kind==='gemini-config')parseMcp(doc,data)
        else if(file.kind==='codex-hooks')collectHooks(doc,data.hooks)
        else parseClaude(doc,data)
      }
    } catch {
      doc.parseError='Cannot parse harness configuration'
      warnings.push({code:'PARSE_ERROR',filePath:file.relativePath,message:doc.parseError})
    }
    for(const area of doc.errors??[])warnings.push({code:'PARSE_ERROR',filePath:file.relativePath,message:'Invalid '+area+' structure'})
    for(const entry of doc.mcpEntries)inventory.mcpServers.push({...entry.record,args:safeArgs(entry.record.args,entry.record.command)})
    for(const {line,...record} of doc.permissions)inventory.permissions.push(record)
    for(const {line,...record} of doc.hooks)inventory.hooks.push(record)
  }
  inventory.mcpServers.sort((a,b)=>compare(a.sourceFile,b.sourceFile)||compare(a.name,b.name))
  inventory.permissions.sort((a,b)=>compare(a.sourceFile,b.sourceFile)||compare(a.agent,b.agent)||compare(a.key,b.key)||compare(a.value,b.value))
  inventory.hooks.sort((a,b)=>compare(a.sourceFile,b.sourceFile)||compare(a.event,b.event)||compare(a.matcher??'',b.matcher??'')||compare(a.command,b.command))
  return {documents,inventory:safeData(inventory),warnings}
}
