import {realpathSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {isRecord,loadPolicy,policyReport,inside,VERSION,readBounded} from './config.js'
import {type DiscoveredFile} from './discovery.js'
import {type ParseBundle} from './parsers/index.js'
import type {HarnessLockfile,VerifyResult,DiffBucket,LockOptions,ScanWarning,SkippedEntry,PolicyReport} from './types.js'
import {takeSnapshot} from './snapshot.js'
import {safeData,identity,visible} from './rules/secrets-hygiene.js'

export class LockfileError extends Error {}
export function lockPath(root:string,name='harness-lock.json'){
  const base=realpathSync(root), path=resolve(base,name)
  if(path===base||!inside(base,path)||realpathSync(dirname(path))!==dirname(path))throw new LockfileError('Unsafe lock path')
  return path
}
export function buildLockfileFromBundle(bundle:ParseBundle,files:DiscoveredFile[],version:string,skipped:SkippedEntry[]=[],policy:PolicyReport={source:'defaults'}):HarnessLockfile{
  const fileMap=Object.fromEntries(files.map(f=>[visible(identity(f.relativePath)),{sha256:f.sha256,kind:f.kind}]))
  if(Object.keys(fileMap).length!==files.length)throw new LockfileError('Lock path collision')
  return {schemaVersion:1,generatedBy:'harnessvet@'+version,files:fileMap,policy:safeData(policy),skipped:safeData(skipped),...bundle.inventory}
}
export function serializeLockfile(lock:HarnessLockfile){return JSON.stringify(lock,null,2)+'\n'}
export async function readLockfile(path:string):Promise<HarnessLockfile>{
  try{
    const v:unknown=JSON.parse(readBounded(path,10*1024*1024).toString('utf8'))
    const strings=(x:unknown)=>Array.isArray(x)&&x.every(y=>typeof y==='string')
    const row=(x:unknown,fields:string[])=>isRecord(x)&&fields.every(k=>typeof x[k]==='string')
    if(!isRecord(v)||v.schemaVersion!==1||typeof v.generatedBy!=='string'||!isRecord(v.files)||
      !Object.values(v.files).every(x=>isRecord(x)&&typeof x.sha256==='string'&&/^[0-9a-f]{64}$/.test(x.sha256)&&['codex-config','codex-hooks','gemini-config','claude-settings','mcp-config','agent-instructions','agent-skill','hook-script'].includes(String(x.kind)))||
      !Array.isArray(v.mcpServers)||!v.mcpServers.every(x=>row(x,['sourceFile','name','transport'])&&strings(x.args)&&strings(x.envKeys))||
      !Array.isArray(v.permissions)||!v.permissions.every(x=>row(x,['sourceFile','agent','key','value']))||
      !Array.isArray(v.hooks)||!v.hooks.every(x=>row(x,['sourceFile','event','command'])))throw new Error()
    if(v.skipped!==undefined&&(!Array.isArray(v.skipped)||!v.skipped.every(x=>row(x,['path','code']))))throw new Error()
    return {...v,skipped:v.skipped??[],policy:v.policy??{source:'defaults'}} as unknown as HarnessLockfile
  }catch{throw new LockfileError('Invalid or missing harness lock')}
}
function bucket<T>(a:T[],b:T[],key:(x:T)=>string):DiffBucket<T>{
  const x=new Map(a.map(i=>[key(i),i])),y=new Map(b.map(i=>[key(i),i]))
  return {added:b.filter(i=>!x.has(key(i))),removed:a.filter(i=>!y.has(key(i))),modified:b.flatMap(i=>{
    const before=x.get(key(i));return before!==undefined&&JSON.stringify(before)!==JSON.stringify(i)?[{before,after:i}]:[]
  })}
}
export function diffLockfile(old:HarnessLockfile,now:HarnessLockfile,lockfilePath:string,warnings:ScanWarning[]):VerifyResult{
  const files=(l:HarnessLockfile)=>Object.entries(l.files).map(([path,rec])=>({path,...rec}))
  const result={skipped:bucket(old.skipped,now.skipped,i=>i.path),files:bucket(files(old),files(now),i=>i.path),
    mcpServers:bucket(old.mcpServers,now.mcpServers,i=>JSON.stringify([i.sourceFile,i.name])),
    permissions:bucket(old.permissions,now.permissions,i=>JSON.stringify([i.sourceFile,i.agent,i.key,i.value])),
    hooks:bucket(old.hooks,now.hooks,i=>JSON.stringify([i.sourceFile,i.event,i.matcher??'',i.command]))}
  const policyChanged=JSON.stringify(old.policy)!==JSON.stringify(now.policy)
  return {schemaVersion:1,lockfilePath,policyChanged,matched:!policyChanged&&Object.values(result).every(b=>!b.added.length&&!b.removed.length&&!b.modified.length),...result,warnings}
}
async function current(root:string,o:LockOptions){
  const {config,source}=await loadPolicy(root,o.config,o.noConfig)
  const {discovery:d,bundle:b}=await takeSnapshot(root,config)
  if(b.warnings.length)throw new LockfileError('Harness parse error: cannot attest to an incomplete inventory')
  return {lock:buildLockfileFromBundle(b,d.files,VERSION,d.skipped,policyReport(config,source)),warnings:d.warnings}
}
export async function generateLockfile(root:string,o:LockOptions={}){return (await current(root,o)).lock}
export async function verifyLockfile(root:string,o:LockOptions={}){
  const path=lockPath(root,o.lockfile), a=await readLockfile(path),b=await current(root,o)
  return diffLockfile(a,b.lock,o.lockfile??'harness-lock.json',b.warnings)
}
