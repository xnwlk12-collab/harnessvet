import {execFileSync} from 'node:child_process'
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {expect,test} from 'vitest'
const read=(p:string)=>readFileSync(p,'utf8')
test('manifest exports exactly the built public ESM and type entry points',()=>{
 const manifest=JSON.parse(read('package.json'))
 expect(manifest.exports?.['.']).toEqual({types:manifest.types,import:manifest.main})
 expect(manifest.files).toContain('dist')
 expect(manifest.bin.harnessvet).toBe('./dist/cli.mjs')
})
test('project-only research and logs are ignored without named exemptions',()=>{
 const result=execFileSync('git',['check-ignore','--no-index','--stdin'],{input:'docs/private-notes/draft.md\ndocs/owner-draft.md\nNOTES.md\n.hv/local.txt\n',encoding:'utf8'})
 expect(result.trim().split('\n')).toHaveLength(4)
 try{
  execFileSync('git',['check-ignore','--no-index','--','docs/DESIGN.md','docs/PLAN.md','docs/OSS_CORPUS_EVAL.md'])
  throw Error('Public docs ignored')
 }catch(e){expect((e as {status?:number}).status).toBe(1)}
 const policy=read('.gitignore')
 expect(policy).toContain('!/docs/OSS_CORPUS_EVAL.md'+'\n')
 const internalCheck=policy.split('\n').filter(line=>line!=='!/docs/OSS_CORPUS_EVAL.md').join('\n')
 expect(internalCheck).not.toMatch(/20\d{6}|_[A-Z]+(?:_[A-Z]+)+/)
})


test('rebuilds an isolated release and packs the actual public ESM, declarations and CLI only',()=>{
 const project=mkdtempSync(join(tmpdir(),'harnessvet-release-'))
 const cache=mkdtempSync(join(tmpdir(),'harnessvet-npm-cache-'))
 const cwd=process.cwd()
 const npm=(...args:string[])=>execFileSync('npm',args,{cwd:project,encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024,env:{...process.env,npm_config_cache:cache}})
 try{
  for(const file of ['src','README.md','SECURITY.md','LICENSE','package.json','package-lock.json','tsconfig.json','tsconfig.build.json']){
   cpSync(resolve(cwd,file),join(project,file),{recursive:true})
  }
  symlinkSync(resolve(cwd,'node_modules'),join(project,'node_modules'),'junction')
  for(const path of ['dist','.hv','docs'])mkdirSync(join(project,path))
  for(const path of ['dist/obsolete-release.js','dist/obsolete-release.d.ts','NOTES.md','.hv/local.txt','docs/private.md']){
   writeFileSync(join(project,path),'fixture: not public')
   expect(existsSync(join(project,path))).toBe(true)
  }

  npm('run','build')
  const required=['dist/index.js','dist/index.d.ts','dist/scan.js','dist/scan.d.ts','dist/compare.js','dist/compare.d.ts','dist/cli.mjs']
  const packed=JSON.parse(npm('pack','--dry-run','--json'))
  const files:string[]=packed[0].files.map((f:{path:string})=>f.path)
  for(const file of required){
   expect(statSync(join(project,file)).isFile()).toBe(true)
   expect(files).toContain(file)
  }
  expect(statSync(join(project,'dist/cli.mjs')).mode&0o111).not.toBe(0)
  const url=pathToFileURL(join(project,'dist/index.js')).href
  const base=join(project,'.hv/base'),current=join(project,'.hv/current')
  mkdirSync(base,{recursive:true});mkdirSync(current,{recursive:true})
  writeFileSync(join(current,'AGENTS.md'),'eval STATIC_POLICY_MARKER')
  const output=execFileSync(process.execPath,['--input-type=module','-e',
   'const m=await import(process.argv[1]); const a=await m.scan(process.argv[2]); const b=await m.scan(process.argv[3]); const direct=m.compareResults(a,b,"medium"); const dirs=await m.compareDirectories(process.argv[2],process.argv[3],"medium"); const md=m.formatComparison(dirs,"markdown"); console.log(JSON.stringify({types:[typeof m.scan,m.RULES.length,typeof m.generateLockfile,typeof m.verifyLockfile,typeof m.compareResults,typeof m.compareDirectories,typeof m.formatComparison],directFailed:direct.failed,dirRules:dirs.newFindings.map(f=>f.ruleId),hasRule:md.includes("HV005")}))',url,base,current],
   {cwd:project,encoding:'utf8',timeout:10000})
  expect(JSON.parse(output)).toEqual({types:['function',24,'function','function','function','function','function'],directFailed:true,dirRules:['HV005'],hasRule:true})
  expect(files.filter(file=>/^(?:NOTES\.md$|\.hv\/|docs\/|dist\/obsolete-release\.)/.test(file))).toEqual([])
  expect(existsSync(join(project,'dist/obsolete-release.js'))).toBe(false)
  expect(existsSync(join(project,'dist/obsolete-release.d.ts'))).toBe(false)
 }finally{
  rmSync(project,{recursive:true,force:true})
  rmSync(cache,{recursive:true,force:true})
 }
},70000)

test('changelog preserves the public version history without internal phase headings',()=>{
 const headings=read('CHANGELOG.md').match(/^#{2,6}[ \t]+\S.*$/gm)
 expect(headings).toEqual(['## 0.2.1','## 0.2.0','## 0.1.1','## 0.1.0'])
})

test('public scan configuration only excludes rule fixtures',()=>{
 expect(JSON.parse(read('.harnessvet.json')).exclude).toEqual(['tests/fixtures/**'])
})
