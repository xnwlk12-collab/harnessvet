import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {expect,test} from 'vitest'

test('외부 PR 예제가 배포할 검사기의 해시와 버전을 고정한다',()=>{
 const workflow=readFileSync('examples/review.yml','utf8')
 const digest=createHash('sha256').update(readFileSync('dist/cli.mjs')).digest('hex')
 expect(workflow).toContain(digest+'  scanner/dist/cli.mjs')
 expect(workflow).toContain('ref: v'+JSON.parse(readFileSync('package.json','utf8')).version)
})
test.each(['examples/review.yml','.github/workflows/review.yml'])('검사기는 제안된 변경과 분리한다 %s',path=>{
 const text=readFileSync(path,'utf8')
 expect(text).toContain('contents: read')
 expect(text).not.toMatch(/pull_request_target|node proposed\/|write:/)
 expect(text).toContain('compare proposed --base base --format markdown >> "$GITHUB_STEP_SUMMARY"')
})
test('비교 기능 도입 전에는 기준 브랜치의 고정된 표본 정책으로 전체 검사한다',()=>{
 expect(readFileSync('.github/workflows/review.yml','utf8')).toContain('scan proposed --config "$GITHUB_WORKSPACE/base/.harnessvet.json"')
})
