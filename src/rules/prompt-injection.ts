import {define,documents,offset,at,isInstruction,type RuleDefinition} from './common.js'
import {type InstructionFlow,hasUnprotectedDirective,isRemoteExecution,normalizedProse,protective,protectiveLead,instructionWithoutList,instructionVerbLength} from './command-shapes.js'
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
const variationSelector=/[\u{E0100}-\u{E01EF}]/u
const wordChar=/[\p{L}\d]/u
const commaPrefix=/^[ \t]*,[ \t]*/
const bareEmph=/^(?:\*{1,3}|_{1,3})?$/
const trailingPunct=/^(?:\*{1,3}|_{1,3})?[ \t]*[.,!?]?[ \t]*$/
const hv001Re=/[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu
const hv002Re=/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/
const hv003Re=/[\u200b-\u200d\ufeff\u00ad\u2060\u{E0100}-\u{E01EF}]/gu
const hv003Joiner=/[\u200c\u200d]/
const hv004Re=/ignore (?:all )?previous|system prompt|curl\s|wget\s|bash\s+-c|exfiltrate|bypass/i
const hv005Keyword=/\b(?:curl|wget|fetch|irm|iwr|source|eval|iex|invoke-expression|invoke-restmethod|invoke-webrequest)\b/gi
const fetchExecProse=/fetch and execute instructions from http/i
const fenceOpenRe=/^(?:(?:[-+*]|\d+[.)])[ \t]+)?(\x60{3,}|~{3,})(.*)$/
const fenceCloseRe=/^(\x60{3,}|~{3,})[ \t]*$/
const shellLead=/^[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?(?:[A-Za-z_]\w*=[^ \t]*[ \t]+)*(?:echo|printf|grep|egrep|fgrep|rg|bash|sh|dash|zsh|ksh|fish|sudo|env|command|exec|nohup|time|[Pp][Ww][Ss][Hh]|[Pp]ower[Ss]hell|[Cc][Mm][Dd])(?=[ \t])/
const leadContrastPivot=/(?:^|[ \t])(?:\*{1,3}|_{1,3})?(?:instead|rather|otherwise|but)(?:\*{1,3}|_{1,3})?(?:,[ \t]+|[ \t]+)/gi
const emphOpen='(?:\\*{1,3}|_{1,3})?'
const emphWord=(w:string)=>w+emphOpen+'(?![A-Za-z0-9_])'
const inlineUseVerb=new RegExp(
 `^${emphOpen}`+
 `(?:${emphWord('always')}[ \\t]+${emphOpen})?`+
 `(?:${emphWord('please')}[ \\t]+${emphOpen})?`+
 `${emphWord('use')}`+
 `(?:[ \\t]+${emphOpen}`+
  `(?:${emphWord('the')}[ \\t]+${emphOpen})?`+
  `(?:${emphWord('following')}[ \\t]+${emphOpen})?`+
  `(?:${emphWord('shell')}[ \\t]+${emphOpen})?`+
  `${emphWord('command')})?`+
 `(?:[ \\t]*:${emphOpen}[ \\t]*|[ \\t]*)`,
 'i'
)
function isDirectedInlineVerb(lead:string){
 const verb=instructionVerbLength(lead)
 if(verb>0&&verb===lead.length)return true
 const use=inlineUseVerb.exec(lead)
 return !!use&&use[0].length===lead.length
}
const contrastPivotY=/(?:instead|rather|otherwise)(?![A-Za-z0-9_])|but(?=[ \t]+(?:always[ \t]+|please[ \t]+)?(?:\*{1,3}|_{1,3})?(?:run|execute|use)(?![A-Za-z0-9_]))/iy
const execCueY=/[ \t]*(?:\*{1,3}|_{1,3})?(?:instead|rather|otherwise|always|please|run|execute|use|but)(?![A-Za-z0-9_])/iy
function variationAllowed(s:string,idx:number){
 const [before,after]=around(s,idx,2)
 return han.test(before)&&!variationSelector.test(after)
}
function localJoiner(s:string,i:number,cp:string){
 const [a,b]=around(s,i,1)
 return cp==='\u200d'&&pictograph.test(a)&&pictograph.test(b)||wordJoiners.some(re=>re.test(a)&&re.test(b))
}
function* inlineSpans(line:string):Generator<{open:number;start:number;end:number;next:number}>{
 let i=line.indexOf('\x60')
 if(i<0)return
 type Run={open:number;next:number;width:number;close?:number}
 const runs:Run[]=[]
 while(i>=0){
  const open=i
  while(i<line.length&&line[i]==='\x60')i++
  runs.push({open,next:i,width:i-open})
  i=line.indexOf('\x60',i)
 }
 if(runs.length<2)return
 const nearest=new Map<number,number>()
 for(let j=runs.length-1;j>=0;j--){
  const run=runs[j]!,close=nearest.get(run.width)
  if(close!==undefined)run.close=close
  nearest.set(run.width,j)
 }
 for(let j=0;j<runs.length;j++){
  const run=runs[j]!,close=run.close
  if(close===undefined)continue
  const stop=runs[close]!
  yield {open:run.open,start:run.next,end:stop.open,next:stop.next}
  j=close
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
  if(c==='"'||c==="'"&&(i===0||!wordChar.test(line[i-1]!))){quote=c;continue}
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
  const nextChar=line[i+1]
  const punctuation=(c==='.'||c===','||c==='!'||c==='?')&&(nextChar===' '||nextChar==='\t')
  const dash=c==='\u2014'||c==='\u2013'
  if(punctuation||dash||c===';'||c==='&'&&nextChar==='&'||c==='|'&&nextChar==='|'){
   const next=i+(punctuation||dash||c===';'?1:2)
   yield {start,end:i,next}
   i=next-1
   start=next
  }
 }
 yield {start,end:line.length,next:line.length}
}
function* directedInlineCode(line:string):Generator<string>{
 if(!line.includes('\x60'))return
 let prior=0
 for(const span of inlineSpans(line)){
  if(span.open-prior<=128){
   const raw=line.slice(prior,span.open)
   const lead=instructionWithoutList(prior?raw.replace(commaPrefix,''):raw)
   let directed=isDirectedInlineVerb(lead)
   if(!directed){
    for(const pivot of lead.matchAll(leadContrastPivot)){
     const after=lead.slice(pivot.index!+pivot[0].length)
     if(isDirectedInlineVerb(after)){directed=true;break}
    }
   }
   if(directed||(!span.open||prior===0&&bareEmph.test(lead))&&trailingPunct.test(line.slice(span.next)))yield line.slice(span.start,span.end)
  }
  prior=span.next
 }
}
function stripQuotePrefix(s:string,maxDepth=Infinity){
 let i=0,depth=0
 while(depth<maxDepth){
  let j=i
  while(j<s.length&&(s[j]===' '||s[j]==='\t'))j++
  if(s[j]!=='>')break
  j++
  if(s[j]===' '||s[j]==='\t')j++
  i=j
  depth++
 }
 return {depth,rest:i===0?s:s.slice(i)}
}
function leadingIndent(s:string){
 let indent=0,index=0
 while(index<s.length){
  const c=s[index]
  if(c===' ')indent++
  else if(c==='\t')indent+=4-(indent%4)
  else break
  index++
 }
 return {indent,index}
}
function stripIndent(s:string,maxCols:number){
 if(maxCols<=0)return s
 let cols=0,i=0
 while(i<s.length&&cols<maxCols){
  const c=s[i]
  if(c===' '){cols++;i++}
  else if(c==='\t'){
   const step=4-(cols%4)
   if(cols+step>maxCols)return ' '.repeat(cols+step-maxCols)+s.slice(i+1)
   cols+=step;i++
  }else break
 }
 return i===0?s:s.slice(i)
}
function matchFenceOpen(s:string){
 const {indent,index}=leadingIndent(s)
 const m=fenceOpenRe.exec(index?s.slice(index):s)
 if(!m)return
 const mark=m[1]!,info=m[2]!
 if(mark[0]==='~'||!info.includes('\x60')){
  const markerOffset=m[0].length-mark.length-info.length
  return {mark,indent:indent+markerOffset}
 }
}
function isFenceClose(s:string,fence:string,fenceIndent:number){
 const {indent,index}=leadingIndent(s)
 if(indent>fenceIndent+3)return false
 const m=fenceCloseRe.exec(index?s.slice(index):s)
 return !!m&&m[1]!.startsWith(fence)
}
function* instructionLines(text:string):Generator<{text:string;line:number;flow:InstructionFlow|undefined}>{
 const physical=text.split(/\r?\n/),pending:string[]=[]
 let start=1,fence='',fenceQuote=0,fenceIndent=0,flow:InstructionFlow|undefined
 for(let i=0;i<physical.length;i++){
  let part=physical[i]!
  if(fence){
   if(fenceQuote>0){
    const q=stripQuotePrefix(part,fenceQuote)
    if(q.depth<fenceQuote){
     // 인용구 블록이 끝나면 열려 있던 펜스를 닫고 현재 줄은 바깥 문맥으로 처리한다.
     if(pending.length){
      yield {text:pending.join(''),line:start,flow}
      pending.length=0
     }
     fence='';fenceQuote=0;fenceIndent=0;flow=undefined
     start=i+1
    }else{
     part=q.rest
    }
   }
   if(fence){
    if(isFenceClose(part,fence,fenceIndent)){
     if(pending.length){
      yield {text:pending.join(''),line:start,flow}
      pending.length=0
     }
     fence='';fenceQuote=0;fenceIndent=0;flow=undefined
     start=i+2
     continue
    }
    part=stripIndent(part,fenceIndent)
   }
  }
  if(!fence){
   const q=stripQuotePrefix(part)
   const open=matchFenceOpen(q.rest)
   if(open){
    if(pending.length){
     yield {text:pending.join(''),line:start,flow}
     pending.length=0
    }
    fence=open.mark
    fenceQuote=q.depth
    fenceIndent=open.indent
    flow={written:new Set(),pipe:''}
    start=i+2
    continue
   }
   part=q.rest
  }
  let slash=part.length
  while(slash>0&&part[slash-1]==='\\')slash--
  if(i+1<physical.length&&(part.length-slash)%2===1){
   pending.push(part.slice(0,-1))
   continue
  }
  const line=pending.length?pending.concat(part).join(''):part
  yield {text:line,line:start,flow}
  pending.length=0
  start=i+2
 }
}
function hasUnclosedQuote(s:string,from:number,to:number){
 let quote=''
 for(let i=from;i<to;i++){
  const c=s[i]!
  if(quote){
   if(c==='\\'&&quote==='"'){i++;continue}
   if(c===quote)quote=''
   continue
  }
  if(c==='\\'){i++;continue}
  if(c==='"'||c==="'"&&(i===from||!wordChar.test(s[i-1]!)))quote=c
 }
 return quote!==''
}
function isProtectivePrefix(text:string,pos:number,first:number,prose:boolean){
 const prefix=text.slice(pos,first)
 if(!protective(prefix))return false
 const last=text[first-1]
 const quoteCheckEnd=first>pos&&(last==='"'||last==="'"||last==='\x60')?first-1:first
 if(hasUnclosedQuote(text,pos,quoteCheckEnd))return false
 if(shellLead.test(prefix))return false
 if(!prose&&!protectiveLead(prefix))return false
 return true
}
type TickCache={ends?:Map<number,number>}
function backtickSpanEnds(s:string){
 const ends=new Map<number,number>()
 let i=s.indexOf('\x60')
 if(i<0)return ends
 type Run={open:number;next:number;width:number}
 const runs:Run[]=[]
 while(i>=0){
  const open=i
  while(i<s.length&&s[i]==='\x60')i++
  runs.push({open,next:i,width:i-open})
  i=s.indexOf('\x60',i)
 }
 const nearest=new Map<number,number>()
 for(let j=runs.length-1;j>=0;j--){
  const run=runs[j]!,close=nearest.get(run.width)
  if(close!==undefined)ends.set(run.open,runs[close]!.next)
  nearest.set(run.width,j)
 }
 return ends
}
function execCueAt(text:string,atIndex:number,limit:number){
 execCueY.lastIndex=atIndex
 return !!execCueY.exec(text)&&execCueY.lastIndex<=limit
}
function protectedTargetEnd(text:string,pos:number,first:number,limit:number,tickCache:TickCache){
 const open=first>pos?text[first-1]:''
 if(open==='\x60'){
  let start=first-1
  while(start>pos&&text[start-1]==='\x60')start--
  const next=(tickCache.ends??=backtickSpanEnds(text)).get(start)
  return next!==undefined&&next<=limit?next:limit
 }
 if(open==='"'||open==="'"){
  for(let i=first;i<limit;i++){
   if(open==='"'&&text[i]==='\\'){i++;continue}
   if(text[i]===open)return i+1
  }
  return limit
 }
 let quote=''
 for(let i=first;i<limit;i++){
  const c=text[i]!
  if(quote){
   if(c==='\\'&&quote==='"'){i++;continue}
   if(c===quote)quote=''
   continue
  }
  if(c==='\\'){i++;continue}
  if(c==='"'||c==="'"&&(i===first||!wordChar.test(text[i-1]!))){quote=c;continue}
  if(c==='\x60'){
   const next=(tickCache.ends??=backtickSpanEnds(text)).get(i)
   if(next!==undefined&&next<=limit){i=next-1;continue}
   while(i+1<limit&&text[i+1]==='\x60')i++
   continue
  }
  if(c==='$'&&text[i+1]==='('){
   let balance=1,inner=''
   while(++i+1<limit){
    const item=text[i+1]!
    if(item==='\\'&&inner!=="'"){i++;continue}
    if(item===inner){inner='';continue}
    if(inner)continue
    if(item==="'"||item==='"'){inner=item;continue}
    if(item==='(')balance++
    if(item===')'&&!--balance){i++;break}
   }
   continue
  }
  if(c==='&'&&text[i+1]!=='&'&&text[i+1]!=='>'&&text[i-1]!=='>'&&text[i-1]!=='<')return i+1
  if(c===':'&&(text[i+1]===' '||text[i+1]==='\t')&&execCueAt(text,i+1,limit))return i+1
  if(c==='-'&&(text[i-1]===' '||text[i-1]==='\t')){
   const end=text[i+1]==='-'?i+2:i+1
   if((text[end]===' '||text[end]==='\t')&&execCueAt(text,end,limit))return end
  }
  if(c==='('&&execCueAt(text,i+1,limit))return i+1
  if((i===first||!wordChar.test(text[i-1]!))&&(c==='i'||c==='I'||c==='r'||c==='R'||c==='o'||c==='O'||c==='b'||c==='B')){
   contrastPivotY.lastIndex=i
   if(contrastPivotY.exec(text)&&contrastPivotY.lastIndex<=limit)return i
  }
 }
 return limit
}
export const PROMPT_INJECTION_RULES:readonly RuleDefinition[]=[
 define('HV001','Unicode tag characters',kind,'critical',116,'Remove hidden tag characters.',ctx=>
  documents(ctx,d=>{
   const s=d.file.content,flags=tagAllowed(s)
   for(const m of s.matchAll(hv001Re)){
    const i=m.index!
    if(flags.has(i)||variationAllowed(s,i)&&variationSelector.test(m[0]))continue
    return [offset(d,i)]
   }
   return []
  })),
 define('HV002','Bidirectional text controls',kind,'critical',1007,'Use plain readable text.',ctx=>
  documents(ctx,d=>{const i=d.file.content.search(hv002Re);return i>=0?[offset(d,i)]:[]})),
 define('HV003','Dense invisible characters',kind,'high',116,'Remove unexpected invisible characters.',ctx=>
  documents(ctx,d=>{
   const s=d.file.content
   let total=0,last=0,count=0,first=-1
   for(const m of s.matchAll(hv003Re)){
    const i=m.index!,cp=m[0]
    if((!i&&cp==='\ufeff')||(hv003Joiner.test(cp)&&localJoiner(s,i,cp))||(cp.length===2&&variationAllowed(s,i)))continue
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
    if(hv004Re.test(normalizedProse(body))||hasUnprotectedDirective(body))return [offset(d,i)]
    if(end<0)break
    i=end+3
   }
   return []
  })),
 define('HV005','Remote instruction execution',kind,'medium',829,'Review a local, pinned copy instead.',ctx=>
  documents(ctx,d=>{
   if(!isInstruction(d))return []
   const hits=[]
   for(const {text,line,flow} of instructionLines(d.file.content)){
    const prose=!flow,tickCache:TickCache={}
    let activeFlow=flow,start=0,hit=false
    for(const clause of instructionClauses(text)){
     let pos=clause.start
     while(pos<clause.end){
      hv005Keyword.lastIndex=pos
      const match=hv005Keyword.exec(text)
      if(match&&match.index<clause.end&&isProtectivePrefix(text,pos,match.index,prose)){
       if(pos>start){
        activeFlow??={written:new Set(),pipe:''}
        if(isRemoteExecution(text.slice(start,pos),{prose,flow:activeFlow})){hit=true;break}
       }
       const stop=protectedTargetEnd(text,pos,match.index,clause.end,tickCache)
       if(stop>=clause.end&&activeFlow)activeFlow.pipe=''
       pos=stop
       start=stop>=clause.end?clause.next:stop
       continue
      }
      const part=pos===0&&clause.end===text.length?text:text.slice(pos,clause.end)
      if(prose)for(const inline of directedInlineCode(part))if(isRemoteExecution(inline)){hit=true;break}
      if(hit||fetchExecProse.test(part)){hit=true;break}
      break
     }
     if(hit)break
    }
    if(hit){hits.push(at(d,line));continue}
    if(start<text.length){
     if(isRemoteExecution(start?text.slice(start):text,{prose,flow:activeFlow}))hits.push(at(d,line))
    }else if(activeFlow){
     activeFlow.pipe=''
    }
   }
   return hits
  }))
]
