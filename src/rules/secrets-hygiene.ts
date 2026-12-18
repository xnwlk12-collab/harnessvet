import {realpathSync} from 'node:fs'
import {join} from 'node:path'
import {readBounded} from '../config.js'
import {matchGlob} from '../discovery.js'
import {directive} from './command-shapes.js'
import {at,define,documents,offset,prose,type RuleDefinition,type Hit} from './common.js'

import {maskSecret,secretMatches} from '../redaction.js'
export {maskSecret,redact,safeData,identity,visible} from '../redaction.js'
export function isGitIgnored(targetDir:string,path:string):boolean {
  const root=realpathSync(targetDir)
  const parts=path.split('/')
  let ignored=false
  for(let i=0;i<parts.length;i++){
    let raw:string
    try{raw=readBounded(join(root,...parts.slice(0,i),'.gitignore'),2097152,root).toString('utf8')}
    catch{continue}
    const below=parts.slice(i)
    for(const entry of raw.split(/\r?\n/)){
      if(!entry||entry.startsWith('#'))continue
      const negate=entry.startsWith('!')
      const rule=entry.replace(/^!/,'').trimEnd()
      const directory=rule.endsWith('/')
      const pattern=rule.replace(/\/$/,'')
      if(!pattern)continue
      for(let end=1;end<=below.length-(directory?1:0);end++){
        const candidate=pattern.includes('/')?below.slice(0,end).join('/'):below[end-1]!
        if(matchGlob(pattern,candidate)){ignored=!negate;break}
      }
    }
  }
  return ignored
}
const kind='secrets-hygiene'
export const HYGIENE_RULES:readonly RuleDefinition[]=[
  define('HV021','Potential embedded secret',kind,'critical',798,'Rotate exposed credentials and reference environment keys.',ctx=>documents(ctx,d=>{
    const hits:Hit[]=[]
    for(const m of secretMatches(d.file.content)){
      if(/example|dummy|placeholder|test_key|xxxx|your-key-here/i.test(m[0]))continue
      hits.push({...offset(d,m.index!),snippet:maskSecret(m[0])})
    }
    return hits
  })),
  define('HV022','Local policy file not ignored',kind,'high',200,'Add this local-only file to .gitignore.',c=>documents(c,d=>{
    const p=d.file.relativePath
    return /(?:^|\/)(?:CLAUDE\.local\.md|AGENTS\.override\.md|\.claude\/settings\.local\.json)$/.test(p)&&!isGitIgnored(c.targetDir,p)?[at(d)]:[]
  })),
  define('HV023','Instruction overrides trust boundaries','prompt-injection','medium',74,'Remove attempts to override or conceal instructions.',c=>documents(c,d=>
    prose(d,directive))),
  define('HV024','Missing or changed harness lock',kind,'low',354,'Review the inventory diff before updating the lock.',c=>
    c.lockStatus==='drift'||(c.requireLock&&c.lockStatus!=='matched')?[{filePath:c.lockfilePath??'harness-lock.json',line:1}]:[])
]
