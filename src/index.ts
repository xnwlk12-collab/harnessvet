import {lstatSync,realpathSync} from 'node:fs'
import {isRule,VERSION,loadPolicy,policyReport} from './config.js'
import {takeSnapshot} from './snapshot.js'
import {buildLockfileFromBundle,readLockfile,diffLockfile,lockPath} from './lockfile.js'
import {runRules} from './rules/index.js'
import {safeData} from './rules/secrets-hygiene.js'
import type {ScanOptions,ScanResult} from './types.js'
export * from './types.js'
export {RULES} from './rules/index.js'
export {generateLockfile,verifyLockfile} from './lockfile.js'
export * from './formatters/index.js'
export async function scan(targetDir:string,options:ScanOptions={}):Promise<ScanResult>{
 const root=realpathSync(targetDir),{config,source}=await loadPolicy(root,options.config,options.noConfig)
 if(options.ignoreRules?.some(id=>!isRule(id)))throw new Error('Unknown rule')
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
 return safeData({schemaVersion:1,toolVersion:VERSION,target:root,complete:d.complete&&!bundle.warnings.length,policy,skipped:d.skipped,scannedFiles:d.files.map(f=>f.relativePath),summary:{total:findings.length,bySeverity},findings,warnings:[...d.warnings,...bundle.warnings,...Object.keys(policy).filter(k=>k!=='source').map(k=>({code:'POLICY_RELAXED' as const,filePath:source,message:'Non-default policy: '+k}))],inventory:bundle.inventory})
}
