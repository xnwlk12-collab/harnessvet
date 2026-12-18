import {test,expect} from 'vitest'
import {temp,put} from './helpers.js'
import {scan,formatScanResult,generateLockfile} from '../src/index.js'
test('non-secret identifiers are preserved and credential contexts are masked',async()=>{
 const r=temp(),id='.claude/skills/task-configuration-deployment-queue/SKILL.md',token='private-'+ 'ArgBlob42'
 put(r,id,'See task-configuration-deployment-queue.')
 put(r,'.mcp.json',JSON.stringify({mcpServers:{local:{command:'node',args:['--token',token],url:'https://user:'+token+'@example.invalid/a?session='+token}}}))
 const report=await scan(r)
 expect(report.findings.find(f=>f.ruleId==='HV021')).toBeUndefined()
 const lock=await generateLockfile(r)
 expect(Object.keys(lock.files)).toContain(id)
 expect(JSON.stringify(lock)).not.toContain(token)
 for(const f of ['json','pretty','sarif','markdown'] as const)expect(formatScanResult(report,f)).not.toContain(token)
})
test('control characters in names cannot create a new output line',async()=>{
 const r=temp(),name='test\n::error::text'
 put(r,name+'/AGENTS.md','Hi\u202e')
 expect(formatScanResult(await scan(r),'pretty')).not.toMatch(/^::error/m)
})
test('literal display escape and unusual filename keep separate lock identities',async()=>{
 const r=temp()
 put(r,'repo\\u{a}/AGENTS.md','same contents')
 put(r,'repo\n/AGENTS.md','same contents')
 const lock=await generateLockfile(r)
 expect(Object.keys(lock.files)).toHaveLength(2)
 expect(Object.keys(lock.files).some(k=>k.includes('\n'))).toBe(false)
})
