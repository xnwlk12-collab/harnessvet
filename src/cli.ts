#!/usr/bin/env node
import {compareDirectories,formatComparison} from './compare.js'
import {parseArgs} from 'node:util'
import {resolve,dirname,join,basename} from 'node:path'
import {realpathSync,lstatSync,writeFileSync,mkdirSync,renameSync,unlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {scan,generateLockfile,verifyLockfile,formatScanResult,formatVerifyResult,formatRules,RULES} from './index.js'
import type {ScanFormat,VerifyFormat} from './types.js'
import {DEFAULT_CONFIG,VERSION,loadConfig,severity,inside,ConfigError} from './config.js'
import {serializeLockfile,lockPath,readLockfile,LockfileError} from './lockfile.js'

class CliError extends Error {}
const allowed:Record<string,string[]>={compare:['base','format','fail-on','exclude'],scan:['format','fail-on','config','ignore-rule','require-lock','lockfile','out','no-color','allow-incomplete','no-config'],verify:['format','config','lockfile','no-config'],lock:['config','lockfile','stdout','no-config'],rules:['json','category'],init:['with-ci','force']}
function replace(path:string,data:string,force:boolean){
 const st=lstatSync(path,{throwIfNoEntry:false})
 if(st&&(!force||!st.isFile()))throw new Error('Refusing to overwrite file')
 if(!force){writeFileSync(path,data,{flag:'wx',mode:0o644});return}
 const tmp=join(dirname(path),'.harnessvet-'+randomUUID())
 writeFileSync(tmp,data,{flag:'wx',mode:0o644})
 try{renameSync(tmp,path)}catch(e){unlinkSync(tmp);throw e}
}
async function main(args:string[]){
 const command=args.shift()
 if(command==='--version'){console.log(VERSION);return 0}
 if(command==='--help'){console.log('harnessvet scan|lock|verify|rules|init [path] [options]\nharnessvet compare [path] --base <directory> [--exclude <glob>]... [--format pretty|json|markdown] [--fail-on critical|high|medium|low|none]');return 0}
 if(!command||!Object.hasOwn(allowed,command))throw new Error('Unknown command')
 const defs=Object.fromEntries(allowed[command]!.map(k=>[k,{type:(['allow-incomplete','no-config','stdout','json','force','with-ci','no-color','require-lock'].includes(k)?'boolean':'string') as 'boolean'|'string',multiple:k==='ignore-rule'||k==='exclude'}]))
 const {values:v,positionals:p}=parseArgs({args,options:defs,allowPositionals:true,strict:true})
 const str=(k:string)=>typeof v[k]==='string'?v[k] as string:undefined
 if(p.length>(command==='rules'?0:1))throw new Error('Unexpected positional argument')
 if(command==='rules'){
  const category=str('category');if(category&&!RULES.some(r=>r.category===category))throw new Error('Invalid category')
  console.log(formatRules(!!v.json,category));return 0
 }
 let root:string
 try{root=realpathSync(resolve(p[0]??'.'))}catch{throw new CliError('Target directory does not exist or is not accessible')}
 if(!lstatSync(root).isDirectory())throw new CliError('Target is not a directory')
 const file=str('lockfile'),config=str('config'),opts={noConfig:!!v['no-config'],...(file?{lockfile:file}:{}),...(config?{config}:{})}
 if(command==='init'){
  const cfg=join(root,'.harnessvet.json'),workflow=join(root,'.github/workflows/harnessvet.yml')
  for(const path of [cfg,...v['with-ci']?[workflow]:[]]){
   if(lstatSync(path,{throwIfNoEntry:false})&&(!v.force||!lstatSync(path).isFile()))throw new Error('Existing configuration')
  }
  if(v['with-ci']){
   for(const dir of [join(root,'.github'),dirname(workflow)]){
    if(!lstatSync(dir,{throwIfNoEntry:false}))mkdirSync(dir)
    if(realpathSync(dir)!==dir||!lstatSync(dir).isDirectory())throw new Error('Unsafe workflow directory')
   }
   // 공식 저장소의 공개 커밋에 고정해 레지스트리 이름과 대상 저장소의 실행 파일을 신뢰하지 않는다.
   replace(workflow,`name: HarnessVet
on: [push, pull_request]
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version: '24'
          package-manager-cache: false
      - uses: xnwlk12-collab/harnessvet@2253cd91f46d5cd07aaa590b57ebadbc35b77f57
        with:
          no-config: 'true'
          fail-on: high
          upload-sarif: 'false'
`,!!v.force)
  }
  replace(cfg,JSON.stringify(DEFAULT_CONFIG,null,2)+'\n',!!v.force);return 0
 }
 if(command==='lock'){
  const data=serializeLockfile(await generateLockfile(root,opts))
  if(v.stdout)process.stdout.write(data)
  else{
   const path=lockPath(root,file)
   if(path===join(root,'.harnessvet.json')||!path.endsWith('.json'))throw new LockfileError('Unsafe lock filename')
   if(lstatSync(path,{throwIfNoEntry:false}))await readLockfile(path)
   replace(path,data,true)
  }
  return 0
 }
 const format=str('format')??'pretty'
 if(!(command==='scan'?['pretty','json','markdown','sarif']:['pretty','json','markdown']).includes(format))throw new Error('Invalid format')
 if(command==='compare'){
  const path=str('base'),fail=str('fail-on')??'high'
  if(!path)throw new CliError('Specify a base directory with --base')
  if(![...severity,'none'].includes(fail))throw new CliError('Invalid failure threshold')
  let base:string
  try{
   base=realpathSync(resolve(path))
   if(!lstatSync(base).isDirectory())throw new Error()
  }catch{throw new CliError('Base directory does not exist or is not accessible')}
  const exclude=(v.exclude as string[]|undefined)??[]
  if(exclude.some(pattern=>!pattern.trim()))throw new CliError('Empty exclusion pattern')
  const result=await compareDirectories(base,root,fail as import('./types.js').FailOn,exclude)
  console.log(formatComparison(result,format as VerifyFormat))
  return result.failed?1:0
 }
 if(command==='verify'){
  const result=await verifyLockfile(root,opts);console.log(formatVerifyResult(result,format as VerifyFormat));return result.matched?0:1
 }
 const cfg=await loadConfig(root,config,opts.noConfig),fail=str('fail-on')??cfg.failOn
 if(![...severity,'none'].includes(fail))throw new CliError('Invalid failure threshold')
 const ignore=v['ignore-rule'] as string[]|undefined
 const r=await scan(root,{...opts,...(str('fail-on')?{failOn:fail as import('./types.js').FailOn}:{}),requireLock:!!v['require-lock'],...(ignore?{ignoreRules:ignore}:{})})
 const output=formatScanResult(r,format as ScanFormat,{noColor:!!v['no-color']})+'\n',out=str('out')
 if(out){
  try{
   const given=resolve(out),path=join(realpathSync(dirname(given)),basename(given))
   if(inside(root,path))throw new Error()
   replace(path,output,false)
  }catch{throw new CliError('Report destination must be a new file outside the scanned root')}
 }else process.stdout.write(output)
 return (!r.complete&&!v['allow-incomplete'])||fail!=='none'&&r.findings.some(f=>severity.indexOf(f.severity)<=severity.indexOf(fail))?1:0
}
main(process.argv.slice(2)).then(code=>{process.exitCode=code},(e:unknown)=>{
 const message=e instanceof CliError||e instanceof ConfigError||e instanceof LockfileError?e.message:'Invalid command arguments or inaccessible input'
 process.stderr.write('harnessvet: '+message+'\n')
 process.exitCode=2
})
