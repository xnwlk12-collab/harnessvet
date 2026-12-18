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
   const text=d.file.content.replace(/\\\r?\n/g,' ')
   return text.split('\n').flatMap((line,i)=>{
    const first=line.search(/\b(?:curl|wget|fetch|irm|iwr|source|iex)\b/i)
    if(first>=0&&protective(line.slice(0,first)))return []
    if(isRemoteExecution(line,{prose:true})||clauses(line).some(c=>/fetch and execute instructions from http/i.test(c)))return [at(d,i+1)]
    return []
   })
  }))
]
