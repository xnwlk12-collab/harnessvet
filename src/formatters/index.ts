import {safeData} from '../rules/secrets-hygiene.js'
import {RULES} from '../rules/index.js'
import type {ScanResult,VerifyResult,ScanFormat,VerifyFormat,FormatOptions} from '../types.js'
import {json} from './json.js'
import {pretty} from './pretty.js'
import {markdown} from './markdown.js'
import {sarif} from './sarif.js'
const control=(v:string)=>v.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,s=>'\\u'+s.charCodeAt(0).toString(16).padStart(4,'0'))
export function formatScanResult(result:ScanResult,format:ScanFormat='pretty',_opts:FormatOptions={}){
 const r=safeData(result);return control(({pretty,json,markdown,sarif})[format](r))
}
export function formatVerifyResult(result:VerifyResult,format:VerifyFormat='pretty',_opts:FormatOptions={}){
 const r=safeData(result);if(format==='json')return json(r)
 return control([format==='markdown'?'# Harnessvet verification':'harnessvet verify',r.matched?'Matched':'Drift',...(r.policyChanged?['Policy changed']:[]),...r.warnings.map(w=>w.code+' '+w.filePath),...(['files','permissions','mcpServers','hooks','skipped'] as const).flatMap(k=>(['added','removed','modified'] as const).flatMap(a=>r[k][a].map(i=>'- '+k+' '+a+': '+JSON.stringify(i))))].join('\n'))
}
export function formatRules(asJson=false,category?:string){
 const rules=RULES.filter(r=>!category||r.category===category)
 return asJson?json(rules):rules.map(r=>[r.id,r.severity,r.title].join(' ')).join('\n')
}
