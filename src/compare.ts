import {scanWithExclusions,sourceLineKey} from './scan.js'
import {severity,ConfigError} from './config.js'
import type {Finding,ScanResult,FailOn,VerifyFormat} from './types.js'

function counts<T>(items:T[],key:(item:T)=>string){
 const result=new Map<string,number>()
 for(const item of items){
  const id=key(item)
  result.set(id,(result.get(id)??0)+1)
 }
 return result
}
function consume(map:Map<string,number>,key:string){
 const count=map.get(key)??0
 if(!count)return false
 map.set(key,count-1)
 return true
}

function changes<T>(before:T[],after:T[]){
 const previous=counts(before,item=>JSON.stringify(item))
 let added=0
 for(const item of after)if(!consume(previous,JSON.stringify(item)))added++
 return {added,removed:before.length-after.length+added}
}

function newFindings(before:Finding[],after:Finding[]){
 // JSON으로 복원한 결과에는 원문 정보가 없어 양쪽 모두 위치·개수 기준으로 비교한다.
 const useLines=before.some(f=>sourceLineKey(f)!==undefined)&&after.some(f=>sourceLineKey(f)!==undefined)
 const identity=(f:Finding)=>[f.filePath,f.ruleId,f.severity,f.message,useLines?sourceLineKey(f):undefined]
 const position=(f:Finding)=>JSON.stringify([...identity(f),f.line,f.column])
 // 같은 위치부터 짝지어 앞쪽에 추가된 경보가 기존 경보로 소모되지 않게 한다.
 const positions=counts(before,position)
 const unmatched=after.filter(f=>!consume(positions,position(f)))
 const moved=counts(before.filter(f=>consume(positions,position(f))),f=>JSON.stringify(identity(f)))
 return unmatched.filter(f=>!consume(moved,JSON.stringify(identity(f))))
  .map(({ruleId,severity,filePath,line,column})=>({ruleId,severity,filePath,line,column}))
}

export function compareResults(base:ScanResult,current:ScanResult,failOn:FailOn='high'){
 if(![...severity,'none'].includes(failOn))throw new ConfigError('Invalid failure threshold')
 const findings=newFindings(base.findings,current.findings)
 const complete=base.complete&&current.complete
 const coverage=(r:ScanResult)=>({complete:r.complete,files:r.scannedFiles.length,skipped:r.skipped.length,warnings:r.warnings.length})
 const failed=!complete||failOn!=='none'&&findings.some(f=>severity.indexOf(f.severity)<=severity.indexOf(failOn))
 return {
  schemaVersion:1,complete,failed,failOn,base:coverage(base),current:coverage(current),
  existingFindings:current.findings.length-findings.length,newFindings:findings,
  inventory:{
   permissions:changes(base.inventory.permissions,current.inventory.permissions),
   hooks:changes(base.inventory.hooks,current.inventory.hooks),
   mcpServers:changes(base.inventory.mcpServers,current.inventory.mcpServers)
  }
 }
}

export async function compareDirectories(base:string,current:string,failOn:FailOn='high',exclude:string[]=[]){
 if(![...severity,'none'].includes(failOn))throw new ConfigError('Invalid failure threshold')
 if(!Array.isArray(exclude)||exclude.some(pattern=>typeof pattern!=='string'||!pattern.trim()))throw new ConfigError('Invalid exclusion pattern')
 const patterns=[...exclude]
 const inspect=(root:string)=>scanWithExclusions(root,{noConfig:true},patterns)
 return compareResults(await inspect(base),await inspect(current),failOn)
}

export function formatComparison(r:ReturnType<typeof compareResults>,format:VerifyFormat){
 if(format==='json')return JSON.stringify(r,null,2)
 const delta=({added,removed}:{added:number;removed:number})=>'+'+added+' / −'+removed
 const ruleCounts=counts(r.newFindings,f=>f.ruleId+' ('+f.severity+')')
 const coverage=(v:typeof r.base)=>[v.complete?'완료':'불완전','검사 '+v.files,'제외 '+v.skipped,'경고 '+v.warnings].join(' · ')
 return [
  (format==='markdown'?'## ':'')+'HarnessVet 변경 검토',
  '',
  '- 판정 '+(!r.complete?'검사 불완전':r.failed?'실패':'통과')+' (기준 '+r.failOn+')',
  '- 이전 '+coverage(r.base),
  '- 현재 '+coverage(r.current),
  '- 신규 경보 '+r.newFindings.length+'건 · 기존 경보 '+r.existingFindings+'건',
  ...Array.from(ruleCounts,([rule,count])=>'  - '+rule+' '+count+'건'),
  '',
  '설정 변경 (추가 / 삭제)',
  '',
  '- 권한 '+delta(r.inventory.permissions),
  '- 훅 '+delta(r.inventory.hooks),
  '- MCP 서버 '+delta(r.inventory.mcpServers)
 ].join('\n')
}
