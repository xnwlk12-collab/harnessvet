import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { afterEach } from 'vitest'

const roots: string[] = []
export function temp() {
  mkdirSync('.hv/tmp', {recursive:true})
  const root = mkdtempSync(join(process.cwd(), '.hv/tmp/case-'))
  roots.push(root)
  return root
}
export function put(root:string, relative:string, body: string | Buffer) {
  const path = join(root, relative)
  mkdirSync(dirname(path), {recursive:true})
  writeFileSync(path, body)
  return path
}
afterEach(() => {
  for (const path of roots.splice(0)) rmSync(path,{recursive:true, force:true})
})
