import {test,expect} from 'vitest'
import {put,temp} from './helpers.js'
import {scan,generateLockfile,verifyLockfile} from '../src/index.js'
import {unlinkSync} from 'node:fs'
test('nested surfaces and script paths appear in complete attestation',async()=>{
 const r=temp(),p='zones/builders/'
 const paths=[p+'.claude/settings.json',p+'.claude/commands/opt.md',p+'.codex/config.toml',p+'.codex/mcp.json',p+'.mcp.json',p+'.cursor/rules/build.mdc',p+'.vscode/mcp.json',p+'bin/safe.mjs']
 paths.forEach(x=>put(r,x,x.endsWith('.json')?'{}':''))
 const payload=JSON.stringify({hooks:{Start:[{command:'node bin/safe.mjs'}]}})
 put(r,paths[0]!,payload)
 const l=await generateLockfile(r)
 expect(Object.keys(l.files)).toEqual(paths.sort())
 put(r,'harness-lock.json',JSON.stringify(l))
 expect((await verifyLockfile(r)).matched).toBe(true)
 unlinkSync(put(r,p+'.gitignore',''))
 put(r,p+'.claude/settings.local.json','{}')
 expect((await verifyLockfile(r)).matched).toBe(false)
 expect((await scan(r,{requireLock:true})).findings).toContainEqual(expect.objectContaining({ruleId:'HV024',severity:'high'}))
})
