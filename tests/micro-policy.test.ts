import {expect,test} from 'vitest'
import {DEFAULT_CONFIG} from '../src/config.js'
import {SANDBOX_POLICY_RULES} from '../src/rules/sandbox-policy.js'
import {bundle} from './data.js'

const broad = SANDBOX_POLICY_RULES.find(rule => rule.meta.id === 'HV009')!
function severities(grant: string) {
  const settings = JSON.stringify({permissions: {allow: [grant]}})
  return broad.evaluate({targetDir: '.', config: DEFAULT_CONFIG, bundle: bundle('.claude/settings.json', settings)}).map(f => f.severity)
}

test.each([
  'Bash(npx vitest *)', 'Bash(npx eslint *)', 'Bash(npx tsc *)',
  'Bash(node scripts/build.js *)', 'Bash(python3 scripts/check.py *)',
  'Bash(npm run *)', 'Bash(git diff *)',
  'Bash(bunx -y @scope/fixed *)', 'Bash(pnpx fixed-tool:*)', 'Bash(uvx fixed-tool *)',
  'PowerShell(ruby ./tests/report.rb *)', 'Bash(node --eval fixed *)',
])('keeps a fixed target narrow: %s', grant => expect(severities(grant)).toEqual([]))

test.each([
  'Bash(npx *)', 'Bash(npx -y *)', 'Bash(npx:*)',
  'Bash(node *)', 'Bash(node -e *)', 'Bash(bun *)', 'Bash(deno *)', 'Bash(perl *)',
  'Bash(/bin/bash *)', 'Bash(/usr/bin/python3 *)',
  'PowerShell(/usr/bin/env anything *)', 'Bash(bunx --silent *)',
  'Bash(pnpx:*)', 'Bash(uvx *)', 'Bash(ruby -e *)', 'Bash(python3 -c *)',
  'Bash(npx --package fixed-tool *)', 'Bash(npx --yes *tool)',
  'PowerShell(node.exe --eval *)', 'Bash(/usr/bin/curl --silent *)',
])('flags a wildcard executable choice: %s', grant => expect(severities(grant)).toEqual(['high']))
