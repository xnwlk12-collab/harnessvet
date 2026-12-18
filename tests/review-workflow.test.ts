import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {expect,test} from 'vitest'

test('외부 PR 예제가 배포할 검사기의 해시와 버전을 고정한다',()=>{
 const workflow=readFileSync('examples/review.yml','utf8')
 const digest=createHash('sha256').update(readFileSync('dist/cli.mjs')).digest('hex')
 expect(workflow).toContain(digest+'  scanner/dist/cli.mjs')
 expect(workflow).toContain('ref: v'+JSON.parse(readFileSync('package.json','utf8')).version)
})
const forbiddenWorkflowPattern =
 /pull_request_target|:\s*write\b|permissions:\s*write-all\b|node\b[^\n]*proposed\/|(?:\$\{?GITHUB_WORKSPACE\}?|\.)\/proposed\/|--config(?:=|\s+)["']?[^\s"']*proposed\b/i

test('금지 패턴이 YAML 쓰기 권한과 제안 경로 우회를 탐지한다',()=>{
 for(const sample of [
  'on: pull_request_target',
  '  contents: write',
  '  pull-requests: write',
  'permissions: write-all',
  'node proposed/dist/cli.mjs',
  'node ./proposed/dist/cli.mjs',
  'node "$GITHUB_WORKSPACE/proposed/dist/cli.mjs"',
  'node "${GITHUB_WORKSPACE}/proposed/dist/cli.mjs"',
  'node base/dist/cli.mjs scan proposed --config "$GITHUB_WORKSPACE/proposed/.harnessvet.json"',
  'node base/dist/cli.mjs scan proposed --config proposed/.harnessvet.json',
 ])expect(sample).toMatch(forbiddenWorkflowPattern)
})

test.each(['examples/review.yml','.github/workflows/review.yml'])('검사기는 제안된 변경과 분리한다 %s',path=>{
 const text=readFileSync(path,'utf8')
 expect(text).toContain('contents: read')
 expect(text).not.toMatch(forbiddenWorkflowPattern)
 const exclude=path.startsWith('.github/')?" --exclude 'tests/fixtures/**'":""
 expect(text).toContain('compare proposed --base base'+exclude+' --format markdown | tee -a "$GITHUB_STEP_SUMMARY"')
 expect(text).not.toContain('compare proposed --base base'+exclude+' --format markdown >> "$GITHUB_STEP_SUMMARY"')
 expect(text).toMatch(/set -[a-z]*o pipefail/)
})
test('비교 기능 도입 전에는 기준 브랜치의 고정된 표본 정책으로 전체 검사한다',()=>{
 expect(readFileSync('.github/workflows/review.yml','utf8')).toContain('scan proposed --config "$GITHUB_WORKSPACE/base/.harnessvet.json"')
})

test.each(['examples/review.yml','.github/workflows/review.yml'])('병합 커밋과 실제 첫 부모를 비교한다 %s',path=>{
 const text=readFileSync(path,'utf8')
 expect(text).toContain('ref: ${{ github.sha }}')
 expect(text).toContain('fetch-depth: 2')
 expect(text).toContain('git -C proposed rev-parse HEAD^1')
 expect(text).not.toContain('github.event.pull_request.base.sha')
})
test('기준 검사기와 비교 기능 유무에 따라 안전한 경로를 택한다',()=>{
 const text=readFileSync('.github/workflows/review.yml','utf8')
 expect(text).toContain('test -f base/dist/cli.mjs')
 expect(text).toContain("--exclude 'tests/fixtures/**'")
 expect(text).not.toContain('scan proposed --no-config')
})
test('릴리스 후보의 버전, 설치 안내와 검사기 해시가 일치한다',()=>{
 const read=(p:string)=>readFileSync(p,'utf8')
 const v=JSON.parse(read('package.json')).version
 expect(v).toBe('0.2.1')
 expect(read('benchmarks/README.md')).toContain(createHash('sha256').update(readFileSync('dist/cli.mjs')).digest('hex'))
 expect(read('README.md')).not.toMatch(/[가-힣]/)
 expect(read('CHANGELOG.md')).not.toMatch(/[가-힣]/)
 for(const path of ['README.md','README.ko.md']){
  const text=read(path)
  for(const marker of ['.github/instructions/*.instructions.md','.devin/','.opencode/skill/','--exclude','v0.2.1'])expect(text).toContain(marker)
 }
})
