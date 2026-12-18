import {readFileSync} from 'node:fs'
import {expect,test} from 'vitest'
const read=(file:string)=>readFileSync(file,'utf8')
const project='https://github.com/xnwlk12-collab/harnessvet'
test('public metadata names the official repository and reporting routes',()=>{
 const p=JSON.parse(read('package.json'))
 expect(p.keywords).toEqual(expect.arrayContaining(['mcp','sarif','secret-scanning']))
 expect(p.repository).toEqual({type:'git',url:'git+'+project+'.git'})
 expect(p.homepage).toBe(project+'#readme')
 expect(p.bugs).toEqual({url:project+'/issues'})
 const readme=read('README.md')
 for(const url of [project,p.homepage,p.bugs.url,project+'/security/code-scanning']){
  expect(readme).toContain('('+url+')')
 }
 expect(read('SECURITY.md')).toContain('('+project+'/security/advisories)')
})
test('lets only the official main branch request SARIF write permissions',()=>{
 const workflow=read('.github/workflows/code-scanning.yml')
 expect(workflow).toMatch(/^on:\s*\n {2}push:\s*\n {4}branches: \[main\]\n {2}workflow_dispatch:/m)
 expect(workflow).not.toMatch(/pull_request|checkout.+head\.sha/)
 expect(workflow).toContain('permissions: {}')
 expect(workflow).toContain('contents: read')
 expect(workflow).toContain('security-events: write')
 expect(workflow).toContain("github.ref == 'refs/heads/main' && github.repository == 'xnwlk12-collab/harnessvet'")
 expect(workflow).toContain('persist-credentials: false')
 expect(workflow).toContain('uses: ./')
 expect(workflow).toContain("upload-sarif: 'true'")
 expect(read('action.yml')).toMatch(/^branding:\n {2}icon: shield\n {2}color: blue$/m)
 expect(read('.github/workflows/ci.yml')).toContain('node: [20, 22, 24]')
})
test('public planning docs do not expose personal workspace details',()=>{
 for(const file of ['docs/DESIGN.md','docs/PLAN.md']){
  expect(read(file)).not.toMatch(/(?:\/srv\/|\/home\/|[A-Z]:\\Users\\)|(?:[A-Z]+_){1,}[A-Z]+\.md\b/)
 }
})
test('reporting policy provides official private procedure and no public vulnerability dumps',()=>{
 expect(read('SECURITY.md')).toContain('Report a vulnerability')
 expect(read('SECURITY.md')).toMatch(/private vulnerability reporting/i)
 expect(read('SECURITY.md')).toContain('https://docs.github.com/')
 expect(read('SECURITY.md')).toMatch(/do not post.*public/i)
})

test('documents actual incomplete scan status and the published corpus report',()=>{
 const readme=read('README.md')
 expect(readme).toMatch(/Exit 1[^.]+incomplete scan/i)
 expect(readme).toMatch(/exit 2[^.]+invalid arguments or input/i)
 expect(readme).toContain('--allow-incomplete')
 expect(readme).toContain('/blob/main/docs/OSS_CORPUS_EVAL.md)')
})
