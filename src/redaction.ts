import {createHash} from 'node:crypto'
import {commands,programName,shell,type Word} from './commands.js'
const keyPattern=/(?<![\p{L}\p{N}_])(?:sk-(?:(?:proj|ant|svcacct|admin)-[A-Za-z0-9_-]{16,}|[A-Za-z0-9]{20,}(?![A-Za-z0-9_-]))|(?:ghp_|gho_|github_pat_|glpat-|npm_|pypi-|hf_)[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{30,})/gu
const pemStart=/-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/g
const pemEnd=/-----END (?:[A-Z0-9]+ )?PRIVATE KEY-----/g
export function* secretMatches(text:string){
 for(const m of text.matchAll(new RegExp(pemStart.source+'|'+keyPattern.source,'gu')))yield m
}
export const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
export const envReference=/^(?:\$\{[A-Za-z_][A-Za-z0-9_]*\}|\$[A-Za-z_][A-Za-z0-9_]*)$/
export function maskSecret(raw:string){
 return raw.startsWith('-----BEGIN ')||raw.length<=12?'********':raw.slice(0,4)+'****'+raw.slice(-4)
}
const hidden='********'
const masked=(s:string)=>envReference.test(s)?s:hidden
const sensitive=/(?:token|password|passwd|secret|credential|api[-_]?key|access[-_]?key|authorization|cookie|private[-_]?key|(?:^|[-_])bearer(?:$|[-_])|auth(?:$|[-_]))/i
const payloadOption=/^(?:-d|--data(?:-[\w-]+)?|--json|--form|--user|--cookie|--proxy-user|-u|--key)$/
const header=/^([A-Za-z][A-Za-z0-9-]{0,80}):\s*([\s\S]*)$/
const refs=/^(?:[.~]?[\\/]|\.\.[\\/]|[A-Za-z]:[\\/]|[A-Za-z0-9_.-]+[\\/])[A-Za-z0-9_./\\ ~-]+$/
const packageId=/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+(?:@(?:v?\d+(?:\.\d+){0,2}(?:[-+][a-z0-9.-]+)?|latest)|==\d+(?:\.\d+){0,2})?$/i
const safeWords=new Set(['true','false','stdio','http','https','sse','json','yaml','text','debug','info','warn','error','auto','none','localhost','production','development','test'])
function opaque(s:string){
 if(s.length<22||/^(?:sha256:)?[0-9a-f]{7,128}$/i.test(s)||/^v?\d+\.\d+\.\d+[-+.\w]*$/i.test(s))return false
 if(!/^[A-Za-z0-9_~+=.%/-]+$/.test(s))return false
 let lower=0,upper=0,num=0,symbol=0
 for(let i=0;i<s.length;i++){
  const c=s.charCodeAt(i)
  if(c>=97&&c<=122)lower++
  else if(c>=65&&c<=90)upper++
  else if(c>=48&&c<=57)num++
  else symbol++
 }
 return (lower>0&&upper>0&&(num>0||symbol>0))||(num>=5&&(lower+upper)>=5)||(symbol===0&&s.length>=32&&new Set(s).size>=16)
}
function removeKeys(s:string){
 if(!s.includes('-----BEGIN '))return s.replace(keyPattern,maskSecret)
 let start=0,cur=0,out=''
 const begin=new RegExp(pemStart.source,'g'),end=new RegExp(pemEnd.source,'g')
 for(let m=begin.exec(s);m;m=begin.exec(s)){
  if(m.index<cur)continue
  out+=s.slice(start,m.index).replace(keyPattern,maskSecret)+hidden
  end.lastIndex=begin.lastIndex
  const last=end.exec(s)
  start=cur=last?end.lastIndex:s.length
  begin.lastIndex=cur
 }
 return out+s.slice(start).replace(keyPattern,maskSecret)
}
function sanitizeUrl(u:string){
 const m=u.match(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/)
 if(!m)return u
 const [_,prefix,auth,path,query,fragment]=m
 const at=auth!.lastIndexOf('@')
 const head=at<0?auth:auth!.slice(0,at).includes(':')?hidden+':'+hidden+'@'+auth!.slice(at+1):hidden+'@'+auth!.slice(at+1)
 const cleanPath=path!.split('/').map(part=>{
  let decoded=part;try{decoded=decodeURIComponent(part)}catch{}
  return opaque(decoded)?hidden:removeKeys(part)
 }).join('/')
 const queryOut=query?.slice(1).split('&').map(pair=>{
  const i=pair.indexOf('=')
  return i<0?masked(pair):removeKeys(pair.slice(0,i))+'='+masked(pair.slice(i+1))
 }).join('&')
 const fragmentOut=fragment?masked(fragment.slice(1)):''
 return prefix!+head!+cleanPath+(query?'?'+queryOut:'')+(fragment?'#'+fragmentOut:'')
}
const urls=(s:string)=>s.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi,sanitizeUrl)
export function redact(s:string){return urls(removeKeys(s))}
function stripHeader(s:string){
 const m=header.exec(s)
 if(!m)return
 const content=m[2]!,auth=/^(Bearer|Basic|Token|Digest)\s+(\S+)$/i.exec(content)
 return m[1]+': '+(auth?auth[1]+' '+masked(auth[2]!):masked(content))
}
function credential(v:string){return stripHeader(v)??masked(v)}
const passwordProgram=(program:string)=>/^(?:mysql|mariadb)$/.test(programName(program))
function attachedPayload(v:string,program:string):[string,string]|undefined{
 if(v.startsWith('--')){
  const equal=v.indexOf('=')
  if(equal<0)return
  const option=v.slice(0,equal),value=v.slice(equal+1)
  if(option==='--header')return [option+'=',credential(value)]
  if(payloadOption.test(option)||sensitive.test(option))return [option+'=',masked(value)]
 }else if(v.length>2&&v[0]==='-'){
  const option=v.slice(0,2),value=v.slice(2)
  if(option==='-H')return [option,credential(value)]
  if(option==='-d'||option==='-u'||option==='-p'&&passwordProgram(program))return [option,masked(value)]
 }
}
function named(v:string){
 const i=v.indexOf('=')
 if(i<=0)return
 const key=v.slice(0,i)
 if(!/^[\w-]+$/.test(key)||!sensitive.test(key))return
 return key+'='+masked(v.slice(i+1))
}
function stringValue(v:string){return envReference.test(v)?v:opaque(v)?hidden:redact(v)}
export function safeArgs(args:string[],program=''){
 let mode:'header'|'secret'|'option'|undefined
 return args.map((v,i)=>{
  if(mode){
   const prev=mode;mode=undefined
   if(!v.startsWith('-')||prev!=='option')return prev==='header'?credential(v):prev==='secret'?masked(v):safeArg(v,false)
  }
  const attached=attachedPayload(v,program)
  if(attached)return attached.join('')
  const inline=named(v)
  if(inline)return inline
  if(/^--?[\w-]+=/.test(v)){
   const p=v.indexOf('='),option=v.slice(0,p),val=v.slice(p+1)
   return option+'='+safeArg(val,false)
  }
  if(/^--?[\w-]+$/.test(v)){
   if(v==='-H'||v==='--header')mode='header'
   else if(payloadOption.test(v)||sensitive.test(v)||v==='-p'&&passwordProgram(program))mode='secret'
   else if(/^--/.test(v)&&!/^--(?:yes|quiet|verbose|offline|no-[\w-]+)$/.test(v))mode='option'
   return v
  }
  return safeArg(v,i===0||v.includes('@')||v.includes('==')||/^@\w/.test(v))
 })
}
function safeArg(v:string,positional:boolean){
 if(envReference.test(v))return v
 if(/^[a-z][a-z0-9+.-]*:\/\//i.test(v))return sanitizeUrl(v)
 if(refs.test(v))return v.split(/[\\/]/).some(opaque)?hidden:redact(v)
 if(/^(?:sha256:)?[a-f0-9]{7,64}$/i.test(v)||/^\d{1,5}(?:\.\d{1,5}){0,3}$/.test(v)||safeWords.has(v))return v
 const safePkg=positional&&packageId.test(v)
 return safePkg?stringValue(v):hidden
}
const render=(w:Word,v:string)=>w.quoted?JSON.stringify(v):v
export function safeCommand(original:string,depth=0):string{
 const text=redact(original)
 if(depth>=4)return hidden
 const segments=commands(text)
 if(!segments.length)return text
 let touched=text!==original
 const maskedSegments=segments.map(seg=>{
  let headerArg=false,secretArg=false,program='',shellArg=false
  const words=seg.words.map(w=>{
   const v=w.value
   let safe=v
   let attached:[string,string]|undefined
   if(headerArg){safe=credential(v);headerArg=false}
   else if(secretArg){safe=masked(v);secretArg=false}
   else if(shellArg){safe=safeCommand(v,depth+1);shellArg=false}
   else if((attached=attachedPayload(v,program))){
    const [prefix,value]=attached
    if(v!==prefix+value)touched=true
    return prefix+render(w,value)
   }
   else if(v==='-H'||v==='--header')headerArg=true
   else if(payloadOption.test(v)||v==='-p'&&passwordProgram(program))secretArg=true
   else if(/^--?[A-Za-z0-9_-]+$/.test(v)&&sensitive.test(v))secretArg=true
   else if(shell.test(programName(program))&&/^-[A-Za-z]*c[A-Za-z]*$/.test(v))shellArg=true
   else if(named(v)!==undefined)safe=named(v)!
   else if(/^\{\s*["']/u.test(v))safe=hidden
   else if(stripHeader(v)!==undefined&&w.quoted)safe=stripHeader(v)!
   else safe=stringValue(v)
   if(!program&&!/^[\w-]+=/.test(v))program=v
   if(v!==safe)touched=true
   return render(w,safe)
  })
  return words.join(' ')+(seg.after?' '+seg.after:'')
 })
 return touched?maskedSegments.join(' '):text
}
export const identity=(s:string)=>{
 const clean=visible(removeKeys(s))
 return clean===s?s:clean+'~'+hash(s).slice(0,12)
}
export function visible(s:string){
 return s.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu,ch=>'\\u{'+ch.codePointAt(0)!.toString(16)+'}')
}
const idFields=new Set(['name','path','filePath','sourceFile','lockfilePath','target'])
export function safeData<T>(data:T):T{
 function visit(v:unknown,field=''):unknown{
  if(typeof v==='string')return visible(idFields.has(field)?identity(v):field==='command'?safeCommand(v):field==='value'?stringValue(v):redact(v))
  if(Array.isArray(v))return v.map(x=>visit(x,field==='scannedFiles'?'path':''))
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[visible(identity(k)),visit(x,k)]))
  return v
 }
 return visit(data) as T
}
