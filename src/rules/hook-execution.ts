import {at,define,documents,type RuleDefinition,type RuleContext} from './common.js'
import {isRemoteExecution,anyLanguageCommand,shellCommandBody,pythonCommandBody,pythonReadsIntoHttp} from './command-shapes.js'
import {commands,programName,unwrap,interpreters,shell,type Word} from '../commands.js'
const kind='hook-execution'
const sensitive=/(?:^|[=@/ \t"'])\.env\b|(?:~|\$\{?HOME\}?|\/(?:home|Users)\/[^/\s]+|\/root)\/\.(?:ssh|aws)\b|\/etc\/shadow\b|\bid_rsa\b/
function units(s:string,check:(name:string,words:readonly Word[])=>boolean,depth=0,combinedFlag=true):boolean{
 if(depth>6)return false
 for(const unit of commands(s)){
  if(unit.before==='>'||unit.before==='>>'||unit.before==='<')continue
  const words=unwrap(unit.words)
  const name=programName(words[0]?.value??'')
  if(check(name,words))return true
  const body=shell.test(name)?shellCommandBody(name,words.slice(1),combinedFlag):undefined
  if(body&&units(body,check,depth+1))return true
 }
 return false
}
function hooks(ctx:RuleContext,detect:(command:string,combinedFlag?:boolean)=>boolean,language?:(body:string,python:boolean)=>boolean){
 return documents(ctx,d=>{
  const hits=d.hooks.filter(h=>detect(h.command)).map(h=>({...at(d,h.line),detail:h.event}))
  if(d.file.kind==='hook-script'){
   const isLanguage=/\.(?:[cm]?js|tsx?|py|pyw)$/i.test(d.file.relativePath)||/^\s*#![^\n]*(?:\b(?:python(?:[23](?:\.\d+)?)?|node|deno|bun|tsx)\b)/i.test(d.file.content)
   const body=d.file.content
   const python=/\.pyw?$/i.test(d.file.relativePath)||/^\s*#![^\n]*\bpython(?:[23](?:\.\d+)?)?\b/i.test(body)
   if(isLanguage?(language?.(body,python)??anyLanguageCommand(body,python,view=>detect(view.text,!view.literalArgv||view.combinedFlag))):detect(body))hits.push({...at(d),detail:'script'})
  }
  return hits
 })
}
const maxPythonTransferDepth=3
function pythonTransfer(body:string,depth:number):boolean{
 return pythonReadsIntoHttp(body,path=>sensitive.test(path))||
  depth<maxPythonTransferDepth&&anyLanguageCommand(body,true,view=>transfer(view.text,!view.literalArgv||view.combinedFlag,depth+1))
}
function transfer(s:string,combinedFlag=true,pythonDepth=0):boolean{
 return units(s,(n,w)=>{
   if(/^(?:curl|wget|nc|ncat|socat)$/.test(n))return sensitive.test(w.slice(1).map(x=>x.value).join(' '))
   const python=/^python(?:[23](?:\.\d+)?)?$/.test(n)?pythonCommandBody(n,w.slice(1)):undefined
   if(python!==undefined)return pythonTransfer(python,pythonDepth)
   return sensitive.test(w[0]?.value??'')&&/^(?:curl|wget)$/.test(w[1]?.value??'')
 },0,combinedFlag)
}
function destructive(s:string,combinedFlag=true){
 return units(s,(n,w)=>{
  if(n!=='git'&&n!=='rm'&&n!=='chmod'&&n!=='dd')return n==='mkfs'||n.startsWith('mkfs.')
  const args=w.slice(1).map(x=>x.value),flags=args.filter(x=>x.startsWith('-'))
  if(n==='git'&&args[0]==='push')return flags.includes('-f')||flags.includes('--force')
  if(n==='git'&&args[0]==='reset')return flags.includes('--hard')
  if(n==='rm')return flags.some(x=>x==='--recursive'||/^-[A-Za-z]*[rR]/.test(x))&&flags.some(x=>x==='--force'||/^-[a-z]*f/.test(x))
  if(n==='chmod')return args.includes('777')
  return n==='dd'&&args.some(x=>x.startsWith('if='))
 },0,combinedFlag)
}
function tempExecution(s:string,combinedFlag=true){
 const temporary=(v:string)=>/^\/(?:tmp|var\/tmp|dev\/shm)\//.test(v)
 return units(s,(name,words)=>temporary(words[0]?.value??'')||
  (interpreters.test(name)||shell.test(name)||name==='source'||name==='.')&&temporary(words.find((x,i)=>i>0&&!x.value.startsWith('-'))?.value??''),0,combinedFlag)
}
export const HOOK_RULES:readonly RuleDefinition[]=[
 define('HV017','Hook evaluates dynamic content',kind,'critical',78,'Review local scripts and avoid dynamic evaluation.',c=>hooks(c,source=>isRemoteExecution(source),(source,python)=>isRemoteExecution(source,{language:true,python}))),
 define('HV018','Sensitive access with network transfer',kind,'high',200,'Separate credential handling from network tools.',c=>hooks(c,(source,combinedFlag)=>transfer(source,combinedFlag),(source,python)=>
   python?pythonTransfer(source,0):anyLanguageCommand(source,false,view=>transfer(view.text,!view.literalArgv||view.combinedFlag)))),
 define('HV019','Destructive hook operation',kind,'high',78,'Require a manual review for destructive tasks.',c=>hooks(c,destructive)),
 define('HV020','Shared temporary hook location',kind,'medium',427,'Use a private controlled executable path.',c=>hooks(c,tempExecution))
]
