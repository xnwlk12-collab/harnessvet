import {test,expect} from 'vitest'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {temp,put} from './helpers.js'
import {safeArgs,safeCommand} from '../src/redaction.js'

const marker='Short'+'Fixture12'
const url='https://example.invalid'
const ref='$'+'{TOKEN}'
const cases:[string,string,string[]][]=[
 ['curl','-H"PRIVATE-TOKEN: '+marker+'"',['-HPRIVATE-TOKEN: '+marker]],
 ['curl','--header="X-Session: '+marker+'"',['--header=X-Session: '+marker]],
 ['curl',"-d'"+JSON.stringify({password:marker})+"'",['-d'+JSON.stringify({password:marker})]],
 ['curl','-uadmin:'+marker,['-uadmin:'+marker]],
 ['curl','--user=admin:'+marker,['--user=admin:'+marker]],
 ['curl','--data='+marker,['--data='+marker]],
 ['curl','--oauth2-bearer '+marker,['--oauth2-bearer',marker]],
 ['curl','--bearer '+marker,['--bearer',marker]],
 ['mysql','-p'+marker,['-p'+marker]],
 ['mysql','-p '+marker,['-p',marker]]
]
test.each(cases)('redacts literal payloads in %s %s',(program,input,args)=>{
 expect(safeCommand(program+' '+input+' '+url)).not.toContain(marker)
 expect(safeArgs(args,program).join(' ')).not.toContain(marker)
})
test('preserves option labels, header names, environment references and ordinary switches',()=>{
 for(const key of ['BEARER','PRIVATE_KEY','PRIVATE-KEY']){
  expect(safeCommand(key+'='+marker+' curl '+url)).toContain(key+'=********')
  expect(safeArgs([key+'='+marker],'curl')).toEqual([key+'=********'])
  expect(safeCommand(key+'='+ref+' curl '+url)).toContain(ref)
 }
 for(const [prog,opt] of [['curl','-d'],['curl','-u'],['mysql','-p'],['curl','--data='],['curl','--user=']] as const){
  expect(safeCommand(prog+' '+opt+ref)).toContain(ref)
  expect(safeArgs([opt+ref],prog).join(' ')).toContain(ref)
 }
 expect(safeCommand('curl --header="Example: '+ref+'"')).toContain(ref)
 expect(safeArgs(['--header=Example: '+ref],'curl').join(' ')).toContain('Example: '+ref)
 for(const c of ['curl --bearer '+ref,'curl -fsSL -X GET -e '+url,'echo pallbearer portable','git log -p','mysql -P3306']){
  expect(safeCommand(c)).toBe(c)
 }
 expect(safeArgs(['-fsSL','-X','-e'],'curl')).toEqual(['-fsSL','-X','-e'])
})
test('CLI reports and stdout lock redact both hook words and MCP argument arrays',()=>{
 const r=temp(),bin=resolve(temp(),'runner.mjs')
 expect(spawnSync('node_modules/.bin/esbuild',['src/cli.ts','--bundle','--platform=node','--format=esm','--outfile='+bin]).status).toBe(0)
 const all=cases.map(([program,input])=>({command:program+' '+input+' '+url}))
 all.push({command:'BEARER='+marker+' curl '+url},{command:'PRIVATE_KEY='+marker+' curl '+url},{command:'curl -d'+ref+' '+url})
 put(r,'.claude/settings.json',JSON.stringify({hooks:{Start:[{hooks:all}]}}))
 put(r,'.mcp.json',JSON.stringify({mcpServers:Object.fromEntries(cases.map(([command,,args],i)=>['fixture'+i,{command,args}]))}))
 for(const args of [['lock',r,'--stdout'],...['json','pretty','markdown','sarif'].map(f=>['scan',r,'--format',f,'--fail-on','none'])]){
  const o=spawnSync(process.execPath,[bin,...args],{encoding:'utf8'})
  expect(o.status,o.stderr).toBe(0)
  expect(o.stdout).not.toBe('')
  expect(o.stdout+o.stderr).not.toContain(marker)
  if(args[0]==='lock')expect(o.stdout).toContain(ref)
 }
})
