import {test,expect} from 'vitest'
import {symlinkSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {put,temp} from './helpers.js'
import {DEFAULT_CONFIG} from '../src/config.js'
import {classifyHarnessFile as kind,discoverHarnessFiles as discover,matchGlob} from '../src/discovery.js'

test('all harness kinds use exact path casing',()=>{
  const groups={
    'codex-config':['.codex/config.toml','codex.toml'],
    'claude-settings':['.claude/settings.local.json','.claude/settings.json'],
    'mcp-config':['.mcp.json','mcp.json','.cursor/mcp.json','.vscode/mcp.json','.codex/mcp.json'],
    'agent-instructions':['sub/AGENTS.md','CLAUDE.local.md','deep/x/GEMINI.md','AGENTS.override.md','.cursorrules','.windsurfrules','.github/copilot-instructions.md'],
    'agent-skill':['.agents/skills/a/SKILL.md','.claude/skills/a/b/SKILL.md','.claude/commands/a.md','.claude/agents/b/c.md','.cursor/rules/a.mdc'],
    'hook-script':['.claude/hooks/pre','.agents/hooks/a/b','.codex/hooks/x.sh']
  }
  for(const [type,paths] of Object.entries(groups))for(const p of paths)expect(kind(p)).toBe(type)
  for(const p of ['README.md','agents.md','lib/config.toml','.claude/not-hooks/a'])expect(kind(p)).toBeNull()
})
test('globs operate on path components',()=>{
  expect(matchGlob('**/x?.md','x1.md')).toBe(true)
  expect(matchGlob('src/**/x?.md','src/a/b/x1.md')).toBe(true)
  expect(matchGlob('src/*.md','src/a/file.md')).toBe(false)
})
test('sort, SHA and exclusions', async()=>{
  const root=temp()
  for(const dir of ['z','a','.git','node_modules','dist','vendor','.venv','build','target','custom/sub'])put(root,dir+'/AGENTS.md','ok')
  const {files}=await discover(root,{...DEFAULT_CONFIG,exclude:['custom/**']})
  expect(files.map(x=>x.relativePath)).toEqual(['a/AGENTS.md','z/AGENTS.md'])
  expect(files[0]?.sha256).toMatch(/^[a-f0-9]{64}$/)
})
test('loop and outside link never traversed',async()=>{
  const r=temp(),outside=temp()
  put(outside,'AGENTS.md','external')
  symlinkSync(r,join(r,'loop'))
  symlinkSync(outside,join(r,'outside'))
  const result=await discover(r,DEFAULT_CONFIG)
  expect(result.files).toHaveLength(0)
  expect(result.warnings.map(w=>w.code)).toEqual(['SYMLINK_SKIPPED','OUT_OF_ROOT_SKIPPED'])
})
test('skip oversized files, but inspect configuration with NUL and warn within first 8 KiB',async()=>{
  const r=temp()
  put(r,'AGENTS.md',Buffer.alloc(2097153,65))
  put(r,'CLAUDE.md','a'.repeat(8191)+'\0')
  put(r,'GEMINI.md','a'.repeat(8192)+'\0')
  mkdirSync(join(r,'empty'))
  const data=await discover(r,DEFAULT_CONFIG)
  expect(data.warnings.map(w=>w.code)).toEqual(['FILE_TOO_LARGE','BINARY_SKIPPED'])
  expect(data.files.map(f=>f.relativePath)).toEqual(['CLAUDE.md','GEMINI.md'])
})
