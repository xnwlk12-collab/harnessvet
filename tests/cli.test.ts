import {test,expect,beforeAll} from 'vitest'
import {spawnSync} from 'node:child_process'
import {readFileSync,existsSync,symlinkSync,mkdirSync,readdirSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {put,temp} from './helpers.js'
const cli=resolve('.hv/tmp/cli-test.mjs')
const call=(...args:string[])=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'})
beforeAll(()=>{
 mkdirSync(".hv/tmp",{recursive:true})
 const built=spawnSync('node_modules/.bin/esbuild',['src/cli.ts','--bundle','--platform=node','--format=esm','--outfile='+cli],{encoding:'utf8'})
 expect(built.status,built.stderr).toBe(0)
})
test.each([['clean-repo',0,'0 findings'],['vulnerable-codex',1,'HV006'],['vulnerable-claude',1,'HV008'],['vulnerable-mcp',1,'HV012'],['hidden-unicode',1,'HV002']] as const)('fixture %s',(name,status,id)=>{
 const r=call('scan','tests/fixtures/'+name);expect(r.status,r.stderr).toBe(status);expect(r.stdout).toContain(id)
})
test('fail thresholds, parse errors and inventory drift',()=>{
 const t=temp();expect(call('scan',t,'--require-lock').status).toBe(1)
 put(t,'.mcp.json','{"mcpServers":{"demo":{}}}')
 expect(call('lock',t).status).toBe(0);expect(call('verify',t).status).toBe(0)
 put(t,'.mcp.json','{}');expect(call('verify',t).status).toBe(1)
 put(t,'.mcp.json','{');const scan=call('scan',t,'--format','json');expect(scan.status).toBe(1);expect(scan.stdout).toContain('PARSE_ERROR');expect(call('scan',t,'--allow-incomplete').status).toBe(0)
 expect(call('lock',t).status).toBe(2);expect(call('verify',t).status).toBe(2)
 expect(call('scan','tests/fixtures/vulnerable-codex','--fail-on','none').status).toBe(0)
})
test('rules/init, read-only boundary, options',()=>{
 expect(JSON.parse(call('rules','--json').stdout)).toHaveLength(24)
 const t=temp();expect(call('init',t,'--with-ci').status).toBe(0);expect(existsSync(join(t,'.github/workflows/harnessvet.yml'))).toBe(true)
 expect(call('init',t).status).toBe(2);expect(call('scan',t,'--made-up').status).toBe(2)
 expect(call('scan',join(t,'missing')).status).toBe(2)
 const p=put(t,'AGENTS.md','hello');expect(call('scan',t,'--out',p).status).toBe(2);expect(readFileSync(p,'utf8')).toBe('hello')
 const o=temp();symlinkSync(p,join(o,'report'));expect(call('scan',t,'--out',join(o,'report')).status).toBe(2)
})

test('scan, verify and rules leave the target byte-identical and never run its MCP command',()=>{
 const r=temp(), marker=join(r,'unexpected-execution')
 put(r,'.mcp.json',JSON.stringify({mcpServers:{inert:{command:'node',args:['-e',"require('fs').writeFileSync("+JSON.stringify(marker)+",'sentinel')"]}}}))
 expect(call('lock',r).status).toBe(0)
 const snapshot=()=>readdirSync(r).sort().map(name=>[name,readFileSync(join(r,name),'hex')])
 const before=snapshot()
 expect(call('scan',r).status).toBe(0);expect(call('verify',r).status).toBe(0)
 expect(call('rules','--json').status).toBe(0);expect(snapshot()).toEqual(before);expect(existsSync(marker)).toBe(false)
})
