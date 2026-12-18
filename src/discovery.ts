import {lstatSync,realpathSync,readdirSync,readlinkSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,relative,resolve,isAbsolute} from 'node:path'
import {inside,readBounded} from './config.js'
import type {HarnessKind,HarnessvetConfig,ScanWarning,SkippedEntry} from './types.js'

export interface DiscoveredFile {
  relativePath:string
  absolutePath:string
  kind:HarnessKind
  content:string
  sha256:string
}
export interface DiscoveryResult {files: DiscoveredFile[]; warnings: ScanWarning[]; skipped:SkippedEntry[]; complete:boolean}
const rootInstructions=new Set(['.clinerules','.cursorrules','.windsurfrules','.github/copilot-instructions.md'])
const rootOnlyScopeRe=/^(?:\.github\/(?:copilot-instructions\.md$|(?:agents|instructions|skills)\/)|\.cline\/rules\/|\.clinerules(?:\/|$))/
const nestedScopeDirs=new Set(['.agents','.claude','.codex','.cursor','.devin','.gemini','.opencode','.vscode','.windsurf'])
export function classifyHarnessFile(path:string):HarnessKind|null{
  if (/(?:^|\/)\.codex\/config\.toml$/.test(path)||path==='codex.toml')return 'codex-config'
  if(/(?:^|\/)\.codex\/hooks\.json$/.test(path))return 'codex-hooks'
  if(/(?:^|\/)\.gemini\/settings\.json$/.test(path))return 'gemini-config'
  if (/(?:^|\/)\.claude\/settings(?:\.local)?\.json$/.test(path))return 'claude-settings'
  if (/(?:^|\/)(?:\.mcp\.json|\.(?:cursor|vscode|codex)\/mcp\.json)$/.test(path)||path==='mcp.json')return 'mcp-config'
  if (rootInstructions.has(path)||/^(?:\.clinerules|\.cline\/rules)\/[^/]+\.md$/.test(path)||
      /^\.github\/instructions\/.*\.instructions\.md$/.test(path)||
      /(?:^|\/)\.(?:windsurf|devin)\/(?:global_rules\.md|rules\/[^/]+\.md)$/.test(path)||
      /(^|\/)(?:AGENTS(?:\.override)?|CLAUDE(?:\.local)?|GEMINI)\.md$/.test(path))return 'agent-instructions'
  if (/^\.github\/agents\/[^/]+\.md$/.test(path)||
      /^\.github\/skills\/[^/]+\/SKILL\.md$/.test(path)||
      /(?:^|\/)\.opencode\/(?:agents?|commands?)\/.+\.md$/.test(path)||
      /(?:^|\/)\.opencode\/skills?\/[^/]+\/SKILL\.md$/.test(path)||
      /(?:^|\/)\.(?:agents|claude)\/skills\/(?:.*\/)?SKILL\.md$|(?:^|\/)\.claude\/(?:rules|commands|agents)\/.*\.md$|(?:^|\/)\.cursor\/rules\/.*\.mdc$/.test(path))return 'agent-skill'
  if (/(?:^|\/)\.(?:claude|agents|codex)\/hooks\/.+/.test(path))return 'hook-script'
  return null
}
export function projectScope(path:string){
 const a=path.split('/')
 const special=a.findIndex(x=>nestedScopeDirs.has(x))
 if(special>=0)return a.slice(0,special).join('/')
 if(rootOnlyScopeRe.test(path))return ''
 return a.slice(0,-1).join('/')
}
function component(pattern:string,part:string) {
  let i=0,j=0,star=-1,resume=0
  while(j<part.length){
    if(pattern[i]==='*'){star=i++;resume=j}
    else if(pattern[i]==='?'||pattern[i]===part[j]){i++;j++}
    else if(star>=0){i=star+1;j=++resume}
    else return false
  }
  while(pattern[i]==='*') i++
  return i===pattern.length
}
function matchGlobParts(a:readonly string[],b:readonly string[]):boolean{
  let i=0,j=0,star=-1,resume=0
  while(j<b.length){
    if(a[i]==='**'){star=i++;resume=j}
    else if(i<a.length&&component(a[i]!,b[j]!)){i++;j++}
    else if(star>=0){i=star+1;j=++resume}
    else return false
  }
  while(a[i]==='**')i++
  return i===a.length
}
export function matchGlob(pattern:string,relativePath:string):boolean{
  return matchGlobParts(pattern.replace(/^\.?\//,'').split('/'),relativePath.split('/'))
}
export const compare=(a:string,b:string)=>a<b?-1:a>b?1:0
const skip = new Set(['.git','.hv','node_modules','dist','build','target','.venv','vendor'])
const prohibitedRe=/(?:^|[\\/])(?:\.git|\.hv)(?:[\\/]|$)|(?:^|[\\/])\.claude[\\/]worktrees(?:[\\/]|$)/
export const isProhibitedPath=(p:string)=>prohibitedRe.test(p)
const prohibited=isProhibitedPath
const worktreesRe=/(?:^|\/)\.claude\/worktrees$/
// 저장소 루트 전용(.github Copilot 경로, .cline/rules, .clinerules)과 중첩 허용 하네스 계층을 구분한다.
const layers=/^\.(?:github(?:$|\/(?:agents|instructions|skills)(?:\/|$))|cline(?:$|\/rules(?:\/|$))|clinerules(?:\/|$))|(?:^|\/)\.(?:agents|claude|codex|cursor|devin|gemini|opencode|vscode|windsurf)(?:\/|$)/
const dependencyNamedSkill=/^\.github\/skills\/node_modules$|(?:^|\/)(?:\.(?:claude|agents)\/skills|\.opencode\/skills?)\/node_modules$/
function hashFile(path:string,root:string){
  const before=lstatSync(path)
  if(!before.isFile()||!inside(root,realpathSync(path)))throw new Error('Unsafe input')
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
  try{
    const st=fstatSync(fd),digest=createHash('sha256'),buffer=Buffer.alloc(65536)
    if(!st.isFile()||st.ino!==before.ino||st.dev!==before.dev)throw new Error('Input changed during read')
    let size=0
    while(size<st.size){
      const n=readSync(fd,buffer,0,Math.min(st.size-size,buffer.length),null)
      if(!n)throw new Error('Truncated file')
      digest.update(buffer.subarray(0,n));size+=n
    }
    if(fstatSync(fd).size!==size)throw new Error('Input changed during read')
    return digest.digest('hex')
  }finally{closeSync(fd)}
}
export async function discoverHarnessFiles(targetDir:string,config:HarnessvetConfig,references:string[]=[]):Promise<DiscoveryResult>{
  const root=realpathSync(targetDir)
  if(!lstatSync(root).isDirectory())throw new Error('Directory required')
  const files:DiscoveredFile[]=[],warnings:ScanWarning[]=[],skipped:SkippedEntry[]=[]
  const paths=new Set<string>(),pending:Array<{dir:string;parents:ReadonlySet<string>}>= [{dir:'',parents:new Set()}]
  let visits=0
  let complete=true
  const excludeParts=config.exclude.map(g=>g.replace(/^\.?\//,'').split('/'))
  const excluded=excludeParts.length?(p:string)=>{const parts=p.split('/');return excludeParts.some(g=>matchGlobParts(g,parts))}:()=>false
  const warned=new Set<string>(),omitted=new Set<string>()
  function warn(path:string,code:ScanWarning['code'],message:string){
    const k=path+'\0'+code
    if(warned.has(k))return
    warned.add(k)
    warnings.push({code,filePath:path,message})
  }
  function omit(path:string,code:ScanWarning['code'],message:string,relevant:boolean,extra:Omit<SkippedEntry,'path'|'code'>={}){
    if(relevant)complete=false
    warn(path,code,message)
    const k=path+'\0'+code
    if(omitted.has(k))return
    omitted.add(k)
    skipped.push({path,code,...extra})
  }
  function file(p:string,kind:HarnessKind|null,knownParent?:string,referenced=false){
    if(paths.has(p))return
    paths.add(p)
    const path=join(root,p)
    let parent:string
    if(knownParent!==undefined){
      parent=knownParent
    }else{
      parent=realpathSync(resolve(path,'..'))
      if(!inside(root,parent)||prohibited(relative(root,parent)))return
    }
    const leaf=p.slice(p.lastIndexOf('/')+1), physical=join(parent,leaf),st=lstatSync(physical)
    let actual=physical,info=st
    if(st.isSymbolicLink()){
      const raw=readlinkSync(physical),digest=createHash('sha256').update(raw).digest('hex')
      const relevant=referenced||!!kind&&kind!=='hook-script'||layers.test(p)
      try{
        actual=realpathSync(physical)
        if(!inside(root,actual)||prohibited(relative(root,actual))){omit(p,'OUT_OF_ROOT_SKIPPED','Link leaves root',relevant,{target:'outside',sha256:digest});return}
        info=lstatSync(actual)
        if(!info.isFile()){omit(p,'SYMLINK_SKIPPED','Directory or special link not followed',relevant,{target:relative(root,actual),sha256:digest});return}
      }catch{
        const target=resolve(parent,raw)
        const outside=!inside(root,target)||prohibited(relative(root,target))
        omit(p,outside?'OUT_OF_ROOT_SKIPPED':'SYMLINK_SKIPPED','Broken or circular link not followed',relevant,{target:outside?'outside':'unresolved',sha256:digest});return
      }
    }
    if(!kind)return
    if(!info.isFile()){omit(p,'UNSUPPORTED_FILE','Non-regular path omitted',kind!=='hook-script');return}
    if(info.size>config.maxFileSizeBytes){
      omit(p,'FILE_TOO_LARGE','File exceeds configured limit',kind!=='hook-script',{sha256:hashFile(actual,root)})
      return
    }
    const bytes=readBounded(actual,config.maxFileSizeBytes,root),binary=bytes.subarray(0,8192).includes(0)
    if(binary)warn(p,'BINARY_SKIPPED',kind==='hook-script'?'Binary script locked by hash':'NUL found; inspecting as text')
    files.push({relativePath:p,absolutePath:path,kind,content:binary&&kind==='hook-script'?'':bytes.toString('utf8'),
      sha256:createHash('sha256').update(bytes).digest('hex')})
  }
  while(pending.length){
    const {dir,parents}=pending.pop()!,current=join(root,dir)
    let canonical:string
    try{canonical=realpathSync(current)}catch{
      omit(dir,'SYMLINK_SKIPPED','Unresolved directory not traversed',layers.test(dir));continue
    }
    if(!inside(root,canonical)||prohibited(relative(root,canonical))){
      omit(dir,'OUT_OF_ROOT_SKIPPED','Directory outside allowed scope',layers.test(dir),{target:'outside'});continue
    }
    if(parents.has(canonical)){
      omit(dir,'SYMLINK_SKIPPED','Circular directory link not traversed',true,{target:relative(root,canonical)});continue
    }
    let parentSet:ReadonlySet<string>|undefined
    const nextParents=()=>{if(!parentSet){const s=new Set(parents);s.add(canonical);parentSet=s}return parentSet}
    for(const item of readdirSync(canonical,{withFileTypes:true})){
      if(++visits>250000){
        omit(dir||'.','DIRECTORY_SKIPPED','Directory traversal limit reached',true)
        pending.length=0;break
      }
      const name=item.name,p=dir?dir+'/'+name:name,layer=layers.test(p)
      if(name==='.git'||excluded(p))continue
      if(name==='.hv'&&(item.isDirectory()||item.isFile()))continue
      if(worktreesRe.test(p)&&item.isDirectory()){
        warn(p,'DIRECTORY_SKIPPED','Separate worktrees not inspected');continue
      }
      if(item.isDirectory()||item.isSymbolicLink()&&layer){
        if(!layer&&skip.has(name))continue
        if(layer&&name==='node_modules'&&!dependencyNamedSkill.test(p)){
          warn(p,'DIRECTORY_SKIPPED','Dependency directory not inspected');continue
        }
        if(item.isDirectory()){pending.push({dir:p,parents:nextParents()});continue}
        try{
          const next=realpathSync(join(canonical,name))
          if(inside(root,next)&&!prohibited(relative(root,next))&&lstatSync(next).isDirectory()){
            pending.push({dir:p,parents:nextParents()});continue
          }
        }catch{}
      }
      const kind=classifyHarnessFile(p)
      if(!kind&&item.isFile())continue
      file(p,kind,canonical)
    }
  }
  const tracked=new Set(files.map(f=>f.relativePath))
  for(const p of references){
    if(!p||isAbsolute(p))continue
    const path=resolve(root,p)
    if(!inside(root,path)||path===root)continue
    const key=relative(root,path).split('\\').join('/')
    if(!key||key.startsWith('..'))continue
    if(tracked.has(key))continue
    if(prohibited(key)){
      try{
        const st=lstatSync(path)
        if(st.isFile()||st.isSymbolicLink()||st.isDirectory()){
          omit(key,'OUT_OF_ROOT_SKIPPED','Reference points to prohibited internal path',true)
          tracked.add(key)
        }
      }catch(e){
        const code=(e as NodeJS.ErrnoException).code
        if(code!=='ENOENT'&&code!=='ENOTDIR')throw e
      }
      continue
    }
    if(excluded(key))continue
    paths.delete(key)
    try{
      const realParent=realpathSync(resolve(path,'..'))
      if(!inside(root,realParent)||prohibited(relative(root,realParent))){
        const st=lstatSync(path)
        if(st.isFile()||st.isSymbolicLink()||st.isDirectory()){
          omit(key,'OUT_OF_ROOT_SKIPPED','Reference points to prohibited internal path',true)
          tracked.add(key)
        }
        continue
      }
      file(key,'hook-script',realParent,true);tracked.add(key)
    }catch(e){
      const code=(e as NodeJS.ErrnoException).code
      if(code!=='ENOENT'&&code!=='ENOTDIR')throw e
    }
  }
  files.sort((a,b)=>compare(a.relativePath,b.relativePath))
  warnings.sort((a,b)=>compare(a.filePath,b.filePath))
  skipped.sort((a,b)=>compare(a.path,b.path))
  return {files,warnings,skipped,complete}
}
