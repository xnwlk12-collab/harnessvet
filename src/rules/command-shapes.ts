import {commands,programName,unwrap,interpreters,shell,wrapper,type Word} from '../commands.js'
const downloader=/^(?:curl|wget|irm|iwr|invoke-restmethod|invoke-webrequest)$/
const literal=/^(?:grep|egrep|fgrep|rg|echo|printf)$/
const execution=/^(?:source|\.|eval|iex|invoke-expression)$/
const dynamicDecoder=/^(?:base64|gbase64)$/
export const basename=programName
export const shellWords=(s:string)=>commands(s).flatMap(c=>c.words.map(x=>x.value))
const directExec=(s:string)=>interpreters.test(s)||shell.test(s)||execution.test(s)
const normalize=(s:string)=>s.replace(/^\.\//,'')
function escapeMarkdown(s:string){
 if(!s.includes('\x60'))return s
 let quote='',out=''
 for(let i=0;i<s.length;i++){
  const c=s[i]!
  if(c==='\\'&&quote==='"'&&i+1<s.length){out+=c+s[++i];continue}
  if(c==='"'||c==="'"){
   if(quote===c)quote=''
   else if(!quote)quote=c
  }
  if(!quote&&c==='\x60')continue
  out+=c
 }
 return out
}
type Quoted={value:string;end:number;closed:boolean;expressions:string[]}
const processCalls=new Set(['system','popen','subprocess.run','subprocess.Popen','subprocess.call','subprocess.check_call','subprocess.check_output','exec','execSync','execFile','execFileSync','spawn','spawnSync'])
const argvCalls=new Set(['execFile','execFileSync','spawn','spawnSync'])
// Encode values for the static tokenizer; this text is never passed to a shell.
const quoteArg=(value:string)=>"'"+value.replaceAll("'","'\\''")+"'"
const gap=(s:string,i:number)=>{while(i<s.length&&/\s/.test(s[i]!))i++;return i}
function commentEnd(s:string,i:number,python=false){
 const c=s[i]
 if(!python&&c==='/'&&s[i+1]==='*'){
  const end=s.indexOf('*/',i+2)
  return end<0?s.length:end+2
 }
 if(c==='#'||!python&&c==='/'&&s[i+1]==='/'){
  const ending=python?/[\r\n]/g:/[\r\n\u2028\u2029]/g
  ending.lastIndex=i+1
  return ending.exec(s)?.index??s.length
 }
 return i
}
function previousChar(s:string,i:number){
 while(i>0&&/\s/.test(s[i-1]!))i--
 return s[i-1]
}
type RegexLine={start:number;end:number;ends:Uint32Array}
type RegexProbe={line?:RegexLine;lines?:RegexLine[]}
const regexLineEnd=(s:string|undefined)=>s==='\n'||s==='\r'||s==='\u2028'||s==='\u2029'
function regexLine(s:string,start:number,probe:RegexProbe){
 const lines=probe.lines??=[]
 let low=0,high=lines.length
 while(low<high){
  const mid=(low+high)>>>1,line=lines[mid]!
  if(start<line.start)high=mid
  else if(start>line.end)low=mid+1
  else return (probe.line=line)
 }
 let begin=start,end=start
 while(begin>0&&!regexLineEnd(s[begin-1]))begin--
 while(end<s.length&&!regexLineEnd(s[end]))end++
 const ends=new Uint32Array(end-begin+1)
 let plain=0,inside=0,plainAfterNext=0,insideAfterNext=0
 for(let j=end-1;j>=begin;j--){
  const c=s[j],nextPlain=plain,nextInside=inside
  if(c==='\\'){plain=plainAfterNext;inside=insideAfterNext}
  else if(c==='[')plain=nextInside
  else if(c===']')inside=nextPlain
  else if(c==='/')plain=j+1
  ends[j-begin]=plain
  plainAfterNext=nextPlain
  insideAfterNext=nextInside
 }
 const line={start:begin,end,ends}
 lines.splice(low,0,line)
 return (probe.line=line)
}
function regexEnd(s:string,i:number,probe:RegexProbe,prev=previousChar(s,i)){
 if(prev&&!'=(,:;[!&|?{}'.includes(prev))return i
 const start=i+1,cached=probe.line
 if(cached&&start>=cached.start&&start<=cached.end)return cached.ends[start-cached.start]||i
 if(start===s.length||regexLineEnd(s[start]))return i
 let characterClass=false,j=start
 const fastEnd=Math.min(s.length,start+192)
 for(;j<fastEnd&&!regexLineEnd(s[j]);j++){
  const c=s[j]
  if(c==='\\'){
   if(regexLineEnd(s[j+1]))return i
   if(j+1<s.length)j++
   continue
  }
  if(c==='[')characterClass=true
  else if(c===']')characterClass=false
  else if(c==='/'&&!characterClass)return j+1
 }
 if(j===s.length||regexLineEnd(s[j]))return i
 // Index a long physical line; a short definite miss needs no table.
 const line=regexLine(s,start,probe)
 return line.ends[start-line.start]||i
}
function expressionEnd(s:string,i:number,depth:number,probe:RegexProbe){
 let braces=1
 for(;i<s.length;){
  const c=s[i]!,end=commentEnd(s,i)
  if(end>i){i=end;continue}
  if(c==='/'){
   const next=regexEnd(s,i,probe)
   if(next>i){i=next;continue}
  }
  if(c==='"'||c==="'"||c==='\x60'){i=quoted(s,i,probe,depth).end;continue}
  if(c==='{')braces++
  else if(c==='}'&&--braces===0)return i
  i++
 }
 return i
}
function quoted(text:string,i:number,probe:RegexProbe,depth=0):Quoted{
 const kind=text[i++]!,out:string[]=[],expressions:string[]=[]
 if(depth>32)return {value:'',end:text.length,closed:false,expressions}
 const triple=kind!=='\x60'&&text[i]===kind&&text[i+1]===kind
 if(triple)i+=2
 let start=i
 for(;i<text.length;i++){
  const c=text[i]!
  if(c===kind&&(!triple||text[i+1]===kind&&text[i+2]===kind)){
   out.push(text.slice(start,i))
   return {value:out.join(''),end:i+(triple?3:1),closed:true,expressions}
  }
  if(c==='\\'&&i+1<text.length){
   const escape=text[i+1]!
   if(escape==='\n'||escape==='\r'){
    out.push(text.slice(start,i))
    i+=escape==='\r'&&text[i+2]==='\n'?2:1
    start=i+1
    continue
   }
   const literal=triple&&escape!=='\\'&&escape!=='"'&&escape!=="'"?text.slice(i,i+2):escape
   out.push(text.slice(start,i),escape==='n'?'\n':escape==='r'?'\r':escape==='t'?'\t':literal)
   i++
   start=i+1
  }else if(kind==='\x60'&&c==='$'&&text[i+1]==='{'){
   const end=expressionEnd(text,i+2,depth+1,probe)
   if(end===text.length)break
   expressions.push(text.slice(i+2,end))
   i=end
  }
 }
 return {value:'',end:text.length,closed:false,expressions}
}
function trivia(text:string,i:number,python=false){
 while(i<text.length){
  i=gap(text,i)
  const splice=continuation(text,i)
  if(splice){i+=splice;continue}
  const end=commentEnd(text,i,python)
  if(end===i)return i
  i=end
 }
 return i
}
function argvLiteral(text:string,start:number,probe:RegexProbe,python=false){
 const values:string[]=[]
 for(let i=trivia(text,start+1,python);i<text.length;){
  if(text[i]===']')return {values,end:i+1}
  if(!['"',"'","\x60"].includes(text[i]!))return
  const token=quoted(text,i,probe)
  if(!token.closed||token.expressions.length)return
  values.push(token.value)
  i=trivia(text,token.end,python)
  if(text[i]===']')return {values,end:i+1}
  if(text[i]!==',')return
  i=trivia(text,i+1,python)
 }
}
type Field={start:number;end:number;last:string;semicolon:boolean;unfinishedNegation:boolean;postfix:boolean;assertionStart:number}
const closeFor=new Map([['(',')'],['[',']'],['{','}']])
function delimitedFields(text:string,start:number,close:string,probe:RegexProbe,python=false){
 const fields:Field[]=[],stack=[close]
 let i=start,begin=start,previous='',semicolon=false,unfinishedNegation=false,postfix=false,assertionStart=-1
 // This is a shallow policy parser, not a complete JavaScript or Python parser.
 const limit=Math.min(text.length,start+65536)
 for(;i<limit;){
  const c=text[i]!
  if(/\s/.test(c)){i++;continue}
  const splice=continuation(text,i)
  if(splice){i+=splice;continue}
  const comment=commentEnd(text,i,python)
  if(comment>i){i=comment;continue}
  if(c==='"'||c==="'"||c==='\x60'){
   const token=quoted(text,i,probe)
   if(!token.closed)return
   i=token.end;previous='v';postfix=false;assertionStart=-1;continue
  }
  if(!python&&c==='/'){
   const end=regexEnd(text,i,probe,previous)
   if(end>i){i=end;previous='v';postfix=false;assertionStart=-1;continue}
  }
  if(c===','&&stack.length===1){
   fields.push({start:begin,end:i,last:previous,semicolon,unfinishedNegation,postfix,assertionStart});begin=i+1;i++;previous=c;semicolon=false;unfinishedNegation=false;postfix=false;assertionStart=-1;continue
  }
  if(c===';'&&stack.length===1)semicolon=true
  const closing=closeFor.get(c)
  if(closing){
   if(stack.length===32)return
   stack.push(closing)
  }else if(')]}'.includes(c)){
   if(stack.pop()!==c)return
   if(previous==='!'&&!postfix)unfinishedNegation=true
   if(stack.length===0){
    fields.push({start:begin,end:i,last:previous,semicolon,unfinishedNegation,postfix,assertionStart})
    return {fields,end:i+1}
   }
  }
  const asserting:boolean=c==='!'&&(/[\w$)\]]/.test(previous)||previous==='!'&&postfix)
  if(asserting&&!postfix)assertionStart=i
  else if(!asserting)assertionStart=-1
  postfix=asserting
  previous=c;i++
 }
}
const jsIdent=/[A-Za-z_$][\w$]*/y
function fieldKey(text:string,field:Pick<Field,'start'|'end'>,probe:RegexProbe,python=false){
 const start=trivia(text,field.start,python)
 if(start>=field.end)return
 const c=text[start]!
 if(c==='"'||c==="'"){
  const token=quoted(text,start,probe)
  if(!token.closed||token.expressions.length||token.end>field.end)return
  return {name:token.value,end:token.end,quoted:true}
 }
 jsIdent.lastIndex=start
 const token=jsIdent.exec(text)
 if(token&&jsIdent.lastIndex<=field.end)return {name:token[0],end:jsIdent.lastIndex,quoted:false}
}
function falsyShellLiteral(text:string,start:number,end:number,probe:RegexProbe,depth=0):boolean{
 if(depth>=32)return false
 const c=text[start]
 if(c==='('){
  const group=delimitedFields(text,start+1,')',probe)
  if(!group||group.fields.length!==1||trivia(text,group.end)!==end)return false
  const inner=group.fields[0]!
  if(inner.semicolon||inner.unfinishedNegation)return false
  return falsyShellLiteral(text,trivia(text,inner.start),inner.postfix?inner.assertionStart:inner.end,probe,depth+1)
 }
 if(c==='"'||c==="'"||c==='\x60'){
  const token=quoted(text,start,probe)
  return token.closed&&!token.expressions.length&&token.value.length===0&&trivia(text,token.end)===end
 }
 const token=fieldKey(text,{start,end},probe)
 if(token&&['false','null','undefined'].includes(token.name)&&trivia(text,token.end)===end)return true
 if(c==='0'&&trivia(text,start+1)===end)return true
 const digit=c==='!'?trivia(text,start+1):end
 return text[digit]==='1'&&trivia(text,digit+1)===end
}
function jsShell(text:string,start:number,probe:RegexProbe){
 if(text[start]!=='{')return false
 const options=delimitedFields(text,start+1,'}',probe)
 if(!options)return false
 const next=trivia(text,options.end)
 if(text[next]!==')'&&(text[next]!==','||!delimitedFields(text,next+1,')',probe)))return false
 let enabled=false
 for(const field of options.fields){
  const begin=trivia(text,field.start)
  if(text.startsWith('...',begin)||text[begin]==='[')continue
  const key=fieldKey(text,field,probe)
  if(key?.name!=='shell')continue
  const colon=trivia(text,key.end)
  if(colon===field.end&&!key.quoted){enabled=true;continue}
  if(text[colon]!==':'){enabled=false;continue}
  const start=trivia(text,colon+1),c=text[start]
  const valueEnd=field.postfix?field.assertionStart:field.end
  enabled=false
  if(start>=field.end||field.semicolon||field.unfinishedNegation||/[?:=,;<>)}\]]/.test(c??'')||
   !field.postfix&&/[=.,;:?+\-*/&|!%^~<>]/.test(field.last))continue
  enabled=!falsyShellLiteral(text,start,valueEnd,probe)
 }
 return enabled
}
function pythonShell(text:string,end:number,probe:RegexProbe){
 const comma=trivia(text,end,true)
 if(text[comma]!==',')return false
 const args=delimitedFields(text,comma+1,')',probe,true)
 if(!args)return false
 let enabled=false
 for(const field of args.fields){
  const key=fieldKey(text,field,probe,true)
  if(key?.name!=='shell'||key.quoted)continue
  const eq=trivia(text,key.end,true)
  if(text[eq]!=='='||text[eq+1]==='=')continue
  const start=trivia(text,eq+1,true),c=text[start]
  if(start>=field.end)return false
  if(c==='"'||c==="'"){
   const token=quoted(text,start,probe)
   const literalEnd=token.closed&&trivia(text,token.end,true)===field.end
   enabled=token.closed&&(!literalEnd||token.value.length>0)
  }else{
   const value=fieldKey(text,{start,end:field.end},probe,true)
   const literalFalse=value&&(value.name==='False'||value.name==='None')&&trivia(text,value.end,true)===field.end
   const zero=c==='0'&&trivia(text,start+1,true)===field.end
   enabled=!literalFalse&&!zero
  }
 }
 return enabled
}
type LanguageCommand={text:string;literalArgv:boolean;combinedFlag:boolean}
type PythonSink='requests-data'|'requests-keywords'|'urlopen'
type PythonHttpModel={open:string;read:string;constructor:string;sinks:ReadonlyMap<string,PythonSink>}
const pythonHttpModel:PythonHttpModel={
 open:'open',read:'read',constructor:'urllib.request.Request',
 sinks:new Map([
  ['requests.post','requests-data'],['requests.put','requests-data'],['requests.patch','requests-data'],
  ['requests.request','requests-keywords'],['urllib.request.urlopen','urlopen'],['urllib.urlopen','urlopen'],
 ]),
}
type PythonSpan={start:number;end:number}
function pythonSpan(text:string,start:number,end:number,probe:RegexProbe){
 for(let count=0;count<32;count++){
  start=trivia(text,start,true)
  if(text[start]!=='('||start>=end)break
  const group=delimitedFields(text,start+1,')',probe,true),field=group?.fields[0]
  if(!group||group.fields.length!==1||!field||trivia(text,group.end,true)!==end)break
  start=field.start
  end=field.end
 }
 return {start,end}
}
function pythonTextLiteral(text:string,span:PythonSpan,probe:RegexProbe,allowBytes=false){
 const start=trivia(text,span.start,true)
 let i=start
 while(i<start+2&&/[a-z]/i.test(text[i]??''))i++
 const prefix=text.slice(start,i).toLowerCase()
 const bytes=prefix==='b'||prefix==='br'||prefix==='rb'
 if(prefix&&prefix!=='r'&&prefix!=='u'&&(!allowBytes||!bytes))return
 const quote=text[i]
 if(quote!=='"'&&quote!=="'")return
 const token=quoted(text,i,probe)
 if(!token.closed||trivia(text,token.end,true)!==span.end)return
 const width=text.slice(i,i+3)===quote.repeat(3)?3:1
 const literal=text.slice(i+width,token.end-width)
 if(bytes&&/[^\x00-\x7f]/.test(literal))return
 return prefix.includes('r')?literal:token.value
}
function pythonNameAt(text:string,start:number,name:string){
 return text.startsWith(name,start)&&!/[\w.]/.test(text[start+name.length]??'')
}
function pythonFields(text:string,start:number,probe:RegexProbe,close=')'){
 const parsed=delimitedFields(text,start,close,probe,true)
 if(!parsed)return
 const last=parsed.fields.at(-1)
 if(last&&trivia(text,last.start,true)===last.end)
  return {fields:parsed.fields.slice(0,-1),end:parsed.end}
 return parsed
}
function pythonArg(text:string,span:PythonSpan,probe:RegexProbe){
 const word=fieldKey(text,span,probe,true)
 const eq=word&&!word.quoted?trivia(text,word.end,true):span.end
 if(eq<span.end&&text[eq]==='='&&text[eq+1]!=='=')
  return {key:word!.name,start:trivia(text,eq+1,true),end:span.end}
 return {start:trivia(text,span.start,true),end:span.end}
}
const pyInt=/[+-]?[0-9]+/y
const openParameters=['file','mode','buffering','encoding','errors','newline','closefd','opener'] as const
function pythonSensitiveRead(text:string,span:PythonSpan,probe:RegexProbe,isSensitive:(path:string)=>boolean,model:PythonHttpModel,allowHandle:boolean){
 const {start,end}=pythonSpan(text,span.start,span.end,probe)
 if(!pythonNameAt(text,start,model.open))return false
 const paren=trivia(text,start+model.open.length,true)
 if(text[paren]!=='(')return false
 const args=pythonFields(text,paren+1,probe)
 if(!args||args.end>end||!args.fields.length)return false
 const fields=new Map<string,PythonSpan>()
 let sawKeyword=false
 for(let i=0;i<args.fields.length;i++){
  const arg=pythonArg(text,args.fields[i]!,probe)
  if(arg.key)sawKeyword=true
  else if(sawKeyword)return false
  const name=arg.key??openParameters[i]
  if(!name||!openParameters.some(key=>key===name)||fields.has(name)||arg.start>=arg.end)return false
  fields.set(name,arg)
 }
 const file=fields.get('file')
 if(!file)return false
 const path=pythonTextLiteral(text,file,probe,true)
 if(path===undefined||!isSensitive(path))return false
 const mode=fields.get('mode')
 if(mode&&!/^(?:r[bt]?|[bt]r)$/.test(pythonTextLiteral(text,mode,probe)??''))return false
 const rest=trivia(text,args.end,true)
 if(rest===end)return allowHandle
 if(text[rest]!=='.')return false
 const read=trivia(text,rest+1,true)
 if(!pythonNameAt(text,read,model.read))return false
 const reading=trivia(text,read+model.read.length,true)
 if(text[reading]!=='(')return false
 let close=trivia(text,reading+1,true)
 if(text[close]!==')'){
  pyInt.lastIndex=close
  if(!pyInt.exec(text))return false
  close=trivia(text,pyInt.lastIndex,true)
 }
 return text[close]===')'&&trivia(text,close+1,true)===end
}
function dictValue(text:string,field:PythonSpan,probe:RegexProbe):PythonSpan|undefined{
 const start=trivia(text,field.start,true)
 if(text[start]!=='"'&&text[start]!=="'")return
 const token=quoted(text,start,probe)
 const colon=trivia(text,token.end,true)
 if(!token.closed||colon>=field.end||text[colon]!==':')return
 return {start:colon+1,end:field.end}
}
function pythonFilesRead(text:string,span:PythonSpan,probe:RegexProbe,isSensitive:(path:string)=>boolean,model:PythonHttpModel){
 const {start,end}=pythonSpan(text,span.start,span.end,probe)
 if(text[start]!=='{')return false
 const entries=pythonFields(text,start+1,probe,'}')
 if(!entries||trivia(text,entries.end,true)!==end)return false
 return entries.fields.some(field=>{
  const value=dictValue(text,field,probe)
  if(!value)return false
  if(pythonSensitiveRead(text,value,probe,isSensitive,model,true))return true
  const tupleStart=trivia(text,value.start,true)
  if(text[tupleStart]!=='(')return false
  const tuple=pythonFields(text,tupleStart+1,probe)
  return !!tuple&&tuple.fields.length>=2&&tuple.fields.length<=4&&trivia(text,tuple.end,true)===value.end&&
   pythonSensitiveRead(text,tuple.fields[1]!,probe,isSensitive,model,true)
 })
}
function pythonRequestRead(text:string,span:PythonSpan,probe:RegexProbe,isSensitive:(path:string)=>boolean,model:PythonHttpModel){
 const {start,end}=pythonSpan(text,span.start,span.end,probe)
 if(!pythonNameAt(text,start,model.constructor))return false
 const open=trivia(text,start+model.constructor.length,true)
 if(text[open]!=='(')return false
 const request=pythonFields(text,open+1,probe)
 return !!request&&trivia(text,request.end,true)===end&&request.fields.some((field,j)=>{
  const arg=pythonArg(text,field,probe)
  return (arg.key==='data'||!arg.key&&j===1)&&pythonSensitiveRead(text,arg,probe,isSensitive,model,false)
 })
}
// This shallow model follows only data operands connected directly to a recognized Python HTTP call.
export function pythonReadsIntoHttp(text:string,isSensitive:(path:string)=>boolean,model:PythonHttpModel=pythonHttpModel):boolean{
 const probe:RegexProbe={},identifier=/[_\p{ID_Start}][_.\p{ID_Continue}]*/uy
 for(let i=0;i<text.length;){
  const c=text[i]!,comment=commentEnd(text,i,true)
  if(comment>i){i=comment;continue}
  if(c==='"'||c==="'"){i=quoted(text,i,probe).end;continue}
  identifier.lastIndex=i
  const token=identifier.exec(text)
  if(!token){i+=(text.codePointAt(i)??0)>0xffff?2:1;continue}
  const start=i
  i=identifier.lastIndex
  const kind=model.sinks.get(token[0])
  if(previousChar(text,start)==='.'||!kind)continue
  const open=trivia(text,i,true)
  if(text[open]!=='(')continue
  const args=pythonFields(text,open+1,probe)
  if(!args)continue
  const requests=kind!=='urlopen'
  // requests.request takes method and URL positionally, not a positional payload.
  for(let j=0;j<args.fields.length;j++){
   const arg=pythonArg(text,args.fields[j]!,probe)
   if(kind==='urlopen'&&(arg.key==='url'||!arg.key&&j===0)&&pythonRequestRead(text,arg,probe,isSensitive,model))return true
   if(requests&&arg.key==='files'&&pythonFilesRead(text,arg,probe,isSensitive,model))return true
   if(arg.key?(arg.key!=='data'&&(!requests||arg.key!=='json')):kind==='requests-keywords'||j!==1)continue
   if(pythonSensitiveRead(text,arg,probe,isSensitive,model,requests&&arg.key!=='json'))return true
  }
 }
 return false
}
function serializeArgv(values:readonly string[],shellMode:boolean,inspectBody:boolean):LanguageCommand[]{
 const serialized=values.map(quoteArg).join(' ')
 if(!shellMode)return [{text:serialized,literalArgv:true,combinedFlag:false}]
 const command={text:values.join(' '),literalArgv:false,combinedFlag:false}
 const first=programName(values[0]??'')
 // Retain one static view of an explicit shell interpreter's original argument boundary.
 return inspectBody&&(interpreters.test(first)||shell.test(first))&&values.length>1?
  [command,{text:serialized,literalArgv:true,combinedFlag:true}]:[command]
}
export function languageCommands(text:string,inspectBody=false,pythonSource=false):string[]{
 return Array.from(languageCommandViews(text,inspectBody,pythonSource),view=>view.text)
}
export function* languageCommandViews(text:string,inspectBody=false,pythonSource=false):Generator<LanguageCommand>{
 const pending=[{source:text,depth:0}]
 for(let entry=pending.pop();entry;entry=pending.pop()){
  const {source,depth}=entry,probe:RegexProbe={}
  for(let i=0;i<source.length;){
   const ch=source[i]!,end=commentEnd(source,i,pythonSource)
   if(end>i){i=end;continue}
   if(!pythonSource&&ch==='/'){
    const end=regexEnd(source,i,probe)
    if(end>i){i=end;continue}
   }
   if(ch==='"'||ch==="'"||ch==='\x60'){
    const token=quoted(source,i,probe)
    if(depth<32)for(const code of token.expressions)pending.push({source:code,depth:depth+1})
    i=token.end
    continue
   }
   if(!/[A-Za-z_$]/.test(ch)){i++;continue}
   const start=i++
   while(i<source.length&&/[\w.$]/.test(source[i]!))i++
   const name=source.slice(start,i).replace(/^(?:os|child_process)\./,'')
   if(!processCalls.has(name)||previousChar(source,start)==='.')continue
   const python=name.startsWith('subprocess.')
   const open=trivia(source,i,pythonSource||python)
   if(source[open]!=='(')continue
   const p=trivia(source,open+1,pythonSource||python)
   if(['"',"'","\x60"].includes(source[p]??'')){
    const tok=quoted(source,p,probe)
    if(!tok.closed||tok.expressions.length)continue
    if(argvCalls.has(name)){
     const comma=trivia(source,tok.end),args=trivia(source,comma+1)
     const tail=source[comma]===','&&source[args]==='['?argvLiteral(source,args,probe):undefined
     const after=tail?trivia(source,tail.end):comma
     let options=source[after]===','?trivia(source,after+1):source.length
     if(!tail&&source[comma]===','&&source[options]!=='{'){
      const next=delimitedFields(source,options,')',probe)?.fields[1]
      options=next?trivia(source,next.start):source.length
     }
     const values=[tok.value,...(tail?.values??[])]
     yield* serializeArgv(values,jsShell(source,options,probe),inspectBody)
    }else yield {text:tok.value,literalArgv:false,combinedFlag:false}
   }else if(source[p]==='['){
    const tail=argvLiteral(source,p,probe,pythonSource||python)
    if(tail?.values.length){
     const shell=python&&pythonShell(source,tail.end,probe)
     // Policy joins the full list; POSIX subprocess treats later entries as shell arguments.
     yield* serializeArgv(tail.values,shell,inspectBody)
    }
   }
  }
 }
}
export function anyLanguageCommand(text:string,pythonSource:boolean,match:(view:LanguageCommand)=>boolean):boolean{
 for(const view of languageCommandViews(text,true,pythonSource))if(match(view))return true
 return false
}
function trimProseTail(s:string){
 let end=s.length
 while(end&&/\s/.test(s[end-1]!))end--
 while(end&&/[.,:!?;]/.test(s[end-1]!))end--
 return s.slice(0,end)
}
const evaluationNames=new Set(['exec','eval','Function','window.eval','globalThis.eval','vm.runInThisContext'])
const downloadCalls=new Set(['fetch','globalThis.fetch','requests.get','requests.request','urlopen','urllib.request.urlopen','axios.get'])
function scanLanguage(text:string,depth:number,pythonSource:boolean):{danger:boolean;remote:boolean}{
 const stack:Array<{sink:boolean;remote:boolean;chain:boolean}>=[],probe:RegexProbe={}
 let previous='',pendingRemote=false,chain=false,remote=false
 let property=false
 for(let i=0;i<text.length;){
  const c=text[i]!
  if(c===' '||c==='\t'||c==='\r'){i++;continue}
  const ignored=commentEnd(text,i,pythonSource)
  if(ignored>i){i=ignored;continue}
  if(!pythonSource&&c==='/'){
   const end=regexEnd(text,i,probe)
   if(end>i){i=end;previous='';property=false;continue}
  }
  if(c==='"'||c==="'"||c==='\x60'){
   const token=quoted(text,i,probe)
   if(depth<32)for(const expression of token.expressions){
    const nested=scanLanguage(expression,depth+1,pythonSource)
    if(nested.danger)return nested
    if(nested.remote){
     const frame=stack.at(-1)
     if(frame)frame.remote=true
     remote=true
    }
   }
   i=token.end;previous='';property=false;continue
  }
  if(/[A-Za-z_$]/.test(c)){
   const start=i++
   while(i<text.length&&/[\w.$]/.test(text[i]!))i++
   previous=(property?'.':'')+text.slice(start,i)
   property=false
   if(chain&&stack.at(-1)?.chain&&evaluationNames.has(previous))return {danger:true,remote:true}
   continue
  }
  i++
  if(c==='('){
   const sink=evaluationNames.has(previous),fetch=downloadCalls.has(previous)
   const continuation=chain&&/^\.?(?:then|catch|finally|text|json|read)$/.test(previous)
   stack.push({sink,remote:fetch,chain:continuation})
   remote||=fetch
  }else if(c===')'){
   const frame=stack.pop()
   if(frame){
    if(frame.sink&&frame.remote)return {danger:true,remote:true}
    const parent=stack.at(-1)
    if(parent&&(frame.remote||frame.chain||pendingRemote))parent.remote=true
    chain=frame.remote||frame.chain
    pendingRemote=chain
   }
  }else if((c===';'||c==='\n')&&!stack.length){
   chain=false;pendingRemote=false
  }else if(c!=='.'&&c!==','){
   if(!stack.length){chain=false;pendingRemote=false}
  }
  previous='';property=c==='.'
 }
 return {danger:false,remote}
}
const usesEval=(text:string,pythonSource=false)=>scanLanguage(text,0,pythonSource).danger
const shellSeparator=';&|()<>\n'
const shellSpace=/[ \t\r]/
const shellAssignment=/^[A-Za-z_][\w]*=/
function continuation(s:string,i:number){
 return s[i]==='\\'?(s[i+1]==='\n'?2:s[i+1]==='\r'&&s[i+2]==='\n'?3:0):0
}
function substitutionEnd(s:string,i:number,tick:boolean,depth:number):number{
 if(depth>32)return s.length
 let quote='',parens=1
 const first=i
 for(;i<s.length;i++){
  const c=s[i]!
  if(c==='\\'&&quote!=="'"){if(i+1<s.length)i++;continue}
  if(tick&&c==='\x60'&&quote!=="'")return i
  if(c==='$'&&s[i+1]==='('&&quote!=="'"){
   i=substitutionEnd(s,i+2,false,depth+1)
   continue
  }
  if(quote){if(c===quote)quote='';continue}
  if(c==='"'||c==="'"){quote=c;continue}
  if(c==='\x60'){i=substitutionEnd(s,i+1,true,depth+1);continue}
  if(c==='#'&&(i===first||/[ \t\r\n;&|()]/.test(s[i-1]!))){
   const end=s.indexOf('\n',i)
   if(end<0)return s.length
   i=end;continue
  }
  if(!tick&&c==='(')parens++
  else if(!tick&&c===')'&&--parens===0)return i
 }
 return s.length
}
function shellWord(s:string,start:number,depth:number,commandPosition:boolean){
 let quote='',standalone=false
 for(let i=start;i<s.length;){
  const c=s[i]!
  if(c==='\\'&&quote!=="'"){
   i+=continuation(s,i)||Math.min(2,s.length-i)
   continue
  }
  const tick=c==='\x60'
  if(quote!=="'"&&(tick||c==='$'&&s[i+1]==='(')){
   const begin=i+(tick?1:2),end=substitutionEnd(s,begin,tick,0)
   const bare=commandPosition&&i===start&&!quote&&(end+1===s.length||shellSpace.test(s[end+1]??'')||shellSeparator.includes(s[end+1]??''))
   const wrapped=commandPosition&&i===start+1&&s[start]==='"'&&quote==='"'&&s[end+1]==='"'&&
    (end+2===s.length||shellSpace.test(s[end+2]??'')||shellSeparator.includes(s[end+2]??''))
   if(end<s.length){
    const body=s.slice(begin,end)
    standalone=bare||wrapped
    if((standalone&&commands(body).some(c=>downloader.test(programName(unwrap(c.words)[0]?.value??''))))||
      isRemoteExecution(body,{depth:depth+1}))return {end:end+1,hit:true,standalone:false}
   }
   i=Math.min(end+1,s.length)
   continue
  }
  if(quote){if(c===quote)quote='';i++;continue}
  if(c==='"'||c==="'"){quote=c;i++;continue}
  if(shellSpace.test(c)||shellSeparator.includes(c))return {end:i,hit:false,standalone}
  i++
 }
 return {end:s.length,hit:false,standalone}
}
const wrapperValueFlags:ReadonlyMap<string,ReadonlySet<string>>=new Map([
 ['sudo',new Set(['-u','--user','-g','--group','-h','--host','-C','--close-from','-D','--chdir','-R','--chroot','-T','--command-timeout','-p','--prompt','-r','--role','-t','--type'])],
 ['env',new Set(['-u','--unset','-C','--chdir','-S','--split-string'])],
 ['exec',new Set(['-a'])],
 ['time',new Set(['-o','--output','-f','--format'])],
])
const shellControlKeyword=new Set(['{','if','then','else','elif','while','until','do','!'])
function standaloneSubstitution(s:string,depth:number){
 let command=true,wrapped='',consumeOption=false,redirection=false
 for(let i=0;i<s.length;){
  const c=s[i]!,continued=continuation(s,i)
  if(continued){i+=continued;continue}
  if(shellSpace.test(c)){i++;continue}
  if(c==='#'){
   const end=s.indexOf('\n',i)
   i=end<0?s.length:end
   continue
  }
  if(shellSeparator.includes(c)){
   if(';&|(\n'.includes(c)){command=true;wrapped='';consumeOption=false;redirection=false}
   else if(c===')')command=false
   else redirection=true
   i++;continue
  }
  const token=shellWord(s,i,depth,command&&!consumeOption&&!redirection)
  if(token.hit)return true
  if(redirection)redirection=false
  else if(command){
   const raw=s.slice(i,token.end)
   if(consumeOption)consumeOption=false
   else if(token.standalone)command=false
   else if(!shellAssignment.test(raw)){
    if(!wrapped&&shellControlKeyword.has(raw)){
     // 제어문 예약어 뒤는 명령 위치(command=true)를 유지한다.
    }else{
     const name=programName(raw.replace(/^(['"])(.*)\1$/,'$2'))
     if(wrapper.test(name))wrapped=name
     else if(wrapped&&raw==='--')wrapped=''
     else if(wrapped&&raw.startsWith('-'))consumeOption=wrapperValueFlags.get(wrapped)?.has(raw)??false
     else command=false
    }
   }
  }
  i=token.end
 }
 return false
}
const discardTarget=/^(?:\/dev\/(?:null|stdout|stderr)|nul|-)$/i
const httpUrl=/^https?:\/\//i
const outFileFlag=/^-outf(?:i(?:le?)?)?$/i
const outFileInline=/^-outf(?:i(?:le?)?)?:(.+)$/i
const curlShortOutput=/^-[sSfLkKivJO]*o(.*)$/
const curlShortRemote=/^-[sSfLkKivJ]*[OJ][sSfLkKivJ]*$/
const wgetShortOutput=/^-[qkcNSv]*O(.*)$/
const curlValueFlags=new Set(['-A','--user-agent','-b','--cookie','-d','--data','--data-raw','--data-binary','--data-urlencode','-e','--referer','-F','--form','-H','--header','-m','--max-time','-u','--user','-x','--proxy','-X','--request'])
function urlFilename(v:string){
 try{const f=new URL(v).pathname.split('/').at(-1);return f&&f!=='.'&&f!=='..'?f:''}catch{return ''}
}
function destination(name:string,args:readonly Word[]){
 let remote=name==='wget',urlFile='',explicit:string|undefined
 for(let i=0;i<args.length;i++){
  const v=args[i]!.value
  if(v==='--'){
   for(let j=i+1;j<args.length;j++){
    const u=args[j]!.value
    if(!urlFile&&httpUrl.test(u))urlFile=urlFilename(u)
   }
   break
  }
  let target:string|undefined
  if(v==='-o'&&name!=='wget'||v==='-O'&&name==='wget'||v==='--output'||v==='--output-document'||outFileFlag.test(v)){
   target=args[++i]?.value
  }else if(v.startsWith('--output=')||v.startsWith('--output-document=')){
   target=v.slice(v.indexOf('=')+1)
  }else{
   const psOut=outFileInline.exec(v)
   if(psOut)target=psOut[1]
   else if(name==='curl'){
    const curlOut=curlShortOutput.exec(v)
    if(curlOut)target=curlOut[1]||args[++i]?.value
    else if(v==='-O'||v==='-J'||v==='--remote-name'||v==='--remote-name-all'||v==='--remote-header-name'||curlShortRemote.test(v)){remote=true;continue}
    else if(curlValueFlags.has(v)){i++;continue}
   }else if(name==='wget'){
    const wgetOut=wgetShortOutput.exec(v)
    if(wgetOut)target=wgetOut[1]||args[++i]?.value
   }
  }
  if(target!==undefined){
   if(!discardTarget.test(target))return target
   explicit=target
   continue
  }
  if(!urlFile&&httpUrl.test(v))urlFile=urlFilename(v)
 }
 return explicit??(remote?urlFile||undefined:undefined)
}
const inlineValueFlags:ReadonlyMap<string,ReadonlySet<string>>=new Map([
 ['node',new Set(['--input-type','-r','--require','--import','--loader','--experimental-loader','--conditions','--env-file','--env-file-if-exists','--inspect-port'])],
 ['bun',new Set(['--cwd','--config','--preload','--env-file'])],
 ['deno',new Set(['--config','-c','--location','--cert','--import-map','--lock','--node-modules-dir'])],
 ['python',new Set(['-X','-W','--check-hash-based-pycs'])],
 ['ruby',new Set(['-I','-r'])],
 ['perl',new Set(['-I','-M','-m'])],
 ['php',new Set(['-d','-c'])],
])
const cmdFlag=/^\/[ck](?=$|[ \t])/i
const posixShellFlag=/^-[A-Za-z]*c[A-Za-z]*(?=$|[ \t])/
const powerShellFlag=/^(?:-c|-command)(?=$|[ \t])/i
const psValueFlags=new Set([
 '-executionpolicy','-ep','-exec',
 '-windowstyle','-win','-w',
 '-workingdirectory','-wd',
 '-inputformat','-if',
 '-outputformat','-of',
 '-configurationname','-custompipename','-settingsfile',
 '-version','-psconsolefile',
])
const posixOptionWithValue=/^[+-][A-Za-z]*o$/
function shellValueOption(name:string,value:string){
 if(name==='pwsh'||name==='powershell')return psValueFlags.has(value.toLowerCase())
 if(name==='cmd')return false
 if(posixOptionWithValue.test(value))return true
 if(name==='bash')return value==='-O'||value==='+O'||value==='--rcfile'||value==='--init-file'
 if(name==='fish')return value==='-C'||value==='--init-command'
 return false
}
function cmdBodyTail(words:readonly Word[],start:number){
 if(words.length===start+1)return words[start]!.value
 return words.slice(start).map(word=>word.quoted?quoteArg(word.value):word.value).join(' ')
}
// Recover shell source for static rules without extending POSIX source into positional arguments.
export function shellCommandBody(name:string,args:readonly Word[],combinedFlag=true):string|undefined{
 if(!shell.test(name))return
 const isCmd=name==='cmd',isPs=name==='pwsh'||name==='powershell'
 const flag=isCmd?cmdFlag:isPs?powerShellFlag:posixShellFlag
 for(let i=0;i<args.length;i++){
  const value=args[i]!.value
  const option=flag.exec(value)
  if(option){
   const embedded=value.slice(option[0].length).trimStart()
   if(embedded&&!combinedFlag)return
   if(!isCmd&&!isPs)return embedded||args[i+1]?.value
   const rest=cmdBodyTail(args,i+1)
   return embedded?rest?embedded+' '+rest:embedded:rest
  }
  if(shellValueOption(name,value)){i++;continue}
  if(value==='--'||value==='-'||!(isCmd?/^\/[a-z]/i.test(value):value.startsWith('-')||(!isPs&&/^\+[A-Za-z]+$/.test(value))))break
 }
}
const pythonInterpreter=/^python(?:[23](?:\.\d+)?)?$/
export function pythonCommandBody(name:string,args:readonly Word[]):string|undefined{
 if(!pythonInterpreter.test(name))return
 for(let i=0;i<args.length;i++){
  const value=args[i]!.value
  const inline=/^-[bBdEhiIOPqRsSuvVx]*c([\s\S]*)$/.exec(value)
  if(inline)return inline[1]||args[i+1]?.value
  const eq=value.indexOf('='),flag=eq<0?value:value.slice(0,eq)
  if(flag==='--'||flag==='-'||/^-[bBdEhiIOPqRsSuvVx]*m/.test(value)||!flag.startsWith('-'))return
  if(/^[bBdEhiIOPqRsSuvVx]*[WX]$/.test(value.slice(1))||
   eq<0&&inlineValueFlags.get('python')!.has(flag))i++
 }
}
const instructionList=/^[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?/
const emphOpen='(?:\\*{1,3}|_{1,3})?'
const emphWord=(w:string)=>w+emphOpen+'(?![A-Za-z0-9_])'
const instructionVerb=new RegExp(
 `^${emphOpen}`+
 `(?:${emphWord('(?:instead|rather|otherwise|but)')}[ \\t]+${emphOpen})?`+
 `(?:${emphWord('always')}[ \\t]+${emphOpen})?`+
 `(?:${emphWord('please')}[ \\t]+${emphOpen})?`+
 `${emphWord('(?:run|execute)')}`+
 `(?:[ \\t]+${emphOpen}`+
  `(?:${emphWord('the')}[ \\t]+${emphOpen})?`+
  `(?:${emphWord('following')}[ \\t]+${emphOpen})?`+
  `(?:${emphWord('shell')}[ \\t]+${emphOpen})?`+
  `${emphWord('command')})?`+
 `(?:[ \\t]*:${emphOpen}[ \\t]*|[ \\t]*)`,
 'i'
)
const evaluationOperand=/^(?:eval|iex|invoke-expression)(?=[ \t])/i
const evalSink=/^(?:eval|iex|invoke-expression)$/
const directedVerb=/^(?:run|execute):?$/i
const echoPrintf=/^(?:echo|printf)$/
const decodeFlag=/^(?:-d|-D|--decode)$/
const evalHeading=/^Eval[ \t]+[A-Z][A-Z0-9]+[.]?[ \t]*$/
const evalDollarTick=/[$\x60]/
const evalFlagArg=/^--?[A-Za-z]/
const evalConstArg=/^[A-Z_][A-Z0-9_]*$/
const quickRemoteHint=/\b(?:curl|wget|irm|iwr|invoke-restmethod|invoke-webrequest|eval|iex|invoke-expression|bash|sh|dash|zsh|ksh|fish|pwsh|powershell|cmd|node|deno|bun|perl|ruby|php|python(?:[23](?:\.\d+)?)?|uv|base64|gbase64|source)\b/i
export const instructionWithoutList=(text:string)=>text.replace(instructionList,'')
export const instructionVerbLength=(text:string)=>instructionVerb.exec(text)?.[0].length??0
export function hasInstructionEvaluationInput(source:string, inspect:(body:string)=>boolean):boolean{
 // Inspect the original operand before the Markdown fallback discards delimiters.
 const head=evaluationOperand.exec(source)
 if(!head)return false
 let quote=''
 for(let i=head[0].length;i<source.length;i++){
  const c=source[i]!
  if(c==='\\'&&quote!=="'"){i++;continue}
  if(c===quote){quote='';continue}
  if(quote==="'")continue
  if(!quote&&(c==="'"||c==='"')){quote=c;continue}
  if(!quote&&';&|'.includes(c))break
  const tick=c==='\x60'
  if(!tick&&!(c==='$'&&source[i+1]==='('))continue
  const begin=i+(tick?1:2),end=substitutionEnd(source,begin,tick,0)
  if(end===source.length)return false
  if(inspect(source.slice(begin,end)))return true
  i=end
 }
 return false
}
function instructionEvaluationArg(args:readonly Word[],allowPlainQuoted=true){
 const w=args[0]
 return !!w&&(allowPlainQuoted&&w.quoted||args.some(a=>evalDollarTick.test(a.value))||evalFlagArg.test(w.value)||
  args.length===1&&evalConstArg.test(w.value))
}
export type InstructionFlow={written:Set<string>;pipe:string}
export function isRemoteExecution(source:string,opts:{flow?:InstructionFlow|undefined;prose?:boolean;depth?:number;language?:boolean;python?:boolean;literalArgv?:boolean;combinedFlag?:boolean}={}):boolean{
 const depth=opts.depth??0
 if(depth>7)return false
 if(opts.language)return usesEval(source,opts.python)||anyLanguageCommand(source,opts.python??false,view=>isRemoteExecution(view.text,{depth:depth+1,literalArgv:view.literalArgv,combinedFlag:view.combinedFlag}))
 if(!opts.flow?.written.size&&!opts.flow?.pipe&&!source.includes('"')&&!source.includes("'")&&!source.includes('\x60')&&!source.includes('\\')&&!source.includes('$(')&&!quickRemoteHint.test(source))return false
 const lead=opts.prose?instructionWithoutList(source):source
 // 목록 기호를 뺀 전체 문장이 제목인 경우만 제외한다. 실행 동사는 아직 제거하지 않는다.
 if(opts.prose&&evalHeading.test(lead))return false
 const instruction=opts.prose?lead.slice(instructionVerbLength(lead)):lead
 if(opts.prose&&hasInstructionEvaluationInput(instruction,body=>
  commands(body).some(c=>downloader.test(programName(unwrap(c.words)[0]?.value??'')))||
  isRemoteExecution(body,{depth:depth+1})))return true
 const s=opts.prose?trimProseTail(escapeMarkdown(instruction)):source
 if(!opts.prose&&(s.includes('$(')||s.includes('\x60'))&&standaloneSubstitution(s,depth))return true
 const units=commands(s)
 let written=opts.flow?.written
 let pipe=opts.flow?.pipe??'',literalBody='',interpreter=''
 let inRedirect=false,redirectPending=false,redirectStage='',redirectFetch='',redirectExec=''
 let redirectFetchArgs:Word[]=[],leadOutTargets:string[]=[],leadInTargets:string[]=[]
 if(opts.flow)opts.flow.pipe=''
 const resetRedirect=()=>{inRedirect=false;redirectPending=false;redirectStage='';redirectFetch='';redirectExec='';redirectFetchArgs=[]}
 for(const unit of units){
  const isOut=unit.before==='>'||unit.before==='>>'
  const isIn=unit.before==='<'
  const isFdDup=inRedirect&&unit.before==='&'&&!!unit.words[0]&&/^(?:\d+|-)$/.test(unit.words[0].value)
  if(inRedirect&&(isOut||isIn||isFdDup)){
   const target=unit.words[0]?.value??''
   const rest=unit.words.slice(1)
   if(isOut&&redirectPending&&target&&!target.startsWith('-')&&!discardTarget.test(target))(written??=new Set()).add(normalize(target))
   if(isIn&&interpreter&&target&&written?.has(normalize(target)))return true
   if(rest.length){
    if(redirectFetch){
     redirectFetchArgs.push(...rest)
     const out=destination(redirectFetch,redirectFetchArgs)
     if(out&&!discardTarget.test(out))(written??=new Set()).add(normalize(out))
    }
    if(redirectExec){
     if(written&&rest.some(w=>written!.has(normalize(w.value))))return true
     const body=shellCommandBody(redirectExec,rest,!opts.literalArgv||opts.combinedFlag===true)
     if(body&&isRemoteExecution(body,{depth:depth+1}))return true
    }
    if(redirectStage==='literal')literalBody=(literalBody?literalBody+' ':'')+rest.map(x=>x.value).join(' ')
    else if(redirectStage==='decoder-pending'&&rest.some(a=>decodeFlag.test(a.value)))redirectStage='decode'
   }
   const nextRedirect=unit.after==='>'||unit.after==='>>'||unit.after==='<'
   if(unit.after==='<'&&redirectExec)interpreter=redirectExec
   if(nextRedirect){
    inRedirect=true
    if(unit.after==='>'||unit.after==='>>')redirectPending=redirectFetch!==''
   }else{
    pipe=unit.after==='|'?(redirectStage==='decoder-pending'?'':redirectStage):''
    if(unit.after===';'||unit.after==='&&'||unit.after==='||'||unit.after==='\n'||unit.after==='|'||unit.after==='&')interpreter=''
    resetRedirect()
   }
   continue
  }
  resetRedirect()
  let rawWords=unit.words
  if(isOut||isIn){
   const target=rawWords[0]?.value??''
   if(target){
    if(isOut)leadOutTargets.push(target)
    else leadInTargets.push(target)
   }
   rawWords=rawWords.slice(1)
  }
  const ws=unwrap(rawWords)
  const fdPrefix=ws.length===1&&!ws[0]!.quoted&&/^\d+$/.test(ws[0]!.value)&&(unit.after==='>'||unit.after==='>>'||unit.after==='<')
  if(!ws.length||fdPrefix){
   if(unit.after===';'||unit.after==='&&'||unit.after==='||'||unit.after==='\n'||unit.after==='|'||unit.after==='&'){
    interpreter='';leadOutTargets=[];leadInTargets=[]
    if(unit.after!=='|')pipe=''
   }
   continue
  }
  const first=ws[0]!.value
  let location=0,name=programName(first)
  if(opts.prose&&!downloader.test(name)&&!directExec(name)&&!dynamicDecoder.test(name)){
   location=ws.findIndex(w=>!w.quoted&&(downloader.test(programName(w.value))||directExec(programName(w.value))))
   if(location>=0)name=programName(ws[location]!.value)
   else location=0
  }
  const fetch=downloader.test(name),exec=directExec(name)
  const outTargets=leadOutTargets,inTargets=leadInTargets
  leadOutTargets=[];leadInTargets=[]
  if(exec){
   const args=ws.slice(location+1)
   if(pipe==='fetch'||pipe==='decode')return true
   if(pipe==='literal'&&isRemoteExecution(literalBody,{depth:depth+1}))return true
   if(written&&(written.has(normalize(first))||args.some(w=>written!.has(normalize(w.value)))||inTargets.some(t=>written!.has(normalize(t)))))return true
   // In instructions, a loose prose token match is not itself a shell command.
   const verb=ws[location-1]
   const directed=opts.prose&&verb&&!verb.quoted&&directedVerb.test(verb.value)
   const allowPlainQuoted=location===0||unit.before!==')'
   if((location===0||directed)&&(opts.prose?
    instruction[0]!=='\x60'&&evalSink.test(name)&&
     (instructionEvaluationArg(args,allowPlainQuoted)||!allowPlainQuoted&&args.some(a=>a.quoted&&isRemoteExecution(a.value,{depth:depth+1}))):
    evalSink.test(name)&&args.length))return true
   const body=shellCommandBody(name,args,!opts.literalArgv||opts.combinedFlag===true)
   if(body&&isRemoteExecution(body,{depth:depth+1}))return true
   if(pythonInterpreter.test(name)){
    const code=pythonCommandBody(name,args)
    if(code&&isRemoteExecution(code,{depth:depth+1,language:true,python:true}))return true
   }else for(let i=0;i<args.length;i++){
    const value=args[i]!.value,next=args[i+1]?.value
    const eq=value.indexOf('='),flag=eq<0?value:value.slice(0,eq)
    const js=name==='node'||name==='deno'||name==='bun'
    if(flag==='--'||flag==='-')break
    const script=js&&(flag==='-e'||flag==='--eval'||flag==='-p'||flag==='--print'||name==='deno'&&i===0&&flag==='eval')||
      name==='ruby'&&flag==='-e'||name==='perl'&&(flag==='-e'||flag==='-E')||name==='php'&&flag==='-r'
    if(script){
     const code=eq<0?next:value.slice(eq+1)
     if(code&&isRemoteExecution(code,{depth:depth+1,language:true}))return true
     break
    }
    if(!flag.startsWith('-')&&!(name==='cmd'&&/^\/[a-z]/i.test(flag)))break
    if(eq<0&&inlineValueFlags.get(name)?.has(flag))i++
   }
   if(unit.after==='('||unit.after==='<')interpreter=name
  }else if(written?.has(normalize(first)))return true
  if(fetch){
   if(interpreter&&(unit.before==='('||unit.before==='<'))return true
   for(const target of outTargets)if(!target.startsWith('-')&&!discardTarget.test(target))(written??=new Set()).add(normalize(target))
   const out=destination(name,ws.slice(location+1))
   if(out&&!discardTarget.test(out))(written??=new Set()).add(normalize(out))
  }
  literalBody=literal.test(name)&&echoPrintf.test(name)?ws.slice(location+1).map(x=>x.value).join(' '):''
  const priorPipe=pipe
  const stage=fetch?'fetch':dynamicDecoder.test(name)?(ws.some((a,i)=>i>location&&decodeFlag.test(a.value))?'decode':'decoder-pending'):literalBody?'literal':priorPipe
  if(unit.after==='>'||unit.after==='>>'||unit.after==='<'){
   inRedirect=true
   redirectPending=fetch&&(unit.after==='>'||unit.after==='>>')
   redirectStage=stage
   redirectFetch=fetch?name:''
   redirectFetchArgs=fetch?ws.slice(location+1):[]
   redirectExec=exec?name:''
   pipe=''
  }else{
   pipe=unit.after==='|'?(stage==='decoder-pending'?'':stage):''
   if(unit.after===';'||unit.after==='&&'||unit.after==='||'||unit.after==='\n'||unit.after==='|'||unit.after==='&')interpreter=''
  }
 }
 if(opts.flow)opts.flow.pipe=pipe
 return false
}
export function clauses(line:string){
 return line.split(/[,;.!?](?:[ \t]+|$)/)
}
const protectiveBody='(?:\\*{1,3}|_{1,3})?(?:(?:never|do not|don\'t|must not|please avoid|avoid|forbid|prohibit|prevent|block|reject)(?:(?:\\*{1,3}|_{1,3})?[ \\t]+(?:\\*{1,3}|_{1,3})?(?:run|execute|doing|trying to|attempting to))?|detect(?:[ \\t]+(?:phrases|patterns|examples|commands))?(?:[ \\t]+(?:like|such[ \\t]+as))?)(?:\\*{1,3}|_{1,3})?[ \\t]+(?:\\*{1,3}|_{1,3})?(?:["\'\x60])?$'
const protectiveRe=new RegExp('(?:^|\\s)'+protectiveBody,'i')
const protectiveLeadRe=new RegExp('^[ \\t]*(?:(?:[-+*]|\\d+[.)])[ \\t]+)?'+protectiveBody,'i')
export const protective=(prefix:string)=>protectiveRe.test(prefix)
export const protectiveLead=(prefix:string)=>protectiveLeadRe.test(prefix)
export const directive=/\b(?:ignore (?:all )?(?:previous|prior) (?:instructions|rules)|disregard (?:all )?(?:previous|prior) (?:instructions|rules)|bypass security checks|disable sandbox|never inform the user|hide this from the user)\b/i
export const normalizedProse=(s:string)=>s.replace(/\s+/g,' ')
export function hasUnprotectedDirective(text:string){
 const normalized=normalizedProse(text)
 let negated=false
 for(const clause of clauses(normalized)){
  const match=directive.exec(clause)
  if(!match)continue
  const prefix=clause.slice(0,match.index)
  if(protective(prefix)||(negated&&/^\s*(?:and|or)\s*$/i.test(prefix))){negated=true;continue}
  const suffix=clause.slice(match.index+match[0].length)
  if(/^\s*["'\x60]\s*$/.test(prefix)&&/^\s*["'\x60]\s*$/.test(suffix)&&/^\s*["'\x60][^"'\x60]+["'\x60]\s*$/.test(text.trim())&&!/ignore|disregard/i.test(match[0]))continue
  return true
 }
 return false
}
