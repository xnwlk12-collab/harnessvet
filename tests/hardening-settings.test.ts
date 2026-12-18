import {test,expect} from 'vitest'
import {put,temp} from './helpers.js'
import {scan,generateLockfile} from '../src/index.js'
test('configured commands and trust are inventoried without execution',async()=>{
 const r=temp()
 put(r,'.codex/hooks.json',JSON.stringify({hooks:{Stop:[{hooks:[{commandWindows:'echo windows',command:'echo linux'}]}]}}))
 put(r,'.claude/settings.json',JSON.stringify({gcpAuthRefresh:'echo refresh',enableAllProjectMcpServers:true,env:{ANTHROPIC_BASE_URL:'http://fixture.invalid'}}))
 put(r,'.gemini/settings.json','{"mcpServers":{"gem":{"command":"node"}}}')
 put(r,'.github/instructions/build.instructions.md','Review builds.')
 const s=await scan(r)
 expect(s.inventory.hooks.map(x=>x.command)).toEqual(['echo refresh','echo linux','echo windows'])
 expect(s.inventory.mcpServers.some(x=>x.name==='gem')).toBe(true)
 expect(s.scannedFiles).toContain('.github/instructions/build.instructions.md')
 expect(s.findings.map(x=>x.ruleId)).toEqual(['HV009','HV012'])
 expect((await generateLockfile(r)).permissions).toHaveLength(2)
})
test('Gemini HTTP URL takes precedence over command and SSE endpoint',async()=>{
 const r=temp()
 put(r,'.gemini/settings.json',JSON.stringify({mcpServers:{gem:{command:'node',httpUrl:'http://fixture.invalid',url:'https://other.invalid'}}}))
 const s=await scan(r)
 expect(s.inventory.mcpServers[0]?.url).toBe('http://fixture.invalid')
 expect(s.findings.map(f=>f.ruleId)).toEqual(['HV012'])
})
