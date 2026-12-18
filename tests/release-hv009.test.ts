import {expect,test} from 'vitest'
import {DEFAULT_CONFIG as config} from '../src/config.js'
import {runRules} from '../src/rules/index.js'
import {bundle} from './data.js'
function reports(grant:string){
 const source=JSON.stringify({permissions:{allow:[grant]}})
 return runRules({targetDir:'.',config,bundle:bundle('.claude/settings.json',source)})
}
test.each([
 'Bash(npx -p *)','Bash(npx --package=* eslint)','Bash(python3 -u *)',
 'Bash(python3 -m *)','Bash(deno run *)','Bash(node --no-warnings *)',
 'Bash(uvx --from * runit)','Bash(node -- *)','Bash(deno run --quiet *)',
])('classifies wildcard program selection: %s',grant=>{
 expect(reports(grant)).toContainEqual(expect.objectContaining({ruleId:'HV009',severity:'high'}))
})
test.each([
 'Bash(python3 -u scripts/check.py *)','Bash(python3 -m pytest *)',
 'Bash(npx --package=@scope/fixed-pkg fixed-cmd *)','Bash(node --no-warnings scripts/build.js *)',
 'Bash(deno run --config config.json scripts/build.ts *)','Bash(npx -p @scope/fixed tool *)',
])('does not interpret the trailing args to a fixed program as program selection: %s',grant=>{
 expect(reports(grant).some(f=>f.ruleId==='HV009')).toBe(false)
})

test.each([
 'Bash(python3.11 -m * trailing)', 'Bash(python3.12 -m * trailing)',
 'Bash(/usr/bin/*)', 'Bash(/bin/* *)', 'Bash(./*)', 'Bash(npx*)',
 'Bash(FLAG=1 /usr/*/git status)', 'Bash(FLAG="two words" node *)',
 'Bash(git status ; MODE=preview python3.12 -m *)',
 'Bash(python3 -c*)', 'Bash(node -e*)', 'Bash(node --eval*)',
 'Bash(node -*)', 'Bash(npx -p*)', 'Bash(deno --allow-*)', 'Bash(node --*=bar)',
 'Bash(uv run *)', 'Bash(uv tool run *)', 'Bash(bun exec *)',
 'Bash(npm exec *)', 'Bash(pnpm dlx *)', 'Bash(pnpm exec *)', 'Bash(yarn dlx *)',
 'Bash(python3.12 -W ignore -X dev --check-hash-based-pycs default *)',
 'Bash(node --input-type module *)', 'Bash(bun --cwd folder *)',
 'Bash(php -d display_errors=1 *)', 'Bash(ruby -I lib *)', 'Bash(perl -I lib *)',
 'Bash(node -p *)', 'Bash(node --print=*)', 'Bash(bun --print *)',
 'Bash(perl -E *)', 'Bash(php -r *)', 'Bash(env MODE=1 git diff *)',
])('flags expanded command selectors, options and arguments: %s',grant=>{
 expect(reports(grant)).toContainEqual(expect.objectContaining({ruleId:'HV009',severity:'high'}))
})

test.each([
 'Bash(python3.11 -m fixed_module *)', 'Bash(NOTES=* git status)',
 'Bash(FLAG="two words" /usr/bin/node "scripts/two words.mjs" *)',
 'Bash(git status && NODE_ENV=dev python3.12 -m fixed_module *)',
 'Bash(uv run fixed.py *)', 'Bash(uv tool run --from fixed fixed *)',
 'Bash(bun exec fixed *)', 'Bash(npm exec fixed *)', 'Bash(pnpm dlx fixed *)',
 'Bash(pnpm exec fixed *)', 'Bash(yarn dlx fixed *)', 'Bash(npm run *)',
 'Bash(node --input-type=module fixed.js *)',
 'Bash(node -r fixed-module fixed.js *)', 'Bash(node -p "1 + 1" *)',
 "Bash(php -r 'echo 1;' *)", 'Bash(php -d display_errors=1 fixed.php *)',
 'Bash(perl -E "say 1" *)', 'Bash(python3 -W ignore fixed.py *)',
])('keeps known command targets and data arguments narrow: %s',grant=>{
 expect(reports(grant).some(f=>f.ruleId==='HV009')).toBe(false)
})

test.each([
 'Bash(npm:*)', 'Bash(npm *)', 'Bash(pnpm *)', 'Bash(yarn *)', 'Bash(uv tool *)',
 'Bash(npm -- *)', 'Bash(pnpm -- *)', 'Bash(yarn -- *)', 'Bash(uv tool -- *)',
 'Bash(npm ex*)', 'Bash(bun x -p @scope/fixed *)', 'Bash(bun x --package=* fixed)',
])('reports wildcard manager subcommand or package-runner target: %s',grant=>{
 expect(reports(grant)).toContainEqual(expect.objectContaining({ruleId:'HV009',severity:'high'}))
})

test.each([
 'Bash(npm run *)', 'Bash(pnpm run *)', 'Bash(yarn run *)', 'Bash(npm -- run *)',
 'Bash(uv tool list *)', 'Bash(bun x -p @scope/fixed fixed *)', 'Bash(bun -p "1+1" *)',
])('keeps a fixed script, runner target or expression narrow: %s',grant=>{
 expect(reports(grant).some(f=>f.ruleId==='HV009')).toBe(false)
})
