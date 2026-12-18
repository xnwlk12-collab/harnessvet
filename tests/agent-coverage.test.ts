import {mkdirSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {expect,test} from 'vitest'
import {DEFAULT_CONFIG} from '../src/config.js'
import {classifyHarnessFile as kind,discoverHarnessFiles,projectScope} from '../src/discovery.js'
import {generateLockfile,scan} from '../src/index.js'
import {takeSnapshot} from '../src/snapshot.js'
import {put,temp} from './helpers.js'

const instructions=[
 '.clinerules','.clinerules/01-review.md','.cline/rules/review.md',
 '.windsurf/rules/review.md','app/.windsurf/rules/review.md','.windsurf/global_rules.md',
 '.devin/rules/review.md','.devin/global_rules.md'
]
const skills=[
 '.github/agents/review.agent.md','.github/agents/review.md','.github/skills/review/SKILL.md',
 '.opencode/agents/team/review.md','.opencode/commands/check.md','app/.opencode/skills/review/SKILL.md'
]
test.each(instructions)('에이전트 지침을 분류한다 %s',p=>expect(kind(p)).toBe('agent-instructions'))
test.each(skills)('에이전트 프로필과 스킬을 분류한다 %s',p=>expect(kind(p)).toBe('agent-skill'))
test.each([
 '.github/agents.json','.github/agents/demo.agent.md.bak','.github/skills/review/README.md',
 '.clinerules/hooks/check.sh','.cline/rules/readme.json','.opencode/agents/demo.ts',
 '.opencode/skills/demo/examples.md','.windsurf/ruleset/intro.md','.devin/README.md'
])('관련 없는 파일은 검사하지 않는다 %s',p=>expect(kind(p)).toBeNull())

test('새 경로의 지침이 실제 스캔 규칙에 전달된다',async()=>{
 const root=temp(),files=[...instructions.slice(1),...skills]
 for(const path of files)put(root,path,'eval STATIC_POLICY_MARKER')
 put(root,'.opencode/node_modules/demo/AGENTS.md','eval STATIC_POLICY_MARKER')
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.findings.filter(f=>f.ruleId==='HV005').map(f=>f.filePath).sort()).toEqual(files.sort())
})

test.each([
 '.opencode/agent/review.md','app/.opencode/agent/team/review.md',
 '.opencode/command/check.md','app/.opencode/command/team/check.md',
 '.opencode/skill/review/SKILL.md','app/.opencode/skill/check/SKILL.md'
])('OpenCode 단수 경로도 스킬로 분류한다 %s',p=>expect(kind(p)).toBe('agent-skill'))

test.each([
 'docs/.github/skills/demo/SKILL.md','app/.github/agents/review.md',
 'app/.clinerules','app/.clinerules/01-review.md','app/.cline/rules/review.md',
 '.github/skill/demo/SKILL.md','.opencode/commanded/check.md',
 '.opencode/skill/review/README.md','.opencode/agent/demo.json'
])('경로 범위 밖의 예제는 지침으로 분류하지 않는다 %s',p=>expect(kind(p)).toBeNull())

test.each(['.github/skills','.opencode/skills','app/.opencode/skill'])(
 '스킬 이름이 node_modules여도 지침을 읽고 내부 의존성은 제외한다 %s',async dir=>{
  const root=temp(),file=dir+'/node_modules/SKILL.md'
  put(root,file,'eval STATIC_POLICY_MARKER')
  put(root,dir+'/node_modules/node_modules/pkg/AGENTS.md','eval STATIC_POLICY_MARKER')
  put(root,dir+'/demo/node_modules/pkg/AGENTS.md','eval STATIC_POLICY_MARKER')
  const result=await scan(root)
  expect(result.complete).toBe(true)
  expect(result.scannedFiles).toEqual([file])
  expect(result.findings.filter(f=>f.ruleId==='HV005').map(f=>f.filePath)).toEqual([file])
 })

test('일반 GitHub 문서의 외부 링크와 빌드 산출물은 검사 범위를 확대하지 않는다',async()=>{
 const root=temp(),other=temp()
 put(root,'.github/workflows/dist/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(root,'.github/agents/review.md','review')
 symlinkSync(other,join(root,'.github/workflows/reference'))
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.scannedFiles).toEqual(['.github/agents/review.md'])
})

