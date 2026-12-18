import {test,expect} from 'vitest'
import {bundle} from './data.js'
import {runRules} from '../src/rules/index.js'
import {DEFAULT_CONFIG as config} from '../src/config.js'
test.each([['curl ... | sh','HV017'],['base64 -d | sh','HV017'],['~/.ssh curl','HV018'],
 ['rm -rf','HV019'],['/tmp/helper.sh','HV020'],['eval marker','HV017']])('inert signature %s', (command,id)=>{
  const cases=[bundle('.codex/hooks/note',command),bundle('.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{hooks:[{command}]}]}}))]
  for(const b of cases)expect(runRules({config,bundle:b,targetDir:'.'}).map(x=>x.ruleId)).toContain(id)
})
test('safe command',()=>expect(runRules({config,bundle:bundle('.claude/hooks/a','npm test'),targetDir:'.'})).toEqual([]))
