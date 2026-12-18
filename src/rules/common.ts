import {hasUnprotectedDirective} from './command-shapes.js'
import type {ParseBundle,ParsedDocument} from '../parsers/index.js'
import type {HarnessvetConfig,Finding,RuleMetadata,Severity,RuleCategory} from '../types.js'
export interface RuleContext {
  targetDir:string
  config: HarnessvetConfig
  bundle:ParseBundle
  requireLock?:boolean
  lockfilePath?:string
  lockStatus?:'missing'|'matched'|'drift'
}
export interface RuleDefinition {meta:RuleMetadata;evaluate(ctx:RuleContext):Finding[]}
export interface Hit {filePath:string;line:number;column?:number;snippet?:string;detail?:string;severityOverride?:Severity}
export function at(doc:ParsedDocument,line=1,column=1):Hit {
  return {filePath:doc.file.relativePath,line,column}
}
export function offset(doc:ParsedDocument,n:number):Hit {
  return {filePath:doc.file.relativePath,...doc.lineIndex.offsetToLineCol(n)}
}
export function define(id:string,title:string,category:RuleCategory,severity:Severity,cwe:number,
  remediation:string,detect:(ctx:RuleContext)=>Hit[]):RuleDefinition {
  const meta={id,title,category,severity,cwe:'CWE-'+cwe,description:title+'. '+remediation}
  return {meta,evaluate(ctx){
    return detect(ctx).map(({detail,severityOverride,...hit})=>({ruleId:id,title,category,severity:severityOverride??severity,cwe:meta.cwe,message:detail?title+": "+detail:title,remediation,column:1,...hit}))
  }}
}
export function documents(ctx:RuleContext,check:(doc:ParsedDocument)=>Hit[]){
  return ctx.bundle.documents.flatMap(check)
}
export const isInstruction=(doc:ParsedDocument)=>doc.file.kind==='agent-instructions'||doc.file.kind==='agent-skill'
export function prose(doc:ParsedDocument,_pattern:RegExp) {
 if(!isInstruction(doc))return []
 const text=doc.file.content
 if(!hasUnprotectedDirective(text))return []
 const line=doc.lineIndex.lines.findIndex(l=>hasUnprotectedDirective(l))+1
 return [at(doc,Math.max(1,line))]
}