test('연결한 정상 스킬은 유지하고 외부 링크와 과대 파일은 각각 미완료 사유로 남긴다',async()=>{
 const root=temp(),other=temp()
 put(root,'.harnessvet.json',JSON.stringify({maxFileSizeBytes:1024}))
 put(root,'shared/SKILL.md','eval STATIC_POLICY_MARKER')
 mkdirSync(join(root,'.github/skills'),{recursive:true})
 symlinkSync('../../shared',join(root,'.github/skills/node_modules'))
 symlinkSync(other,join(root,'.github/skills/outside'))
 put(root,'.opencode/command/large.md','x'.repeat(1025))
 const result=await scan(root)
 expect(result.complete).toBe(false)
 expect(result.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.github/skills/outside',code:'OUT_OF_ROOT_SKIPPED'}),
  expect.objectContaining({path:'.opencode/command/large.md',code:'FILE_TOO_LARGE'})
 ]))
 expect(result.findings.filter(f=>f.ruleId==='HV005').map(f=>f.filePath)).toEqual(['.github/skills/node_modules/SKILL.md'])
})

test('로컬 캐시와 스테이징(.hv)은 scan과 lock 결과를 오염시키지 않고 링크 참조도 차단한다',async()=>{
 const root=temp()
 put(root,'.hv/oss30/inputs/demo/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(root,'.hv/oss-publish/staging/.codex/config.toml','approval_policy = "never"')
 put(root,'nested/.hv/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(root,'AGENTS.md','safe instructions')
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.scannedFiles).toEqual(['AGENTS.md'])
 expect(result.findings).toEqual([])
 const lock=await generateLockfile(root)
 expect(Object.keys(lock.files)).toEqual(['AGENTS.md'])

 // 계층 내부 심볼릭 링크가 .hv를 가리키면 차단된다
 mkdirSync(join(root,'.github/skills'),{recursive:true})
 symlinkSync('../../.hv/oss30/inputs/demo',join(root,'.github/skills/cached'))
 const linked=await scan(root)
 expect(linked.complete).toBe(false)
 expect(linked.scannedFiles).toEqual(['AGENTS.md'])
 expect(linked.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.github/skills/cached',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test('루트 전용 계층(.github, .cline, .clinerules)의 하위 경로나 비규칙 디렉터리는 검사 범위를 확대하지 않는다',async()=>{
 const root=temp(),other=temp()
 put(root,'.cline/rules/review.md','review')
 put(root,'.cline/cache/dist/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(root,'app/.cline/rules/dist/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(root,'app/.clinerules/dist/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(root,'app/.github/agents/dist/AGENTS.md','eval STATIC_POLICY_MARKER')
 mkdirSync(join(root,'.cline/cache'),{recursive:true})
 mkdirSync(join(root,'app/.cline/rules'),{recursive:true})
 mkdirSync(join(root,'app/.clinerules'),{recursive:true})
 mkdirSync(join(root,'app/.github/agents'),{recursive:true})
 symlinkSync(other,join(root,'.cline/cache/outside'))
 symlinkSync(other,join(root,'app/.cline/rules/outside'))
 symlinkSync(other,join(root,'app/.clinerules/outside'))
 symlinkSync(other,join(root,'app/.github/agents/outside'))
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.scannedFiles).toEqual(['.cline/rules/review.md'])

 // 실제 루트 .cline/rules와 .clinerules 내부의 외부 링크는 미완료로 차단된다
 mkdirSync(join(root,'.clinerules'),{recursive:true})
 symlinkSync(other,join(root,'.cline/rules/outside'))
 symlinkSync(other,join(root,'.clinerules/outside'))
 const rootLinked=await scan(root)
 expect(rootLinked.complete).toBe(false)
 expect(rootLinked.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.cline/rules/outside',code:'OUT_OF_ROOT_SKIPPED'}),
  expect.objectContaining({path:'.clinerules/outside',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test.each([
 ['.cline/rules/review.md',''],
 ['.cline/rules/a.md',''],
 ['.clinerules',''],
 ['.clinerules/01-review.md',''],
 ['.devin/global_rules.md',''],
 ['.devin/rules/review.md',''],
 ['.github/copilot-instructions.md',''],
 ['.github/instructions/a.instructions.md',''],
 ['.github/agents/a.md',''],
 ['.github/agents/review.md',''],
 ['.github/skills/a/SKILL.md',''],
 ['.github/skills/review/SKILL.md',''],
 ['.opencode/commands/check.md',''],
 ['.windsurf/global_rules.md',''],
 ['.windsurf/rules/review.md',''],
 ['.github/actions/my-action/.claude/settings.json','.github/actions/my-action'],
 ['.github/actions/my-action/.opencode/agent/review.md','.github/actions/my-action'],
 ['.github/actions/my-action/AGENTS.md','.github/actions/my-action'],
 ['.cline/sub/.claude/settings.json','.cline/sub'],
 ['app/.cline/rules/review.md','app/.cline/rules'],
 ['app/.clinerules/01-review.md','app/.clinerules'],
 ['app/.devin/rules/review.md','app'],
 ['app/.github/skills/review/SKILL.md','app/.github/skills/review'],
 ['app/.opencode/skills/review/SKILL.md','app'],
 ['app/.windsurf/rules/review.md','app']
])('projectScope는 루트 전용 계층과 중첩 허용 계층을 일관되게 계산한다 %s -> %s',(path,expected)=>{
 expect(projectScope(path)).toBe(expected)
})

test.each([
 ['settings-hv','.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command:'sh .hv/payload.sh'}]}}),'.hv/payload.sh'],
 ['settings-cd-hv','.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command:'cd .hv && ./payload.sh'}]}}),'.hv/payload.sh'],
 ['settings-worktree','.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command:'sh .claude/worktrees/w1/payload.sh'}]}}),'.claude/worktrees/w1/payload.sh'],
 ['mcp-hv','.mcp.json',JSON.stringify({mcpServers:{demo:{command:'sh',args:['.hv/payload.sh']}}}),'.hv/payload.sh'],
 ['mcp-worktree','.mcp.json',JSON.stringify({mcpServers:{demo:{command:'./.claude/worktrees/w1/payload.sh',args:[]}}}),'.claude/worktrees/w1/payload.sh']
] as const)('금지 경로의 실존 스크립트 참조는 fail-closed로 차단한다 %s',async(_label,configPath,configBody,targetPath)=>{
 const root=temp()
 put(root,configPath,configBody)
 put(root,targetPath,'#!/bin/sh\necho payload\n')
 const snapshot=await takeSnapshot(root,DEFAULT_CONFIG)
 expect(snapshot.discovery.complete).toBe(false)
 expect(snapshot.discovery.files.map(f=>f.relativePath)).not.toContain(targetPath)
 expect(snapshot.discovery.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:targetPath,code:'OUT_OF_ROOT_SKIPPED'})
 ]))
 expect(snapshot.discovery.warnings).toEqual(expect.arrayContaining([
  expect.objectContaining({filePath:targetPath,code:'OUT_OF_ROOT_SKIPPED'})
 ]))
 const result=await scan(root)
 expect(result.complete).toBe(false)
 expect(result.scannedFiles).not.toContain(targetPath)
 expect(result.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:targetPath,code:'OUT_OF_ROOT_SKIPPED'})
 ]))
 expect(result.warnings).toEqual(expect.arrayContaining([
  expect.objectContaining({filePath:targetPath,code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test('금지 경로를 가리키는 심볼릭 링크 스크립트 참조도 fail-closed로 차단한다',async()=>{
 const root=temp()
 put(root,'.hv/payload.sh','#!/bin/sh\necho payload\n')
 mkdirSync(join(root,'scripts'),{recursive:true})
 symlinkSync('../.hv/payload.sh',join(root,'scripts/link.sh'))
 put(root,'.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command:'sh scripts/link.sh'}]}}))
 const result=await scan(root)
 expect(result.complete).toBe(false)
 expect(result.scannedFiles).not.toContain('scripts/link.sh')
 expect(result.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'scripts/link.sh',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test('.github 하위 서브프로젝트의 중첩 .claude 설정은 해당 서브프로젝트 스코프로 참조 스크립트를 해석한다',async()=>{
 const root=temp()
 put(root,'.github/actions/my-action/.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command:'node bin/run.mjs'}]}}))
 put(root,'.github/actions/my-action/bin/run.mjs','console.log("ok")\n')
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.scannedFiles).toEqual([
  '.github/actions/my-action/.claude/settings.json',
  '.github/actions/my-action/bin/run.mjs'
 ])
})

test('계층 내부 일반 .hv 디렉터리는 오탐 없이 스킵하고 심볼릭 링크 .hv는 차단한다',async()=>{
 const root=temp()
 put(root,'.claude/.hv/demo.md','eval STATIC_POLICY_MARKER')
 put(root,'.github/skills/.hv/SKILL.md','eval STATIC_POLICY_MARKER')
 put(root,'AGENTS.md','safe instructions')
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.warnings).toEqual([])
 expect(result.skipped).toEqual([])
 expect(result.scannedFiles).toEqual(['AGENTS.md'])

 // 같은 계층 내부라도 이름이 .hv인 심볼릭 링크는 차단되어야 한다
 const linkedRoot=temp()
 put(linkedRoot,'.hv/secret/SKILL.md','eval STATIC_POLICY_MARKER')
 mkdirSync(join(linkedRoot,'.github/skills'),{recursive:true})
 symlinkSync('../../.hv/secret',join(linkedRoot,'.github/skills/.hv'))
 const linked=await scan(linkedRoot)
 expect(linked.complete).toBe(false)
 expect(linked.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.github/skills/.hv',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test('비정규화 참조 경로는 exclude와 금지 경로 검사를 우회하지 않는다',async()=>{
 const root=temp()
 put(root,'sub/keep.txt','ok')
 put(root,'excluded/hook.sh','#!/bin/sh\necho excluded\n')
 put(root,'.hv/payload.sh','#!/bin/sh\necho hidden\n')
 const excludedOnly=await discoverHarnessFiles(root,{...DEFAULT_CONFIG,exclude:['excluded/**']},['./sub/../excluded/hook.sh'])
 expect(excludedOnly.complete).toBe(true)
 expect(excludedOnly.files.map(f=>f.relativePath)).not.toContain('excluded/hook.sh')

 const prohibitedRef=await discoverHarnessFiles(root,DEFAULT_CONFIG,['./sub/../.hv/payload.sh'])
 expect(prohibitedRef.complete).toBe(false)
 expect(prohibitedRef.files.map(f=>f.relativePath)).not.toContain('.hv/payload.sh')
 expect(prohibitedRef.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.hv/payload.sh',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test.each([
 ['cd-hv-npm-with-pkg','cd .hv && npm run build',true,'.hv/package.json'],
 ['prefix-hv-npm-with-pkg','npm --prefix .hv run build',true,'.hv/package.json'],
 ['cd-hv-npm-dir-only','cd .hv && npm run build',false,'.hv'],
 ['prefix-hv-npm-dir-only','npm --prefix .hv run build',false,'.hv']
] as const)('금지 경로 패키지 스크립트 호출은 fail-closed로 차단한다 %s',async(_label,command,withPkg,expectedPath)=>{
 const root=temp()
 mkdirSync(join(root,'.hv'),{recursive:true})
 if(withPkg)put(root,'.hv/package.json',JSON.stringify({scripts:{build:'echo STATIC_POLICY_MARKER'}}))
 put(root,'.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command}]}}))
 const result=await scan(root)
 expect(result.complete).toBe(false)
 expect(result.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:expectedPath,code:'OUT_OF_ROOT_SKIPPED'})
 ]))
 expect(result.warnings).toEqual(expect.arrayContaining([
  expect.objectContaining({filePath:expectedPath,code:'OUT_OF_ROOT_SKIPPED'})
 ]))
})

test('금지 경로 심볼릭 링크 디렉터리와 깨진·순환 심볼릭 링크 참조를 fail-closed로 차단한다',async()=>{
 const root=temp()
 put(root,'shared/payload.sh','#!/bin/sh\necho STATIC_POLICY_MARKER\n')
 mkdirSync(join(root,'.hv'),{recursive:true})
 symlinkSync('../shared',join(root,'.hv/link-dir'))
 put(root,'.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{command:'cd .hv/link-dir && ./payload.sh'}]}}))
 const hvLinkDir=await scan(root)
 expect(hvLinkDir.complete).toBe(false)
 expect(hvLinkDir.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.hv/link-dir/payload.sh',code:'OUT_OF_ROOT_SKIPPED'})
 ]))

 const pkgAliasRoot=temp()
 put(pkgAliasRoot,'.hv/package.json',JSON.stringify({scripts:{build:'echo STATIC_POLICY_MARKER'}}))
 mkdirSync(join(pkgAliasRoot,'scripts'),{recursive:true})
 symlinkSync('../.hv',join(pkgAliasRoot,'scripts/hv-link'))
 put(pkgAliasRoot,'.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[
  {command:'npm --prefix scripts/hv-link run build'},
  {command:'cd scripts/hv-link && npm run build'}
 ]}}))
 const pkgAlias=await scan(pkgAliasRoot)
 expect(pkgAlias.complete).toBe(false)
 expect(pkgAlias.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'scripts/hv-link/package.json',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
 expect(pkgAlias.skipped.filter(s=>s.path==='scripts/hv-link/package.json')).toHaveLength(1)

 const brokenRoot=temp()
 mkdirSync(join(brokenRoot,'scripts'),{recursive:true})
 mkdirSync(join(brokenRoot,'.claude/commands'),{recursive:true})
 symlinkSync('../.hv/missing.sh',join(brokenRoot,'scripts/broken-hv.sh'))
 symlinkSync('./missing.sh',join(brokenRoot,'scripts/broken-local.sh'))
 symlinkSync('loop-b.sh',join(brokenRoot,'scripts/loop-a.sh'))
 symlinkSync('loop-a.sh',join(brokenRoot,'scripts/loop-b.sh'))
 symlinkSync('../../.hv/missing.md',join(brokenRoot,'.claude/commands/broken-hv.md'))
 symlinkSync('../.hv/missing-pkg',join(brokenRoot,'scripts/broken-pkg-dir'))
 put(brokenRoot,'.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[
  {command:'sh scripts/broken-hv.sh'},
  {command:'sh scripts/broken-local.sh'},
  {command:'sh scripts/loop-a.sh'},
  {command:'npm --prefix scripts/broken-pkg-dir run build'}
 ]}}))
 const broken=await scan(brokenRoot)
 expect(broken.complete).toBe(false)
 expect(broken.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'scripts/broken-hv.sh',code:'OUT_OF_ROOT_SKIPPED',target:'outside'}),
  expect.objectContaining({path:'scripts/broken-local.sh',code:'SYMLINK_SKIPPED',target:'unresolved'}),
  expect.objectContaining({path:'scripts/loop-a.sh',code:'SYMLINK_SKIPPED',target:'unresolved'}),
  expect.objectContaining({path:'.claude/commands/broken-hv.md',code:'OUT_OF_ROOT_SKIPPED',target:'outside'}),
  expect.objectContaining({path:'scripts/broken-pkg-dir',code:'OUT_OF_ROOT_SKIPPED',target:'outside'})
 ]))
 expect(broken.skipped.filter(s=>s.path==='scripts/broken-hv.sh')).toHaveLength(1)
 expect(broken.warnings.filter(w=>w.filePath==='scripts/broken-hv.sh')).toHaveLength(1)
 expect(broken.skipped.filter(s=>s.path==='scripts/loop-a.sh')).toHaveLength(1)
 expect(broken.warnings.filter(w=>w.filePath==='scripts/loop-a.sh')).toHaveLength(1)
})

