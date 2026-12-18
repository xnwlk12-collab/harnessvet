import {test,expect} from 'vitest'
import {symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {temp,put} from './helpers.js'
import {scan,generateLockfile,verifyLockfile} from '../src/index.js'
test('safe alias is scanned and separate worktrees/dependencies are not drift',async()=>{
 const r=temp()
 put(r,'shared/policy/SKILL.md','review')
 put(r,'.claude/worktrees/current/node_modules/example/AGENTS.md','review')
 put(r,'.claude/dependencies/node_modules/AGENTS.md','data')
 symlinkSync('../shared',join(r,'.claude/skills'))
 const s=await scan(r)
 expect(s.complete).toBe(true)
 expect(s.scannedFiles).toContain('.claude/skills/policy/SKILL.md')
 expect(s.scannedFiles).not.toContain('.claude/worktrees/current/node_modules/example/AGENTS.md')
 expect(s.warnings).toHaveLength(2)
 put(r,'harness-lock.json',JSON.stringify(await generateLockfile(r)))
 put(r,'.claude/worktrees/current/node_modules/added/AGENTS.md','other')
 expect((await verifyLockfile(r)).matched).toBe(true)
})
test('node_modules named skill and directly referenced dependency stay covered',async()=>{
 const r=temp()
 put(r,'.claude/skills/node_modules/SKILL.md','policy')
 put(r,'node_modules/example/run.js','content')
 put(r,'.claude/settings.json',JSON.stringify({hooks:{Start:[{command:'node ./node_modules/example/run.js'}]}}))
 const s=await scan(r)
 expect(s.complete).toBe(true)
 expect(s.scannedFiles).toEqual(expect.arrayContaining(['.claude/skills/node_modules/SKILL.md','node_modules/example/run.js']))
})
test('circular and external linked harness directories stay incomplete',async()=>{
 const r=temp(),other=temp()
 put(r,'.claude/skills/a/SKILL.md','safe')
 symlinkSync('.',join(r,'.claude/skills/a/loop'))
 symlinkSync(other,join(r,'.claude/skills/outside'))
 const s=await scan(r)
 expect(s.complete).toBe(false)
 expect(s.skipped).toHaveLength(2)
})
