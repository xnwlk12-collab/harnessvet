// Static shell tokens. No expansion, execution or host shell is involved.
export interface Word {readonly value:string;readonly quoted:boolean}
export interface StaticCommand {readonly words:readonly Word[]; readonly before:string; readonly after:string}
const metachar=';&|<>()\n'
const cacheLimit=4096
const byteLimit=8192
const wordBudget=65536
const shortCache=new Map<string,{result:readonly StaticCommand[];weight:number}>()
let cachedWords=0
export function commands(text:string):readonly StaticCommand[]{
 const cacheable=text.length<=byteLimit&&Buffer.byteLength(text,'utf8')<=byteLimit
 if(cacheable){
  const hit=shortCache.get(text)
  if(hit)return hit.result
 }
 const result=parseCommands(text)
 Object.freeze(result)
 if(!cacheable)return result
 const weight=1+result.reduce((total,c)=>total+1+c.words.length,0)
 while(shortCache.size&&(shortCache.size>=cacheLimit||cachedWords+weight>wordBudget)){
  const key=shortCache.keys().next().value!
  cachedWords-=shortCache.get(key)!.weight
  shortCache.delete(key)
 }
 shortCache.set(text,{result,weight})
 cachedWords+=weight
 return result
}
function parseCommands(text:string):StaticCommand[]{
 const result:StaticCommand[]=[]
 const ordinary=/[^ \t\r\n"'\\$#;&|<>()]+/y
 let words:Word[]=[],before='',word='',quoted=false,active=false
 const push=()=>{if(active)words.push(Object.freeze({value:word,quoted}));word='';quoted=false;active=false}
 const flush=(after:string)=>{
  push()
  if(words.length)result.push(Object.freeze({words:Object.freeze(words),before,after}))
  words=[];before=after
 }
 for(let i=0;i<text.length;){
  const c=text[i++]!
  if(c==='\\'&&(text[i]==='\n'||text[i]==='\r'&&text[i+1]==='\n')){i+=text[i]==='\r'?2:1;continue}
  if(c==='"'||c==="'"){
   active=true;quoted=true
   while(i<text.length){
    const n=text[i++]!
    if(n===c)break
    if(c==='"'&&n==='\\'&&i<text.length){if(text[i]==='\n'||text[i]==='\r'&&text[i+1]==='\n'){i+=text[i]==='\r'?2:1;continue}word+=text[i++]!}
    else word+=n
   }
   continue
  }
  if(c==='$'&&text[i]==='{'){
   active=true;word+=c+text[i++]!
   while(i<text.length){
    const n=text[i++]!;word+=n;if(n==='}')break
   }
   continue
  }
  if(metachar.includes(c)){
   if((c==='|'||c==='&'||c==='>'||c==='<')&&text[i]===c){i++;flush(c+c)}
   else flush(c)
   continue
  }
  if(c===' '||c==='\t'||c==='\r'){push();continue}
  if(c==='\\'&&i<text.length&&/[\s"'\\;&|]/.test(text[i]!)){active=true;word+=text[i++]!;continue}
  if(c==='#'&&!active){while(i<text.length&&text[i]!=='\n')i++;continue}
  ordinary.lastIndex=i-1
  const plain=ordinary.exec(text)
  if(plain){active=true;word+=plain[0];i=ordinary.lastIndex;continue}
  active=true;word+=c
 }
 flush('')
 return result
}
export const programName=(s:string)=>s.split(/[\\/]/).at(-1)!.toLowerCase().replace(/\.(?:cmd|exe)$/,'')
export const interpreters=/^(?:bash|sh|dash|zsh|ksh|fish|node|deno|bun|perl|ruby|php|python(?:[23](?:\.\d+)?)?|pwsh|powershell|uv)$/
export const shell=/^(?:bash|sh|dash|zsh|ksh|fish|pwsh|powershell|cmd)$/
export const wrapper=/^(?:sudo|env|command|exec|nohup|time)$/
export function unwrap(words:readonly Word[]){
 let i=0
 while(i<words.length){
  const v=words[i]!.value
  if(/^[A-Za-z_][\w]*=/.test(v)||wrapper.test(programName(v))||(i>0&&v.startsWith('-'))){i++;continue}
  break
 }
 return i===0?words:words.slice(i)
}
