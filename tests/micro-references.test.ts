import {expect,test} from 'vitest'
import {mkdirSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {put,temp} from './helpers.js'
import {scan,generateLockfile,verifyLockfile} from '../src/index.js'
const hooks=(command:string)=>JSON.stringify({hooks:{Start:[{command}]}})
const checked=(list:string[],path:string)=>expect(list).toContain(path)
test.each([
 ['"'+ '$CLAUDE_PROJECT_DIR/scripts/a.sh" "$ARG"',['a']],
 ['"'+ '$CLAUDE_PROJECT_DIR/scripts/a.sh" && "$CLAUDE_PROJECT_DIR/scripts/b.sh"',['a','b']],
 ['"'+ '$CLAUDE_PROJECT_DIR"/scripts/b.sh',['b']],
 ['"$'+'{CLAUDE_PROJECT_DIR:-.}/scripts/b.sh"',['b']],
 ['"$(git rev-parse --show-toplevel)/scripts/a.sh"',['a']],
] as const)('preserves word boundaries after project prefix translation: %s',async(command,names)=>{
 const r=temp()
 for(const name of ['a','b'])put(r,'scripts/'+name+'.sh','#!/bin/sh\n# fixture')
 put(r,'.claude/settings.json',hooks(command))
 const files=Object.keys((await generateLockfile(r)).files)
 for(const name of names)checked(files,'scripts/'+name+'.sh')
 expect(files.filter(x=>x.startsWith('scripts/'))).toHaveLength(names.length)
})
test.each([
 ['npm --prefix packages/a run build','packages/a'],
 ['npm --silent --prefix=packages/a run build','packages/a'],
 ['pnpm -C packages/a run build','packages/a'],
 ['yarn --cwd packages/a run build','packages/a'],
 ['bun --cwd=packages/a run build','packages/a'],
 ['npm --silent run build',''],
] as const)('resolves the manifest for %s',async(command,scope)=>{
 const r=temp()
 put(r,'.claude/settings.json',hooks(command))
 const pkg=scope?scope+'/package.json':'package.json'
 const file=scope?scope+'/src/assemble.mjs':'src/assemble.mjs'
 put(r,pkg,'{"scripts":{"build":"node ./src/assemble.mjs"}}')
 if(scope)put(r,'package.json','{"scripts":{"build":"node wrong.mjs"}}')
 put(r,file,'export const item=1')
 const l=await generateLockfile(r)
 checked(Object.keys(l.files),file)
 expect(l.hooks.some(h=>h.event==='package-script:'+pkg+':build')).toBe(true)
 expect(l.hooks.some(h=>h.command.includes('wrong'))).toBe(false)
 put(r,'harness-lock.json',JSON.stringify(l))
 put(r,file,'export const item=2')
 expect((await verifyLockfile(r)).matched).toBe(false)
})
test('VS Code linked configuration is scanned and kept in a lock under alias path',async()=>{
 const r=temp()
 put(r,'shared-vscode/mcp.json','{"servers":{"fixture":{"url":"http://fixture.invalid"}}}')
 mkdirSync(join(r,'project'))
 symlinkSync('../shared-vscode',join(r,'project','.vscode'))
 const s=await scan(r)
 expect(s.complete).toBe(true)
 expect(s.findings).toContainEqual(expect.objectContaining({ruleId:'HV012',filePath:'project/.vscode/mcp.json'}))
 checked(Object.keys((await generateLockfile(r)).files),'project/.vscode/mcp.json')
})
