import {test,expect} from 'vitest'
import {bundle} from './data.js'
import {runRules} from '../src/rules/index.js'
import {DEFAULT_CONFIG} from '../src/config.js'
const ids=(spec:object,allow:string[]=[])=>runRules({targetDir:'.',config:{...DEFAULT_CONFIG,allowUntrustedMcpPackages:allow},
  bundle:bundle('.mcp.json',JSON.stringify({mcpServers:{source:spec}}))}).map(f=>f.ruleId)
test.each(['npx -y @org/fixture','npx demo@latest','uvx demo','pipx run demo','bunx demo'])('floating %s',s=>{
  const [command,...args]=s.split(' ')
  expect(ids({command,args})).toContain('HV011')
})
test.each(['npx -y @org/fixture@1.2.3','uvx demo==0.4.0','pipx run demo==2.0.1'])('exact pin %s',s=>{
  const [command,...args]=s.split(' ')
  expect(ids({command,args})).toEqual([])
})
test('allowlist affects only HV011',()=>{
  expect(ids({command:'npx',args:['-y','@org/fixture'],env:{NODE_OPTIONS:'flag'}},['@org/*'])).toEqual(['HV016'])
})
test.each(['127.0.0.1','localhost','[::1]'])('local exception %s',host=>{
  expect(ids({url:'http://'+host+':8888'})).toEqual([])
})
test('HTTP non-loopback is always flagged',()=>{
  expect(ids({url:'http://10.0.0.5'})).toEqual(['HV012'])
})
test('HTTPS auth and public IP policies',()=>{
  const headers={'aUtHoRiZaTiOn':'token'}
  expect(ids({url:'https://fixture.invalid'})).toContain('HV013')
  expect(ids({url:'https://203.0.113.10',headers})).toContain('HV013')
  for(const host of ['fixture.invalid','192.168.1.10','172.20.0.2','169.254.1.2','[fe80::2]'])expect(ids({url:'https://'+host,headers})).toEqual([])
})
test('shell, sensitive path and injected environment',()=>{
  expect(ids({command:'bash',args:['-c','/etc','~/.ssh'],env:{LD_PRELOAD:'marker'}})).toEqual(['HV014','HV015','HV016'])
})
