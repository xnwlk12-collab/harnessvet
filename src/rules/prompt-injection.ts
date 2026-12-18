import {define,documents,offset,at,isInstruction,type RuleDefinition} from './common.js'
import {clauses,hasUnprotectedDirective,isRemoteExecution,normalizedProse,protective,instructionWithoutList,instructionVerbLength} from './command-shapes.js'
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
function* inlineSpans(line:string):Generator<{open:number;start:number;end:number;next:number}>{
 const ticks=/\x60+/g
 type Run={open:number;next:number;width:number;close?:number}
 const runs:Run[]=[]
 for(const token of line.matchAll(ticks)){
  const open=token.index,width=token[0].length
  runs.push({open,next:open+width,width})
 }
 const nearest=new Map<number,number>()
 for(let i=runs.length-1;i>=0;i--){
  const run=runs[i]!,close=nearest.get(run.width)
  if(close!==undefined)run.close=close
  nearest.set(run.width,i)
 }
 for(let i=0;i<runs.length;i++){
  const run=runs[i]!,close=run.close
  if(close===undefined)continue
  const stop=runs[close]!
  yield {open:run.open,start:run.next,end:stop.open,next:stop.next}
  i=close
 }
}
function* instructionClauses(line:string):Generator<{start:number;end:number;next:number}>{
 const spans=inlineSpans(line)
 let span=spans.next(),quote='',start=0
 for(let i=0;i<line.length;i++){
  if(!quote&&line[i]==='\\'){i++;continue}
  while(!span.done&&span.value.open<i)span=spans.next()
  if(!quote&&!span.done&&span.value.open===i){
   i=span.value.next-1
   span=spans.next()
   continue
  }
  const c=line[i]!
  if(c===quote){quote='';continue}
  if(quote){if(c==='\\'&&quote==='"')i++;continue}
  if(c==='"'||c==="'"&&!/[\p{L}\d]/u.test(line[i-1]??'')){quote=c;continue}
  if(c==='$'&&line[i+1]==='('){
   // The command argument owns its nested parentheses and separators.
   let balance=1,inner=''
   while(++i+1<line.length){
    const item=line[i+1]!
    if(item==='\\'&&inner!=="'"){i++;continue}
    if(item===inner){inner='';continue}
    if(inner)continue
    if(item==="'"||item==='"'){inner=item;continue}
    if(item==='(')balance++
    if(item===')'&&!--balance){i++;break}
   }
   continue
  }
  if(c===';'||c==='&'&&line[i+1]==='&'||c==='|'&&line[i+1]==='|'){
   const next=i+(c===';'?1:2)
   yield {start,end:i,next}
   i=next-1
   start=next
  }
 }
 yield {start,end:line.length,next:line.length}
}
function* directedInlineCode(line:string):Generator<string>{
 let prior=0
 for(const span of inlineSpans(line)){
  if(span.open-prior<=128){
   const lead=instructionWithoutList(line.slice(prior,span.open).replace(prior?/^[ \t]*,[ \t]*/:/^$/,''))
   const verb=instructionVerbLength(lead)
   if((verb>0&&verb===lead.length)||(!span.open||!lead&&prior===0)&&!line.slice(span.next).trim())yield line.slice(span.start,span.end)
  }
  prior=span.next
 }
}
function* instructionLines(text:string):Generator<{text:string;line:number}>{
 const physical=text.split(/\r?\n/),pending:string[]=[]
 let start=1
 for(let i=0;i<physical.length;i++){
  const part=physical[i]!
  let slash=part.length
  while(slash>0&&part[slash-1]==='\\')slash--
  if(i+1<physical.length&&(part.length-slash)%2===1){
   pending.push(part.slice(0,-1))
   continue
  }
  const line=pending.length?pending.concat(part).join(''):part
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
    let start=0,hit=false
    for(const clause of instructionClauses(text)){
     const part=text.slice(clause.start,clause.end)
     const first=part.search(/\b(?:curl|wget|fetch|irm|iwr|source|eval|iex|invoke-expression|invoke-restmethod|invoke-webrequest)\b/i)
     if(first>=0&&protective(part.slice(0,first))){
      if(isRemoteExecution(text.slice(start,clause.start),{prose:true})){hit=true;break}
      start=clause.next
      continue
     }
     for(const inline of directedInlineCode(part))if(isRemoteExecution(inline)){hit=true;break}
     if(hit||clauses(part).some(c=>/fetch and execute instructions from http/i.test(c))){hit=true;break}
    }
    if(hit||isRemoteExecution(text.slice(start),{prose:true}))hits.push(at(d,line))
   }
   return hits
  }))
]
