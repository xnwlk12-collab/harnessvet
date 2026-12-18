import {test,expect} from 'vitest'
import {put,temp} from './helpers.js'
import {scan,generateLockfile,verifyLockfile} from '../src/index.js'
const commands=['cd tools && ./read.sh','bash -c "sh tools/read.sh"','python3 -u helper.py','node --no-warnings assemble.mjs','node --import=./loaded.mjs file','uv run helper.py','npm run prepare-fixture','bash '+'$\u007bCLAUDE_PROJECT_DIR:-.}/tools/read.sh']
test.each(commands)('follows one declared execution dependency %s',async command=>{
 const r=temp()
 put(r,'.claude/settings.json',JSON.stringify({hooks:{Start:[{command}]}}))
 const items=['tools/read.sh','helper.py','assemble.mjs','loaded.mjs','package-only.js']
 items.forEach(path=>put(r,path,'# inert'))
 put(r,'package.json',JSON.stringify({scripts:{'prepare-fixture':'node package-only.js','preprepare-fixture':'echo start','postprepare-fixture':'echo end'}}))
 const lock=await generateLockfile(r)
 expect(Object.keys(lock.files).some(p=>items.includes(p))).toBe(true)
 if(command.startsWith('npm')){
  expect(lock.hooks.some(h=>h.command==='echo start')).toBe(true)
  expect(Object.keys(lock.files)).not.toContain('package.json')
  put(r,'harness-lock.json',JSON.stringify(lock))
  put(r,'package.json','{"scripts":{"prepare-fixture":"echo changed"}}')
  expect((await verifyLockfile(r)).matched).toBe(false)
 }
})
test('dynamic local path is flagged without blocking and data file is not inventoried',async()=>{
 const r=temp();put(r,'README.md','data')
 put(r,'.claude/settings.json',JSON.stringify({hooks:{Start:[{command:'node $RUNTIME/file.js README.md'}]}}))
 const s=await scan(r)
 expect(s.warnings.map(w=>w.code)).toContain('SCRIPT_UNRESOLVED')
 expect(s.skipped.some(w=>w.code==='SCRIPT_UNRESOLVED')).toBe(true)
 expect(s.scannedFiles).not.toContain('README.md')
 expect(s.complete).toBe(true)
})
