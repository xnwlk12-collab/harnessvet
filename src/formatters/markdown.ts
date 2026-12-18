import type {ScanResult} from '../types.js'
const cell=(s:string)=>s.replace(/[|<>\r\n]/g,' ')
export function markdown(r:ScanResult){return ['# Harnessvet scan',...(r.complete?[]:['Scan incomplete: review coverage warnings below.']),'| Severity | Findings |','|---|---:|',...Object.entries(r.summary.bySeverity).map(([s,n])=>'| '+s+' | '+n+' |'),'','## Findings',...r.findings.map(f=>'- '+f.ruleId+' '+f.severity+': '+cell(f.title)+' ('+cell(f.filePath)+':'+f.line+')'),'','## Warnings',...r.warnings.map(w=>'- '+w.code+': '+cell(w.filePath)+' '+cell(w.message))].join('\n')}
