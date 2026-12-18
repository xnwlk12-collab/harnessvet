import { resolve, relative, isAbsolute, sep } from 'node:path'
import { constants, lstatSync, realpathSync, openSync, fstatSync, readSync, closeSync } from 'node:fs'
import type { HarnessvetConfig,PolicyReport } from './types.js'

export class ConfigError extends Error {}
export const VERSION = '0.2.1'
export const DEFAULT_CONFIG: Readonly<HarnessvetConfig> = Object.freeze({
  failOn: 'high', exclude: [], ignoreRules: [], ruleSeverity: {},
  allowUntrustedMcpPackages: [], maxFileSizeBytes: 2097152
})
export const severity = ['critical','high','medium','low']
export const isRule = (s:string) => /^HV0(?:0[1-9]|1\d|2[0-4])$/.test(s)
export function isRecord(v:unknown): v is Record<string,unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}
export function inside(root:string,path:string) {
  const part = relative(root,path)
  return part !== '..' && !part.startsWith('..'+sep) && !isAbsolute(part)
}
export function readBounded(path:string,max:number,root?:string) {
  const st=lstatSync(path)
  if (!st.isFile() || st.size>max || (root && !inside(root,realpathSync(path)))) throw new Error('Unsafe or oversized file')
  const fd=openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info=fstatSync(fd)
    if (!info.isFile() || info.size>max || info.dev!==st.dev || info.ino!==st.ino) throw new Error('File changed')
    const b=Buffer.alloc(info.size)
    let offset=0
    while(offset<b.length){
      const count=readSync(fd,b,offset,b.length-offset,null)
      if (!count) throw new Error('Short read')
      offset+=count
    }
    if (fstatSync(fd).size!==offset) throw new Error('Inconsistent file')
    return b
  } finally { closeSync(fd) }
}
export async function loadPolicy(targetDir:string,explicitPath?:string,noConfig=false): Promise<{config:HarnessvetConfig;source:string}> {
  const defaults=structuredClone(DEFAULT_CONFIG)
  if(noConfig){
    if(explicitPath)throw new ConfigError('Incompatible config options')
    return {config:defaults,source:'defaults'}
  }
  const root=realpathSync(targetDir)
  const path=resolve(root,explicitPath??'.harnessvet.json')
  let data:unknown
  try {
    data=JSON.parse(readBounded(path,2*1024*1024,explicitPath?undefined:root).toString('utf8'))
  } catch(error) {
    if (explicitPath===undefined && (error as NodeJS.ErrnoException).code==='ENOENT') return {config:defaults,source:'defaults'}
    throw new ConfigError('Cannot read or parse configuration')
  }
  if(!isRecord(data))throw new ConfigError('Invalid configuration shape')
  const unknown=Object.keys(data).find(k=>!Object.hasOwn(defaults,k))
  if(unknown!==undefined){
    const safe=/^[A-Za-z][A-Za-z0-9_]{0,48}$/.test(unknown)&&!/(?:secret|password|token|apikey|credential)/i.test(unknown)
    throw new ConfigError(safe?'Unknown configuration key: '+unknown:'Unknown configuration key')
  }
  const cfg={...defaults,...data}
  if (![...severity,'none'].includes(cfg.failOn) || !Number.isSafeInteger(cfg.maxFileSizeBytes) ||
      cfg.maxFileSizeBytes<1024 || cfg.maxFileSizeBytes>10*1024*1024 ||
      [cfg.ignoreRules,cfg.exclude,cfg.allowUntrustedMcpPackages].some(a=>!Array.isArray(a)||a.some(v=>typeof v!=='string'||!v.length)) ||
      !cfg.ignoreRules.every(isRule) || !isRecord(cfg.ruleSeverity) ||
      Object.entries(cfg.ruleSeverity).some(([k,v])=>!isRule(k)||!severity.includes(v)))
    throw new ConfigError('Invalid configuration values')
  cfg.ruleSeverity=Object.fromEntries(Object.entries(cfg.ruleSeverity).sort(([a],[b])=>a<b?-1:a>b?1:0))
  return {config:cfg,source:explicitPath?'explicit-config':'.harnessvet.json'}
}
export async function loadConfig(root:string,explicit?:string,noConfig=false){return (await loadPolicy(root,explicit,noConfig)).config}
export function policyReport(cfg:HarnessvetConfig,source:string):PolicyReport{
  return Object.assign({source},Object.fromEntries(Object.entries(cfg).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(DEFAULT_CONFIG[k as keyof HarnessvetConfig]))))
}
