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
export function classifyHarnessFile(path:string):HarnessKind|null{
  if (/(?:^|\/)\.codex\/config\.toml$/.test(path)||path==='codex.toml')return 'codex-config'
  if(/(?:^|\/)\.codex\/hooks\.json$/.test(path))return 'codex-hooks'
  if(/(?:^|\/)\.gemini\/settings\.json$/.test(path))return 'gemini-config'
  if (/(?:^|\/)\.claude\/settings(?:\.local)?\.json$/.test(path))return 'claude-settings'
  if (/(?:^|\/)(?:\.mcp\.json|\.(?:cursor|vscode|codex)\/mcp\.json)$/.test(path)||path==='mcp.json')return 'mcp-config'
  if (path==='.clinerules'||/^(?:\.clinerules|\.cline\/rules)\/[^/]+\.md$/.test(path)||
      /(?:^|\/)\.(?:windsurf|devin)\/(?:global_rules\.md|rules\/[^/]+\.md)$/.test(path))return 'agent-instructions'
  if (/^\.github\/agents\/[^/]+\.md$/.test(path)||
      /(?:^|\/)\.opencode\/(?:agents|commands)\/.+\.md$/.test(path)||
      /(?:^|\/)\.(?:opencode|github)\/skills\/[^/]+\/SKILL\.md$/.test(path))return 'agent-skill'
  if (/(^|\/)(?:AGENTS(?:\.override)?|CLAUDE(?:\.local)?|GEMINI)\.md$/.test(path)||
      (['.cursorrules','.windsurfrules','.github/copilot-instructions.md'].includes(path)||/^\.github\/instructions\/.*\.instructions\.md$/.test(path)))return 'agent-instructions'
  if (/(?:^|\/)\.(?:agents|claude)\/skills\/(?:.*\/)?SKILL\.md$|(?:^|\/)\.claude\/(?:rules|commands|agents)\/.*\.md$|(?:^|\/)\.cursor\/rules\/.*\.mdc$/.test(path))return 'agent-skill'
  if (/(?:^|\/)\.(?:claude|agents|codex)\/hooks\/.+/.test(path))return 'hook-script'
  return null
}
export function projectScope(path:string){
 const a=path.split('/')
 const special=a.findIndex(x=>['.claude','.agents','.codex','.cursor','.vscode','.gemini'].includes(x))
 return a.slice(0,special>=0?special:-1).join('/')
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
export function matchGlob(pattern:string,relativePath:string):boolean{
  const a=pattern.replace(/^\.?\//,'').split('/'), b=relativePath.split('/')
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
export const compare=(a:string,b:string)=>a<b?-1:a>b?1:0
const skip = new Set(['.git','node_modules','dist','build','target','.venv','vendor'])
const prohibited=(p:string)=>/(?:^|[\\/])\.git(?:[\\/]|$)|(?:^|[\\/])\.claude[\\/]worktrees(?:[\\/]|$)/.test(p)
const layers=/(?:^|\/)\.(?:agents|claude|cline|clinerules|codex|cursor|devin|gemini|github|opencode|vscode|windsurf)(?:\/|$)/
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
  const excluded=(p:string)=>config.exclude.some(g=>matchGlob(g,p))
  function warn(path:string,code:ScanWarning['code'],message:string){warnings.push({code,filePath:path,message})}
  function omit(path:string,code:ScanWarning['code'],message:string,relevant:boolean,extra:Omit<SkippedEntry,'path'|'code'>={}){
    warn(path,code,message);skipped.push({path,code,...extra})
    if(relevant)complete=false
  }
  function file(p:string,kind:HarnessKind|null){
    if(paths.has(p))return
    paths.add(p)
    const path=join(root,p)
    const parent=realpathSync(resolve(path,'..'))
    if(!inside(root,parent)||prohibited(relative(root,parent)))return
    const leaf=p.slice(p.lastIndexOf('/')+1), physical=join(parent,leaf),st=lstatSync(physical)
    let actual=physical,info=st
    if(st.isSymbolicLink()){
      const raw=readlinkSync(physical),digest=createHash('sha256').update(raw).digest('hex')
      const relevant=!!kind&&kind!=='hook-script'||layers.test(p)
      try{
        actual=realpathSync(physical)
        if(!inside(root,actual)||prohibited(relative(root,actual))){omit(p,'OUT_OF_ROOT_SKIPPED','Link leaves root',relevant,{target:'outside',sha256:digest});return}
        info=lstatSync(actual)
        if(!info.isFile()){omit(p,'SYMLINK_SKIPPED','Directory or special link not followed',relevant,{target:relative(root,actual),sha256:digest});return}
      }catch{
        const outside=!inside(root,resolve(path,'..',raw))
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
    const parentSet=new Set(parents);parentSet.add(canonical)
    for(const item of readdirSync(canonical,{withFileTypes:true})){
      if(++visits>250000){
        omit(dir||'.','DIRECTORY_SKIPPED','Directory traversal limit reached',true)
        pending.length=0;break
      }
      const name=item.name,p=dir?dir+'/'+name:name,layer=layers.test(p)
      if(name==='.git'||excluded(p))continue
      if(/(?:^|\/)\.claude\/worktrees$/.test(p)){
        warn(p,'DIRECTORY_SKIPPED','Separate worktrees not inspected');continue
      }
      if(item.isDirectory()||item.isSymbolicLink()&&layer){
        if(!layer&&skip.has(name))continue
        if(layer&&name==='node_modules'&&!/(?:^|\/)\.(?:claude|agents)\/skills\/node_modules$/.test(p)){
          warn(p,'DIRECTORY_SKIPPED','Dependency directory not inspected');continue
        }
        if(item.isDirectory()){pending.push({dir:p,parents:parentSet});continue}
        try{
          const next=realpathSync(join(canonical,name))
          if(inside(root,next)&&!prohibited(relative(root,next))&&lstatSync(next).isDirectory()){
            pending.push({dir:p,parents:parentSet});continue
          }
        }catch{}
      }
      file(p,classifyHarnessFile(p))
    }
  }
  const tracked=new Set(files.map(f=>f.relativePath))
  for(const p of references){
    if(!p||isAbsolute(p)||excluded(p)||prohibited(p))continue
    const path=resolve(root,p)
    if(!inside(root,path)||path===root)continue
    const key=relative(root,path).split('\\').join('/')
    if(tracked.has(key))continue
    paths.delete(key)
    try{
      if(!inside(root,realpathSync(resolve(path,'..'))))continue
      file(key,'hook-script');tracked.add(key)
    }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
  }
  files.sort((a,b)=>compare(a.relativePath,b.relativePath))
  warnings.sort((a,b)=>compare(a.filePath,b.filePath))
  skipped.sort((a,b)=>compare(a.path,b.path))
  return {files,warnings,skipped,complete}
}
