import {lstatSync,realpathSync} from 'node:fs'
import {posix,join,relative,resolve} from 'node:path'
import {discoverHarnessFiles,projectScope,compare,isProhibitedPath} from './discovery.js'
import {parseHarnessDocuments,type ParseBundle,type ParsedDocument} from './parsers/index.js'
import {hookCommand} from './parsers/hooks.js'
import {readBounded,isRecord,inside} from './config.js'
import {commands,programName,unwrap,interpreters,shell,type Word} from './commands.js'
import {hash,redact,safeData} from './redaction.js'
import type {HarnessvetConfig,SkippedEntry} from './types.js'
const scriptExt=/\.(?:sh|bash|zsh|fish|js|jsx|ts|tsx|mjs|cjs|py|rb|pl|php|ps1|cmd|bat)$/i
const manager=/^(?:npm|pnpm|yarn|bun)$/
const badScope=(path:string)=>isProhibitedPath(path)
const fixVars=(s:string)=>s.replace(/\$CLAUDE_PROJECT_DIR(?=\/|"\/)|\$\{CLAUDE_PROJECT_DIR(?::-\.)?\}(?=\/|"\/)|\$\(\s*git\s+rev-parse\s+--show-toplevel\s*\)(?=\/|"\/)/g,'.')
const directoryOptions=new Set(['--prefix','--cwd','--dir','-C'])
const managerValueOptions=new Set(['--config','--cache','--userconfig','--globalconfig','--registry','--loglevel','--workspace','--filter','-w','-F','--store-dir','--script-shell','--node-options'])
function packageInvocation(words:readonly Word[]){
 let directory:string|undefined
 for(let i=1;i<words.length;i++){
  const value=words[i]!.value
  if(value==='run'||value==='run-script'){
   const task=words[i+1]?.value==='--'?words[i+2]?.value:words[i+1]?.value
   return task&&!task.startsWith('-')?{task,directory}:undefined
  }
  if(value==='--'||!value.startsWith('-'))return
  const eq=value.indexOf('='),name=eq<0?value:value.slice(0,eq)
  if(directoryOptions.has(name)){
   directory=eq>=0?value.slice(eq+1):words[++i]?.value
   if(!directory||directory.startsWith('-'))return
  }else if(eq<0&&managerValueOptions.has(name)){
   if(!words[++i])return
  }else if(/^-(?:C).+/.test(value))directory=value.slice(2)
 }
}

const noNewlines=(v:string)=>!v.includes('\n')&&!v.includes('\r')&&!v.includes('\0')

function analyze(root:string,bundle:ParseBundle){
 const result=new Set<string>(),unresolved=new Map<string,SkippedEntry>(),visited=new Set<string>()
 const newly:Array<{doc:ParsedDocument;event:string;command:string}>=[]
 const safePath=(base:string,p:string)=>{
  if(!noNewlines(p))return
  const candidate=resolve(root,base,p)
  if(!inside(root,candidate)||candidate===root||badScope(relative(root,candidate)))return
  try{
   const real=realpathSync(candidate)
   if(!inside(root,real)||badScope(relative(root,real)))return
   return {key:relative(root,candidate).split('\\').join('/'),real,stat:lstatSync(real)}
  }catch{return}
 }
 const prohibitedRef=(base:string,p:string)=>{
  if(!noNewlines(p))return
  const candidate=resolve(root,base,p)
  if(!inside(root,candidate)||candidate===root)return
  const key=relative(root,candidate).split('\\').join('/')
  let st
  try{st=lstatSync(candidate)}catch{return}
  if(!st.isFile()&&!st.isSymbolicLink())return
  if(badScope(key))return {key,stat:st}
  try{
   const real=realpathSync(candidate)
   if(!inside(root,real)||badScope(relative(root,real)))return {key,stat:st}
  }catch(e){
   const code=(e as NodeJS.ErrnoException).code
   if(st.isSymbolicLink()&&(code==='ENOENT'||code==='ELOOP'))return {key,stat:st}
   return
  }
 }
 const prohibitedDir=(base:string,p:string)=>{
  if(!noNewlines(p))return
  const candidate=resolve(root,base,p)
  if(!inside(root,candidate)||candidate===root)return
  const key=relative(root,candidate).split('\\').join('/')
  let st
  try{st=lstatSync(candidate)}catch{return}
  if(st.isDirectory()){
   if(badScope(key))return {key,stat:st}
   try{
    const real=realpathSync(candidate)
    if(!inside(root,real)||badScope(relative(root,real)))return {key,stat:st}
   }catch{return}
   return
  }
  if(st.isSymbolicLink()){
   try{
    const real=realpathSync(candidate)
    const realStat=lstatSync(real)
    if(realStat.isDirectory()&&(badScope(key)||!inside(root,real)||badScope(relative(root,real))))return {key,stat:realStat}
   }catch(e){
    const code=(e as NodeJS.ErrnoException).code
    if(code==='ENOENT'||code==='ELOOP')return {key,stat:st}
   }
  }
 }
 function warn(doc:ParsedDocument,token:string){
  const id=hash(redact(token)).slice(0,12),path=doc.file.relativePath+'#reference-'+id
  if(!unresolved.has(path))unresolved.set(path,{path,code:'SCRIPT_UNRESOLVED'})
 }
 function packageScript(doc:ParsedDocument,base:string,task:string,depth:number){
  const pkg=safePath(base,'package.json')
  if(!pkg?.stat.isFile()){
   const blocked=prohibitedRef(base,'package.json')??(base?prohibitedDir('',base):undefined)
   if(blocked)result.add(blocked.key)
   return
  }
  if(depth>8)return
  const key=pkg.key+':'+task
  if(visited.has(key)||visited.size>=8192)return
  visited.add(key)
  try{
   const data:unknown=JSON.parse(readBounded(pkg.real,2*1024*1024,root).toString('utf8'))
   if(!isRecord(data)||!isRecord(data.scripts))return
   for(const name of [task,'pre'+task,'post'+task]){
    if(!Object.hasOwn(data.scripts,name)||typeof data.scripts[name]!=='string')continue
    const event='package-script:'+pkg.key+':'+name,command=data.scripts[name]
    newly.push({doc,event,command})
    fromWords(doc,command,base,depth+1)
   }
  }catch{warn(doc,'package.json:'+pkg.key+':'+task)}
 }
 function fileWord(doc:ParsedDocument,value:string,scope:string,cwd:string,interpreter:boolean,cmd:boolean){
  const token=value.startsWith('-')&&value.includes('=')?value.slice(value.indexOf('=')+1):value
  if(!token||/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(token)||token.startsWith('-'))return
  const looksLocal=scriptExt.test(token)||/^(?:\.\.?\/|~\/)/.test(token)||token.includes('/')
  if(!looksLocal&&!interpreter&&!cmd)return
  if(/[\x60$*?]/.test(token)){
   if(looksLocal)warn(doc,token)
   return
  }
  let found=false
  for(const base of new Set([cwd,scope,''])){
   const file=safePath(base,token)
   if(file?.stat.isFile()){
    const script=scriptExt.test(token),executable=!!(file.stat.mode&0o111)
    if(script||executable||(cmd&&token.includes('/'))){
     result.add(file.key);found=true;continue
    }
    if(interpreter||looksLocal){
     // Read only a descriptor-checked regular in-root file and never execute it.
     if(file.stat.size<=2*1024*1024){
      try{
       const bytes=readBounded(file.real,2*1024*1024,root)
       if(bytes[0]===35&&bytes[1]===33){result.add(file.key);found=true}
      }catch{warn(doc,token)}
     }
    }
    continue
   }
   const blocked=prohibitedRef(base,token)
   if(blocked){
    const script=scriptExt.test(token),executable=!!(blocked.stat.mode&0o111)
    if(blocked.stat.isSymbolicLink()||script||executable||interpreter||(cmd&&token.includes('/'))){
     result.add(blocked.key);found=true
    }
   }
  }
  if(!found&&(scriptExt.test(token)&&(token.includes('/')||interpreter)||cmd&&token.startsWith('./')))warn(doc,token)
 }
 function segment(doc:ParsedDocument,words:readonly Word[],scope:string,cwd:string,depth:number){
  const first=words[0]?.value
  if(!first)return
  const name=programName(first)
  const interpreter=interpreters.test(name)
  if(manager.test(name)){
   const invocation=packageInvocation(words)
   if(invocation){
    const bases=new Set([cwd,scope,''])
    if(invocation.directory!==undefined){
     const dir=invocation.directory
     for(const base of bases){
      const selected=resolve(root,base,dir)===root?{key:'',stat:lstatSync(root)}:safePath(base,dir)
      if(selected?.stat.isDirectory()){packageScript(doc,selected.key,invocation.task,depth);return}
      const blocked=prohibitedDir(base,dir)
      if(blocked){packageScript(doc,blocked.key,invocation.task,depth);return}
     }
     if(dir!=='.')warn(doc,dir)
     return
    }
    for(const base of bases)packageScript(doc,base,invocation.task,depth)
    return
   }
  }
  for(let i=0;i<words.length;i++){
   const w=words[i]!
   const shellBody=w.quoted&&(shell.test(name)&&/^-[A-Za-z]*c[A-Za-z]*$/i.test(words[i-1]?.value??'')||name==='eval')
   if(shellBody&&depth<8){fromWords(doc,w.value,cwd,depth+1);continue}
   fileWord(doc,w.value,scope,cwd,interpreter,i===0)
  }
 }
 function fromWords(doc:ParsedDocument,text:string,scope:string,depth=0){
  if(depth>8)return
  let cwd=scope
  for(const c of commands(fixVars(text))){
   const words=unwrap(c.words)
   if(words[0]?.value==='cd'&&words[1]?.value){
    const path=safePath(cwd,words[1].value)??prohibitedDir(cwd,words[1].value)??safePath('',words[1].value)??prohibitedDir('',words[1].value)
    if(path?.stat.isDirectory())cwd=path.key
    continue
   }
   segment(doc,words,scope,cwd,depth)
  }
 }
 for(const doc of bundle.documents){
  const scope=projectScope(doc.file.relativePath)
  for(const h of doc.hooks)fromWords(doc,h.command,scope)
  for(const m of doc.mcpEntries)if(m.record.command){
   const words=[m.record.command,...m.record.args].map(value=>({value:fixVars(value),quoted:/\s/.test(value)}))
   segment(doc,unwrap(words),scope,scope,0)
  }
 }
 return {paths:[...result],unresolved:[...unresolved.values()],newly}
}
export async function takeSnapshot(directory:string,config:HarnessvetConfig){
 const root=realpathSync(directory)
 let discovery=await discoverHarnessFiles(root,config)
 let bundle=parseHarnessDocuments(discovery.files)
 const {paths,unresolved,newly}=analyze(root,bundle)
 if(paths.length){
  discovery=await discoverHarnessFiles(root,config,paths)
  bundle=parseHarnessDocuments(discovery.files)
 }
 const byPath=new Map(bundle.documents.map(d=>[d.file.relativePath,d]))
 for(const h of newly){
  const doc=byPath.get(h.doc.file.relativePath)
  if(!doc)continue
  hookCommand(doc,h.event,h.command)
  bundle.inventory.hooks.push(safeData({sourceFile:doc.file.relativePath,event:h.event,command:h.command}))
 }
 bundle.inventory.hooks.sort((a,b)=>compare(a.sourceFile,b.sourceFile)||compare(a.event,b.event)||compare(a.matcher??'',b.matcher??'')||compare(a.command,b.command))
 discovery.skipped.push(...unresolved)
 discovery.skipped.sort((a,b)=>compare(a.path,b.path)||compare(a.code,b.code))
 discovery.warnings.push(...unresolved.map(u=>({code:u.code,filePath:u.path,message:'Local script reference could not be resolved statically'})))
 return {discovery,bundle}
}
