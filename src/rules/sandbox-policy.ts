import {commands,interpreters,programName,shell,wrapper} from '../commands.js'
import {define,at,documents,type RuleContext,type RuleDefinition} from './common.js'
const kind='sandbox-policy'
const runners = new Set(['npx','bunx','pnpx','uvx'])
const runnerOptionValues = new Set(['--package','-p','--registry','--prefix','--cache','--cwd','--from','--with','--with-requirements','--index','--index-url','--python','--directory'])
const riskyPrograms = new Set(['curl','wget','irm','rm','eval'])
const defaultEval = new Set(['-e','-c','--eval'])
const interpreterEval:ReadonlyMap<string,ReadonlySet<string>> = new Map([
  ['node',new Set(['-e','--eval','-p','--print'])],
  ['bun',new Set(['-e','--eval','-p','--print'])],
  ['perl',new Set(['-e','-E'])],
  ['php',new Set(['-r'])],
])
const sharedValueOptions = new Set(['--config','-C','--import','--require','--loader','--experimental-loader','--conditions','--inspect-port','--env-file','--env-file-if-exists','--location','--cert','--unsafely-ignore-certificate-errors','--extension','--node-modules-dir','--lock','--log-level'])
const interpreterValueOptions:ReadonlyMap<string,ReadonlySet<string>> = new Map([
  ['python',new Set(['-W','-X','--check-hash-based-pycs'])],
  ['node',new Set(['--input-type','-r'])],
  ['bun',new Set(['--cwd'])],
  ['php',new Set(['-d'])],
  ['ruby',new Set(['-I','-r'])],
  ['perl',new Set(['-I'])],
  ['uv',runnerOptionValues],
])
const scriptSubcommands:ReadonlyMap<string,readonly string[]> = new Map([
  ['deno',['run','eval','task','serve']],
  ['bun',['run','x','exec']],
  ['uv',['run','tool']],
])
const packageSubcommands:ReadonlyMap<string,readonly string[]> = new Map([
  ['npm',['exec']],
  ['pnpm',['dlx','exec']],
  ['yarn',['dlx']],
])
const python=/^python(?:[23](?:\.\d+)?)?$/
const assignment=/^[A-Za-z_][A-Za-z0-9_]*=/

function wildcardSelection(program:string,args:string[],runner:boolean):boolean {
  const language=python.test(program)?'python':program
  const required=packageSubcommands.get(program)
  const evaluation=interpreterEval.get(language)??defaultEval
  let packageRunner=runner||required!==undefined
  let values=packageRunner?runnerOptionValues:interpreterValueOptions.get(language)
  let subcommands=required??scriptSubcommands.get(program)
  let optionsEnded=false
  for (let i=0;i<args.length;i++) {
    const arg=args[i]!
    if(!optionsEnded&&arg==='--'){optionsEnded=true;continue}
    const eq=arg.indexOf('='),flag=eq<0?arg:arg.slice(0,eq)
    if(!optionsEnded&&arg.startsWith('-')){
      if(flag.includes('*'))return true
      if(!packageRunner&&(evaluation.has(flag)||language==='python'&&flag==='-m')){
        return (eq<0?args[i+1]:arg.slice(eq+1))?.includes('*')??false
      }
      if(eq>=0){
        if(arg.slice(eq+1).includes('*'))return true
      }else if(values?.has(flag)||(!packageRunner&&sharedValueOptions.has(flag))){
        if(args[++i]?.includes('*'))return true
      }
      continue
    }
    if(subcommands?.includes(arg)){
      subcommands=program==='uv'&&arg==='tool'?['run']:undefined
      if(program==='bun'&&arg==='x'){
        packageRunner=true
        values=runnerOptionValues
      }
      continue
    }
    return arg.includes('*')
  }
  return false
}

function broadGrant(value: string): boolean {
  const grant = value.trim()
  if (grant === '*' || /^(?:bash|powershell)$/i.test(grant)) return true
  if (!grant.includes('*')) return false
  const opening = grant.indexOf('(')
  if (opening < 0 || !grant.endsWith(')') || !/^(?:bash|powershell)$/i.test(grant.slice(0,opening))) return false

  // Normalize the legacy colon wildcard without touching drive letters or ordinary arguments.
  const body = grant.slice(opening+1,-1).trim().replace(/:\s*\*$/, ' *').trim()
  if (body === '*') return true
  return commands(body).some(({words}) => {
    const first=words.findIndex(word=>!assignment.test(word.value))
    if(first<0)return false
    const command=words[first]!.value
    if(command.includes('*'))return true
    const program=programName(command)
    const args=words.slice(first+1).map(word=>word.value)
    if(!args.some(arg=>arg.includes('*')))return false
    if(shell.test(program)||wrapper.test(program)||riskyPrograms.has(program))return true
    if(runners.has(program))return wildcardSelection(program,args,true)
    return (interpreters.test(program)||packageSubcommands.has(program))&&wildcardSelection(program,args,false)
  })
}

function policy(ctx:RuleContext,agent:string,key:RegExp,value:RegExp | ((grant:string)=>boolean)){
  const matches = typeof value === 'function' ? value : (grant:string)=>value.test(grant)
  return documents(ctx,doc=>doc.permissions.filter(p=>p.agent===agent&&key.test(p.key)&&matches(p.value)).map(p=>({...at(doc,p.line),detail:p.key})))
}
export const SANDBOX_POLICY_RULES:readonly RuleDefinition[]=[
  define('HV006','Unrestricted filesystem access',kind,'critical',250,'Use a read-only or workspace sandbox.',
    c=>policy(c,'codex',/(?:^|\.)sandbox(?:_mode)?$/,/^danger-full-access$/)),
  define('HV007','Approval disabled',kind,'high',862,'Require approvals for sensitive actions.',
    c=>policy(c,'codex',/(?:^|\.)(?:approval_policy|ask_for_approval)$/,/^never$/)),
  define('HV008','Bypassed tool permissions',kind,'critical',862,'Remove permission bypass settings.',c=>[
    ...policy(c,'claude',/^permissions\.defaultMode$/,/^bypassPermissions$/),
    ...documents(c,d=>{
      if(!['claude-settings','hook-script','codex-config','mcp-config','codex-hooks','gemini-config'].includes(d.file.kind))return []
      const line=d.lineIndex.lines.findIndex(s=>/--(?:dangerously-skip-permissions|dangerously-bypass-approvals-and-sandbox|yolo)\b/.test(s))
      return line<0?[]:[at(d,line+1)]
    })
  ]),
  define('HV009','Broad tool grants',kind,'high',250,'Allow only the required tool and arguments.',
    c=>[...policy(c,'claude',/^enableAllProjectMcpServers$/,/^true$/),...policy(c,'claude',/^permissions\.allow$/,broadGrant)]),
  define('HV010','Sandbox network enabled',kind,'medium',284,'Disable unneeded sandbox network access.',
    c=>policy(c,'codex',/(?:^|\.)sandbox_workspace_write\.network_access$/,/^true$/))
]
