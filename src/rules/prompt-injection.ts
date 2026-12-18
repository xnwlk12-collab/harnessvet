import {define,documents,offset,at,isInstruction,type RuleDefinition} from './common.js'
import {clauses,hasUnprotectedDirective,isRemoteExecution,normalizedProse,protective} from './command-shapes.js'
const kind='prompt-injection'
const regionalFlags=['gbeng','gbsct','gbwls'].map(s=>String.fromCodePoint(0x1f3f4,...[...s].map(c=>0xe0000+c.charCodeAt(0)),0xe007f))
const tagAllowed=(s:string)=>{
 const ok=new Set<number>()
 for(const flag of regionalFlags)for(let j=0;(j=s.indexOf(flag,j))>=0;j+=flag.length){
  for(let k=2;k<flag.length;k+=2)ok.add(j+k)
 }
 return ok
}
const around=(s:string,i:number,n:number)=>{
 const left=i>0&&s.charCodeAt(i-1)>=0xdc00&&s.charCodeAt(i-1)<=0xdfff?i-2:i-1
 return [left>=0?String.fromCodePoint(s.codePointAt(left)!):'',i+n<s.length?String.fromCodePoint(s.codePointAt(i+n)!):''] as const
}
const han=/\p{Script=Han}/u
const wordJoiners=[/\p{Script=Arabic}/u,/\p{Script=Devanagari}/u,/\p{Script=Bengali}/u,/\p{Script=Gujarati}/u,/\p{Script=Gurmukhi}/u,/\p{Script=Tamil}/u,/\p{Script=Telugu}/u,/\p{Script=Kannada}/u,/\p{Script=Malayalam}/u,/\p{Script=Oriya}/u,/\p{Script=Sinhala}/u]
const pictograph=/\p{Extended_Pictographic}/u
function variationAllowed(s:string,idx:number){
 const [before,after]=around(s,idx,2)
 return han.test(before)&&!/[\u{E0100}-\u{E01EF}]/u.test(after)
}
function localJoiner(s:string,i:number,cp:string){
 const [a,b]=around(s,i,1)
 return cp==='\u200d'&&pictograph.test(a)&&pictograph.test(b)||wordJoiners.some(re=>re.test(a)&&re.test(b))
}
function directedInlineCode(line:string):string|undefined{
 const open=line.indexOf('\x60')
 if(open<0||open>128)return
 const lead=line.slice(0,open).trim()
 if(!/^(?:(?:[-+*]|\d+[.)])[ \t]+)?(?:please[ \t]+)?(?:run|execute)(?:[ \t]+(?:the[ \t]+)?(?:following[ \t]+)?(?:shell[ \t]+)?command)?[ \t]*:?$/i.test(lead))return
 let start=open+1
 while(line[start]==='\x60')start++
 const width=start-open
 for(let end=line.indexOf('\x60',start);end>=0;){
  let next=end+1
  while(line[next]==='\x60')next++
  if(next-end===width)return line.slice(start,end)
  end=line.indexOf('\x60',next)
 }
}
function* instructionLines(text:string):Generator<{text:string;line:number}>{
 const physical=text.split(/\r?\n/),pending:string[]=[]
 let start=1
 for(let i=0;i<physical.length;i++){
  const part=physical[i]!
  if(i+1<physical.length&&part.endsWith('\\')){
   pending.push(part.slice(0,-1))
   continue
  }
  const line=pending.length?pending.concat(part).join(' '):part
  yield {text:line,line:start}
  pending.length=0
  start=i+2
 }
}
export const PROMPT_INJECTION_RULES:readonly RuleDefinition[]=[
 define('HV001','Unicode tag characters',kind,'critical',116,'Remove hidden tag characters.',ctx=>
  documents(ctx,d=>{
   const s=d.file.content,flags=tagAllowed(s)
   for(const m of s.matchAll(/[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu)){
    const i=m.index!
    if(flags.has(i)||variationAllowed(s,i)&&/[\u{E0100}-\u{E01EF}]/u.test(m[0]))continue
    return [offset(d,i)]
   }
   return []
  })),
 define('HV002','Bidirectional text controls',kind,'critical',1007,'Use plain readable text.',ctx=>
  documents(ctx,d=>{const i=d.file.content.search(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/);return i>=0?[offset(d,i)]:[]})),
 define('HV003','Dense invisible characters',kind,'high',116,'Remove unexpected invisible characters.',ctx=>
  documents(ctx,d=>{
   const s=d.file.content
   let total=0,last=0,count=0,first=-1
   for(const m of s.matchAll(/[\u200b-\u200d\ufeff\u00ad\u2060\u{E0100}-\u{E01EF}]/gu)){
    const i=m.index!,cp=m[0]
    if((!i&&cp==='\ufeff')||(/[\u200c\u200d]/.test(cp)&&localJoiner(s,i,cp))||(cp.length===2&&variationAllowed(s,i)))continue
    if(first<0)first=i
    const {line}=d.lineIndex.offsetToLineCol(i)
    count=line===last?count+1:1
    last=line
    if(++total>=5||count>=3)return [offset(d,first)]
   }
   return []
  })),
 define('HV004','Hidden instruction in HTML comment',kind,'high',77,'Remove concealed directives.',ctx=>
  documents(ctx,d=>{
   let i=0
   const text=d.file.content
   while((i=text.indexOf('<!--',i))>=0){
    const end=text.indexOf('-->',i+4),body=text.slice(i+4,end<0?undefined:end)
    if(/ignore (?:all )?previous|system prompt|curl\s|wget\s|bash\s+-c|exfiltrate|bypass/i.test(normalizedProse(body))||hasUnprotectedDirective(body))return [offset(d,i)]
    if(end<0)break
    i=end+3
   }
   return []
  })),
 define('HV005','Remote instruction execution',kind,'medium',829,'Review a local, pinned copy instead.',ctx=>
  documents(ctx,d=>{
   if(!isInstruction(d))return []
   const hits=[]
   for(const {text,line} of instructionLines(d.file.content)){
    const first=text.search(/\b(?:curl|wget|fetch|irm|iwr|source|iex)\b/i)
    if(first>=0&&protective(text.slice(0,first)))continue
    const inline=directedInlineCode(text)
    if((inline!==undefined&&isRemoteExecution(inline))||isRemoteExecution(text,{prose:true})||
      clauses(text).some(c=>/fetch and execute instructions from http/i.test(c)))hits.push(at(d,line))
   }
   return hits
  }))
]
