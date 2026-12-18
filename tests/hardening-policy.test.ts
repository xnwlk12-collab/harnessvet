import {test,expect} from 'vitest'
import {temp,put} from './helpers.js'
import {scan,generateLockfile,verifyLockfile,formatScanResult} from '../src/index.js'
test('active policy is visible, locked, and can be ignored',async()=>{
 const r=temp()
 put(r,'.codex/config.toml','approval_policy="never"')
 put(r,'harness-lock.json',JSON.stringify(await generateLockfile(r)))
 put(r,'.harnessvet.json','{"ignoreRules":["HV007"],"maxFileSizeBytes":4096}')
 const report=await scan(r)
 expect(report.policy.ignoreRules).toEqual(['HV007'])
 expect(report.findings.map(f=>f.ruleId)).not.toContain('HV007')
 expect(formatScanResult(report,'sarif')).toContain('POLICY_RELAXED')
 expect((await verifyLockfile(r)).matched).toBe(false)
 expect((await scan(r,{noConfig:true})).findings.map(f=>f.ruleId)).toContain('HV007')
})
