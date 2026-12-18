import {lstatSync,realpathSync} from 'node:fs'
import {isRule,VERSION,loadPolicy,policyReport} from './config.js'
import {takeSnapshot} from './snapshot.js'
import {buildLockfileFromBundle,readLockfile,diffLockfile,lockPath} from './lockfile.js'
import {runRules} from './rules/index.js'
import {safeData} from './rules/secrets-hygiene.js'
import {hash,identity} from './redaction.js'
import type {Finding,ScanOptions,ScanResult} from './types.js'

// 경보가 살아 있는 동안만 같은 스냅샷에서 얻은 행 식별자를 보관한다.
// 일반 검사 결과와 직렬화된 보고서에는 원문 및 행 해시를 추가하지 않는다.
const sourceLines=new WeakMap<Finding,string>()
export function sourceLineKey(finding:Finding){return sourceLines.get(finding)}

export async function scan(targetDir:string,options:ScanOptions={}):Promise<ScanResult>{
 return scanWithExclusions(targetDir,options,[])
}

export async function scanWithExclusions(targetDir:string,options:ScanOptions,exclude:string[]):Promise<ScanResult>{
 const root=realpathSync(targetDir),{config,source}=await loadPolicy(root,options.config,options.noConfig)
 if(options.ignoreRules?.some(id=>!isRule(id)))throw new Error('Unknown rule')
 if(exclude.length)config.exclude=[...config.exclude,...exclude]
 const policy=policyReport(config,source)
 if(options.ignoreRules?.length)policy.ignoreRules=[...config.ignoreRules,...options.ignoreRules]
 if(options.failOn!==undefined&&options.failOn!==config.failOn)policy.failOn=options.failOn

 const {discovery:d,bundle}=await takeSnapshot(root,config),path=lockPath(root,options.lockfile)
 let lockStatus:'missing'|'matched'|'drift'='missing'
 if(lstatSync(path,{throwIfNoEntry:false})){
  const old=await readLockfile(path)
  lockStatus=diffLockfile(old,buildLockfileFromBundle(bundle,d.files,VERSION,d.skipped,policyReport(config,source)),path,[]).matched?'matched':'drift'
 }
 config.ignoreRules.push(...options.ignoreRules??[])
 const findings=runRules({targetDir:root,config,bundle,requireLock:!!options.requireLock,lockfilePath:options.lockfile??'harness-lock.json',lockStatus})
 const bySeverity={critical:0,high:0,medium:0,low:0}
 for(const f of findings)bySeverity[f.severity]++
 const result=safeData<ScanResult>({schemaVersion:1,toolVersion:VERSION,target:root,complete:d.complete&&!bundle.warnings.length,policy,skipped:d.skipped,scannedFiles:d.files.map(f=>f.relativePath),summary:{total:findings.length,bySeverity},findings,warnings:[...d.warnings,...bundle.warnings,...Object.keys(policy).filter(k=>k!=='source').map(k=>({code:'POLICY_RELAXED' as const,filePath:source,message:'Non-default policy: '+k}))],inventory:bundle.inventory})
 const docs=new Map(bundle.documents.map(doc=>[identity(doc.file.relativePath),doc.lineIndex.lines]))
 // 경보를 파일과 행 순으로 정렬하므로 같은 행은 한 번만 해시한다.
 let previous:Finding|undefined,key:string|undefined
 for(const finding of result.findings){
  if(previous?.filePath!==finding.filePath||previous.line!==finding.line){
   const line=docs.get(finding.filePath)?.[finding.line-1]
   key=line===undefined?undefined:hash(line.endsWith('\r')?line.slice(0,-1):line)
   previous=finding
  }
  if(key!==undefined)sourceLines.set(finding,key)
 }
 return result
}
