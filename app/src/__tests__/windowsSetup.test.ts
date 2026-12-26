import { windowsSetup } from '@/components/ask/windowsSetup'
import { MESSAGES } from '@/i18n/messages'

const ORIGIN = 'https://tree.example.org'

test.each(Object.entries(MESSAGES))('the setup file is plain ASCII with Windows line ends (%s)', (_, m) => {
  const file = windowsSetup(ORIGIN, 'gemma3:4b', m.ask.file)
  expect(file).toMatch(/^[\r\n\x20-\x7e]+$/)
  expect(file.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
  expect(file).toContain(`set "NEW=${ORIGIN}"`)
  // Every jump has its target
  for (const [, label] of file.matchAll(/goto (\w+)/g)) expect(file).toContain(`\r\n:${label}\r\n`)
})

test('nothing but an address and a model name gets into the commands', () => {
  const texts = MESSAGES.de.ask.file
  expect(() => windowsSetup('https://x.org" & calc', 'gemma3:4b', texts)).toThrow()
  expect(() => windowsSetup(ORIGIN, 'x & calc', texts)).toThrow()
  expect(windowsSetup(ORIGIN, 'gemma3:4b', { ...texts, done: 'a & calc %PATH% > x' })).toContain('echo a  calc PATH  x')
})
