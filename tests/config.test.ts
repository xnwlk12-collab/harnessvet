import { expect, test } from 'vitest'
import { temp, put } from './helpers.js'
import { ConfigError, DEFAULT_CONFIG, loadConfig } from '../src/config.js'

test('missing config uses independent defaults', async () => {
  const root = temp()
  const config = await loadConfig(root)
  expect(config).toEqual(DEFAULT_CONFIG)
  expect(config.maxFileSizeBytes).toBe(2097152)
  expect(config.failOn).toBe('high')
  expect(config.exclude).not.toBe(DEFAULT_CONFIG.exclude)
})
test('merge explicit overrides',async()=>{
  const root=temp()
  put(root,'.harnessvet.json',JSON.stringify({failOn:'medium',ruleSeverity:{HV010:'low'},exclude:['x/**']}))
  expect(await loadConfig(root)).toEqual({...DEFAULT_CONFIG,failOn:'medium',ruleSeverity:{HV010:'low'},exclude:['x/**']})
})
test.each([{failOn:'bad'},{maxFileSizeBytes:10485761},{maxFileSizeBytes:999},{ignoreRules:['HV111']},{ruleSeverity:{HV002:'bad'}},{exclude:[1]},[]])('reject invalid settings %j',async value=>{
  const root=temp()
  put(root,'.harnessvet.json',JSON.stringify(value))
  await expect(loadConfig(root)).rejects.toThrow(ConfigError)
})
test('explicit config must exist',async()=>{
  await expect(loadConfig(temp(),'missing.json')).rejects.toThrow(ConfigError)
})
