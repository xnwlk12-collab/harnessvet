import {expect,test} from 'vitest'
import {scan,formatScanResult,generateLockfile,verifyLockfile,formatVerifyResult,RULES} from '../src/index.js'
import {temp,put} from './helpers.js'
test('four redacted scan formats; SARIF rules, notifications and locations',async()=>{
 const root=temp(),key='ghp_'+'Q'.repeat(32)
 put(root,'.mcp.json','{ broken '+key)
 const r=await scan(root)
 expect(r.warnings[0]?.code).toBe('PARSE_ERROR')
 expect(r.findings[0]?.ruleId).toBe('HV021')
 for(const f of ['pretty','json','markdown','sarif'] as const){
 const s=formatScanResult(r,f,{noColor:true}); expect(s).not.toContain(key);expect(s).not.toContain('\x1b');expect(s).toContain('HV021')
 }
 const s=JSON.parse(formatScanResult(r,'sarif')),run=s.runs[0]
 expect(s.version).toBe('2.1.0');expect(s.$schema).toBeTruthy();expect(run.tool.driver.rules.length).toBe(24)
 expect(run.results[0].level).toBe('error');expect(run.invocations[0].toolExecutionNotifications[0].descriptor.id).toBe('PARSE_ERROR')
 expect(JSON.parse(formatScanResult(r,'json')).schemaVersion).toBe(1);expect(formatScanResult(r,'markdown')).toContain('|')
})
test('lock requirement and drift integrate with scan public API',async()=>{
 const r=temp();put(r,'AGENTS.md','hello')
 expect((await scan(r)).findings).toEqual([])
 expect((await scan(r,{requireLock:true})).findings[0]?.severity).toBe('high')
 put(r,'harness-lock.json',JSON.stringify(await generateLockfile(r)))
 expect((await scan(r,{requireLock:true})).findings).toEqual([])
 put(r,'AGENTS.md','new')
 expect((await scan(r)).findings[0]?.severity).toBe('low')
 expect((await scan(r,{requireLock:true})).findings[0]?.severity).toBe('high')
 const v=await verifyLockfile(r)
 for(const f of ['pretty','markdown','json'] as const)expect(formatVerifyResult(v,f)).toContain('AGENTS.md')
 expect(RULES).toHaveLength(24)
})
