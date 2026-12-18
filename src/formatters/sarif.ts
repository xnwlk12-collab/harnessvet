import type {ScanResult} from '../types.js'
import {RULES} from '../rules/index.js'
const loc=(p:string)=>({uri:p.split('/').map(encodeURIComponent).join('/')})
export function sarif(r:ScanResult){
 const rules=RULES.map(x=>({id:x.id,shortDescription:{text:x.title},fullDescription:{text:x.description}}))
 return JSON.stringify({$schema:'https://json.schemastore.org/sarif-2.1.0.json',version:'2.1.0',runs:[{tool:{driver:{name:'harnessvet',version:r.toolVersion,rules}},results:r.findings.map(f=>({ruleId:f.ruleId,level:f.severity==='low'?'note':f.severity==='medium'?'warning':'error',message:{text:f.message},locations:[{physicalLocation:{artifactLocation:loc(f.filePath),region:{startLine:f.line,startColumn:f.column}}}]})),invocations:[{executionSuccessful:r.complete,toolExecutionNotifications:r.warnings.map(w=>({descriptor:{id:w.code},level:'warning',message:{text:w.message},locations:[{physicalLocation:{artifactLocation:loc(w.filePath)}}]}))}]}]},null,2)
}
