import {expect,test} from 'vitest'
import {sample,bundle} from './data.js'
import {stripJsonc,buildLineIndex} from '../src/parsers/text-doc.js'
import {parseHarnessDocuments} from '../src/parsers/index.js'
test('JSONC preserves escaped strings and rejects malformed comments',()=>{
  const input='{"url":"https://example.org/*x*/,]", //ok\n"a":[1,/*a*/],"b":"a\\"//",}'
  expect(JSON.parse(stripJsonc(input))).toEqual({url:'https://example.org/*x*/,]',a:[1],b:'a"//'})
  expect(()=>stripJsonc('{} /*')).toThrow()
  expect(buildLineIndex('a\nbc').offsetToLineCol(3)).toEqual({line:2,column:2})
})
test('Codex profiles, workspace permissions and MCP auth',()=>{
  const item=bundle('.codex/config.toml','sandbox_mode="read-only"\n[profiles.ci]\napproval_policy="on-request"\n[profiles.ci.sandbox_workspace_write]\nnetwork_access=true\n[mcp_servers.docs]\nurl="https://example.org"\nbearer_token_env_var="TOKEN"')
  expect(item.inventory.permissions.map(x=>x.key)).toEqual(['profiles.ci.approval_policy','profiles.ci.sandbox_workspace_write.network_access','sandbox_mode'])
  expect(item.documents[0]?.mcpEntries[0]?.hasAuthConfig).toBe(true)
})
test('Claude permissions and event hooks',()=>{
  const cmd={hooks:[{type:'command',command:'npm test'}]}
  const data=bundle('.claude/settings.json',JSON.stringify({permissions:{allow:['X','Y'],ask:['B'],deny:['A'],defaultMode:'default'},hooks:{PreToolUse:[cmd],PostToolUse:[cmd]}}))
  expect(data.inventory.permissions).toHaveLength(5)
  expect(data.inventory.hooks.map(h=>h.event)).toEqual(['PostToolUse','PreToolUse'])
})
test('both MCP schemas, auth and sorted public inventory',()=>{
  const raw=JSON.stringify({env:{Z:'private',A:'other'},headers:{Authorization:'value'},command:'node',args:['server.js']})
  const b=parseHarnessDocuments([sample('.vscode/mcp.json','{"servers":{"z":'+raw+',},}'),sample('.mcp.json','{"mcpServers":{"a":'+raw+'}}')])
  expect(b.inventory.mcpServers.map(x=>x.name)).toEqual(['a','z'])
  expect(b.inventory.mcpServers[0]?.envKeys).toEqual(['A','Z'])
  expect(JSON.stringify(b.inventory)).not.toContain('private')
  expect(b.documents[0]?.mcpEntries[0]?.hasAuthConfig).toBe(true)
})
test.each(['.codex/config.toml','.claude/settings.json','.mcp.json'])('broken %s keeps source without leaking parser input',path=>{
  const b=bundle(path,'[\nprivate')
  expect(b.warnings[0]?.code).toBe('PARSE_ERROR')
  expect(JSON.stringify(b.warnings)).not.toContain('private')
  expect(b.documents[0]?.lineIndex.lines[1]).toBe('private')
})