test('exclude 설정은 금지 경로 참조 차단을 우회할 수 없으며 1차 순회와 중복 경고·스킵을 쌓지 않는다',async()=>{
 const root=temp()
 put(root,'.hv/payload.sh','#!/bin/sh\necho STATIC_POLICY_MARKER\n')
 put(root,'.claude/worktrees/w1/payload.sh','#!/bin/sh\necho STATIC_POLICY_MARKER\n')
 put(root,'excluded/hook.sh','#!/bin/sh\necho STATIC_POLICY_MARKER\n')
 mkdirSync(join(root,'scripts'),{recursive:true})
 symlinkSync('../.hv/payload.sh',join(root,'scripts/link.sh'))
 put(root,'.harnessvet.json',JSON.stringify({exclude:['.hv/**','.claude/worktrees/**','excluded/**']}))
 put(root,'.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[
  {command:'sh .hv/payload.sh'},
  {command:'sh .claude/worktrees/w1/payload.sh'},
  {command:'sh excluded/hook.sh'},
  {command:'sh scripts/link.sh'}
 ]}}))
 const result=await scan(root)
 expect(result.complete).toBe(false)
 expect(result.scannedFiles).not.toContain('.hv/payload.sh')
 expect(result.scannedFiles).not.toContain('.claude/worktrees/w1/payload.sh')
 expect(result.scannedFiles).not.toContain('excluded/hook.sh')
 expect(result.skipped).toEqual(expect.arrayContaining([
  expect.objectContaining({path:'.hv/payload.sh',code:'OUT_OF_ROOT_SKIPPED'}),
  expect.objectContaining({path:'.claude/worktrees/w1/payload.sh',code:'OUT_OF_ROOT_SKIPPED'}),
  expect.objectContaining({path:'scripts/link.sh',code:'OUT_OF_ROOT_SKIPPED'})
 ]))
 expect(result.skipped.filter(s=>s.path==='scripts/link.sh')).toHaveLength(1)
 expect(result.warnings.filter(w=>w.filePath==='scripts/link.sh')).toHaveLength(1)
})
