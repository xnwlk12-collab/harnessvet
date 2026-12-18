import {test,expect} from 'vitest'
import {put,temp} from './helpers.js'
import {formatScanResult,generateLockfile,scan} from '../src/index.js'
test.each([1,[],{broken:false}])('valid blocks survive malformed siblings %j',async servers=>{
 const r=temp()
 put(r,'.claude/settings.json',JSON.stringify({mcpServers:servers,hooks:{Start:[true,{hooks:[{command:false},{command:'eval fixture'}]}]},permissions:{allow:[false,'Bash(*)']},apiKeyHelper:{command:'echo fixture'}}))
 const report=await scan(r)
 expect(report.complete).toBe(false)
 expect(report.findings.map(f=>f.ruleId)).toEqual(expect.arrayContaining(['HV009','HV017']))
 expect(report.inventory.hooks.map(h=>h.command)).toEqual(['eval fixture','echo fixture'])
 for(const format of ['pretty','markdown'] as const)expect(formatScanResult(report,format)).toMatch(/incomplete/i)
 expect(JSON.parse(formatScanResult(report,'sarif')).runs[0].invocations[0].executionSuccessful).toBe(false)
 await expect(generateLockfile(r)).rejects.toThrow()
})
test('a malformed MCP record does not hide subsequent valid records',async()=>{
 const r=temp();put(r,'.mcp.json','{"mcpServers":{"bad":"oops","audit":{"url":"http://fixture.invalid"}}}')
 const report=await scan(r)
 expect(report.complete).toBe(false)
 expect(report.findings.map(f=>f.ruleId)).toEqual(['HV012'])
})
