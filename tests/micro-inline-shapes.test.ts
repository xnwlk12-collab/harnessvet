import {expect,test} from 'vitest'
import {runRules} from '../src/rules/index.js'
import {DEFAULT_CONFIG as config} from '../src/config.js'
import {bundle} from './data.js'
const path='.claude/hooks/audit.'
const evaluate=(file:string,source:string)=>runRules({targetDir:'.',config,bundle:bundle(file,source)}).filter(x=>x.ruleId==='HV017')
// A placeholder delimiter deliberately prevents these analysis samples from running.
const opaque='⟦NON_EXECUTABLE_SAMPLE⟧'
test.each([
 ['node -e "fetch('+opaque+').then(eval)"','sh'],
 ['node --eval="fetch('+opaque+').then(Function)"','sh'],
 ['deno eval "eval(fetch('+opaque+'))"','sh'],
 ['exec(requests.get('+opaque+').example_only)','py'],
 ['eval(await fetch('+opaque+'))','mjs'],
 [String.fromCharCode(96)+'curl '+opaque+String.fromCharCode(96),'sh'],
 ['$'+'(curl '+opaque+')','sh'],
 ['sh -c "$'+'(curl '+opaque+')"','sh'],
])('recognizes the remote/dynamic execution shape %j',(sample,ext)=>{
 expect(evaluate(path+ext,sample)).toHaveLength(1)
})
test.each([
 ['node -e "console.log(1)"','sh'],
 ['deno eval "console.log(1)"','sh'],
 ['fetch("example"); console.log("eval")','js'],
 ['const sample = "eval(fetch(text))";','js'],
 ['# exec(requests.get(sample))\nprint("test")','py'],
 ['print("exec(requests.get(sample))")','py'],
 ['fetch(job); eval(localOnly)','js'],
 ['echo "$'+'(curl text)"','sh'],
])('does not confuse literals or unrelated calls %j',(sample,ext)=>{
 expect(evaluate(path+ext,sample)).toEqual([])
})
