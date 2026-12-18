import {test,expect} from 'vitest'
import {symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {temp,put} from './helpers.js'
import {generateLockfile,scan} from '../src/index.js'
test('locks inspected links, skipped targets, binary scripts, and scripts referenced by MCP',async()=>{
 const r=temp(),other=temp()
 put(r,'docs/copy.txt','source')
 symlinkSync('docs/copy.txt',join(r,'AGENTS.md'))
 symlinkSync(put(other,'g.txt','outer'),join(r,'GEMINI.md'))
 put(r,'.claude/hooks/vendor/tool',Buffer.from([1,0,2]))
 put(r,'scripts/runner.mjs','console.log("hello")')
 put(r,'.mcp.json',JSON.stringify({mcpServers:{reader:{command:'node',args:['./scripts/runner.mjs']}}}))
 const l=await generateLockfile(r)
 expect(Object.keys(l.files)).toEqual(['.claude/hooks/vendor/tool','.mcp.json','AGENTS.md','scripts/runner.mjs'])
 expect(l.skipped?.find(x=>x.path==='GEMINI.md')).toMatchObject({target:'outside'})
 expect(JSON.stringify(l)).not.toContain(other)
 expect((await scan(r)).complete).toBe(false)
})
