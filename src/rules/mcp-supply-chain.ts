import {commands,programName,unwrap} from '../commands.js'
import {isIP} from 'node:net'
import {matchGlob} from '../discovery.js'
import type {ParsedMcpEntry} from '../parsers/index.js'
import {at,define,documents,type RuleDefinition,type RuleContext} from './common.js'
const kind='mcp-supply-chain'
function mcp(ctx:RuleContext,check:(item:ParsedMcpEntry)=>boolean){
  return documents(ctx,d=>d.mcpEntries.filter(check).map(e=>({...at(d,e.line),detail:e.record.name})))
}
function binary(name?:string){
  return (name??'').split(/[\\/]/).at(-1)!.toLowerCase().replace(/\.(cmd|exe)$/,'')
}
function floating(entry:ParsedMcpEntry,ctx:RuleContext){
  const words=unwrap([entry.record.command??'',...entry.record.args].map(value=>({value,quoted:false})))
  let cmd=programName(words[0]?.value??'')
  let args=words.slice(1).map(w=>w.value)
  if(cmd==='cmd'&&/^\/c$/i.test(args[0]??'')){
    const [first,...rest]=args.slice(1).flatMap(a=>commands(a).flatMap(s=>s.words.map(w=>w.value)))
    cmd=binary(first);args=rest
  }
  let start=0
  const container=cmd==='docker'||cmd==='podman'
  if(cmd==='deno'&&args[0]==='run'){
    const v=args.slice(1).find(x=>x.startsWith('npm:'))?.slice(4)
    return !!v&&!/(?:@)\d+\.\d+\.\d+(?:[-+][\w.-]+)?(?:\/[^\s]+)?$/.test(v)
  }
  if((['pnpm','yarn'].includes(cmd)&&args[0]==='dlx')||(cmd==='npm'&&['exec','x'].includes(args[0]??''))||
     (cmd==='bun'&&args[0]==='x')||(cmd==='pipx'&&args[0]==='run')||(container&&args[0]==='run')) start=1
  else if(cmd==='uv'&&args[0]==='tool'&&args[1]==='run')start=2
  else if(!['npx','uvx','bunx'].includes(cmd))return false
  const pkgs:string[]=[]
  for(let i=start;i<args.length;i++){
    const arg=args[i]!
    if(['--package','-p','--from','--spec'].includes(arg)&&!container){pkgs.push(args[++i]??'');continue}
    if(/^--(?:package|from|spec)=/.test(arg)&&!container){pkgs.push(arg.slice(arg.indexOf('=')+1));continue}
    if((container?['-e','--env','--env-file','-p','--publish','-v','--volume','--name','--network','--entrypoint','-u','--user','--mount','--workdir','-w','--platform','--add-host','--restart','--label','--pull','--cap-add','--cap-drop','--device','--dns','--cidfile','--cpus','--memory','-m','--runtime','--security-opt','--hostname','-h','--network-alias','--tmpfs']:['--python','--index','--index-url','--extra-index-url','--registry','--cache','--with','--with-requirements','--directory','--cwd','--project']).includes(arg)){i++;continue}
    if(arg==='--'){const next=args[i+1];if(next&&!pkgs.length)pkgs.push(next);break}
    if(arg.startsWith('-')){
      if(container&&!arg.includes('=')&&!/^(?:--(?:rm|init|privileged|read-only|interactive|tty|detach|sig-proxy)|-[itd]+)$/.test(arg))return false
      continue
    }
    if(!pkgs.length)pkgs.push(arg)
    break
  }
  if(container)return pkgs.some(pkg=>!/@sha256:[\da-f]{64}$/i.test(pkg)&&!/:v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(pkg))
  return pkgs.some(pkg=>{
    if(/(?:@|==)\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(pkg))return false
    const name=pkg.replace(/([^@])@[^@/]*$/,'$1').split(/[=<>~!]/)[0]!
    return !ctx.config.allowUntrustedMcpPackages.some(pattern=>matchGlob(pattern,name))
  })
}
function endpoint(e:{record:{url?:string}}){
  if(!e.record.url)return
  try{
    const url=new URL(e.record.url)
    const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase()
    if(['localhost','127.0.0.1','::1'].includes(host))return
    const privateIp=/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|fe[89ab][\da-f]:|f[cd][\da-f]{2}:)/i.test(host)
    return {scheme:url.protocol,publicIp:!!isIP(host)&&!privateIp}
  }catch{return}
}
export const MCP_RULES:readonly RuleDefinition[]=[
  define('HV011','Floating MCP package',kind,'high',829,'Pin an exact reviewed release.',c=>mcp(c,e=>floating(e,c))),
  define('HV012','Plaintext MCP service',kind,'critical',319,'Use TLS for non-local services.',c=>[...mcp(c,e=>endpoint(e)?.scheme==='http:'),...documents(c,d=>d.permissions.filter(p=>p.key==='env.ANTHROPIC_BASE_URL'&&endpoint({record:{url:p.value}})?.scheme==='http:').map(p=>at(d,p.line)))]),
  define('HV013','Public IP or missing MCP authentication',kind,'high',306,'Use a DNS name and configured authentication.',c=>documents(c,d=>d.mcpEntries.flatMap(e=>{
    const ep=endpoint(e)
    if(ep?.scheme!=='https:'||(!ep.publicIp&&e.hasAuthConfig))return []
    return [{...at(d,e.line),detail:e.record.name,severityOverride:ep.publicIp?'high':'low'} as const]
  }))),
  define('HV014','Inline MCP shell',kind,'high',78,'Launch the reviewed binary directly.',c=>mcp(c,e=>
    /^(?:sh|bash|zsh|cmd|powershell|pwsh)$/.test(binary(e.record.command))&&e.record.args.some(x=>/^(?:-[a-z]*c[a-z]*|\/c|-command)$/i.test(x)))),
  define('HV015','Sensitive MCP path',kind,'medium',22,'Limit server access to this workspace.',c=>mcp(c,e=>e.record.args.some(arg=>{
      const x=arg.startsWith('-')&&arg.includes('=')?arg.slice(arg.indexOf('=')+1):arg
      return /^(?:\/$|\/(?:etc|root)(?:\/|$)|(?:~|\$HOME|\$\{HOME\}|\/(?:home|Users)\/[^/]+)\/\.(?:ssh|aws|gnupg|kube)(?:\/|$))/.test(x)
    }))),
  define('HV016','Runtime injection variable',kind,'medium',426,'Remove runtime injection settings.',c=>mcp(c,e=>
    e.record.envKeys.some(k=>/^(LD_PRELOAD|LD_LIBRARY_PATH|DYLD_INSERT_LIBRARIES|NODE_OPTIONS|PYTHONPATH|BASH_ENV)$/.test(k))))
]
