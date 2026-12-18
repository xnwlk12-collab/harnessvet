import {readFileSync} from 'node:fs'
import {expect,test} from 'vitest'
test('package lifecycle builds declared JS and declarations before packing',()=>{
 const p=JSON.parse(readFileSync('package.json','utf8'))
 expect(p.scripts.prepack).toBe('npm run build')
 expect(p.main).toBe('./dist/index.js')
 expect(p.types).toBe('./dist/index.d.ts')
 expect(p.dependencies).toEqual({ 'smol-toml':expect.any(String) })
})
test('release guide shows the actual pinned initialization and credential severity',()=>{
 const readme=readFileSync('README.md','utf8')
 expect(readme).not.toContain('creates a sample workflow for a repository carrying the trusted')
 expect(readme).toMatch(/public IP.{0,100}high/i)
 expect(readme).toMatch(/missing authentication.{0,100}low/i)
 const sec=readFileSync('SECURITY.md','utf8')
 expect(sec).toMatch(/incomplete/i)
})
