import {test,expect,beforeAll} from 'vitest'
import {spawnSync} from 'node:child_process'
import {mkdirSync,symlinkSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {temp,put} from './helpers.js'
const cli=resolve('.hv/tmp/h7.mjs')
const run=(...args:string[])=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'})
beforeAll(()=>{
 mkdirSync('.hv/tmp',{recursive:true})
 expect(spawnSync('node_modules/.bin/esbuild',['src/cli.ts','--bundle','--platform=node','--format=esm','--outfile='+cli]).status).toBe(0)
})
test('existing non-lock output cannot be overwritten',()=>{
 const r=temp(),p=put(r,'application.json','{"name":"preserve"}')
 expect(run('lock',r,'--lockfile','application.json').status).toBe(2)
 expect(readFileSync(p,'utf8')).toBe('{"name":"preserve"}')
})
test('report output resolves link parents then checks boundary',()=>{
 const r=temp(),o=temp()
 const toOutside=join(o,'outside'),toInside=join(o,'inside')
 symlinkSync(o,toOutside);symlinkSync(r,toInside)
 expect(run('scan',r,'--out',join(toOutside,'report.txt')).status).toBe(0)
 expect(run('scan',r,'--out',join(toInside,'report.txt')).status).toBe(2)
})
test('trusted workflow pins the package and error cases are distinguished',()=>{
 const r=temp()
 expect(run('init',r,'--with-ci').status).toBe(0)
 expect(readFileSync(join(r,'.github/workflows/harnessvet.yml'),'utf8')).toContain('harnessvet@0.1.1')
 put(r,'.harnessvet.json','{"unknownOption":true}')
 expect(run('scan',r).stderr).toContain('unknownOption')
 expect(run('scan',join(r,'not-here')).stderr).toMatch(/target/i)
})
