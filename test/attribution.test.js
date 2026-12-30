import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAttribution } from '../lib/attribution.js'

const credits = (text) => parseAttribution(text).p
test('collapses matching squash trailers and ignores unrelated bots', () => {
  assert.deepEqual(
    credits(
      'Co-authored-by: release-bot <bot@example.com>\nAssisted-by: Claude Code:claude-opus-5-5\nCo-authored-by-agent: Claude Code\nCo-authored-by-model: Claude Opus 5.5',
    ),
    [['Claude Code', 'claude-opus-5-5', ['unspecified']]],
  )
  assert.deepEqual(
    credits(
      'Co-authored-by: renovate[bot] <bot@example.com>\nCo-authored-by: Ada <ada@example.com>\nAssume-assisted-by-agent: Unknown',
    ),
    [],
  )
})
test('avoids keyword guesses and code block examples', () => {
  assert.deepEqual(
    credits('Add support for Claude Code\nModel: fake\n\n~~~text\nAssisted-by: codex:gpt-6\n~~~'),
    [],
  )
})
test('matches roles across lists and wraps, keeping reviewer separate', () => {
  assert.deepEqual(
    credits(
      '## Agent\n- Harness: Codex (PR preparation), dot (implementation)\n- Model: GPT-6 (PR preparation), gpt-6.3-astra\n(implementation)\n- Review — Harness: Antigravity, Model:\ngemini-4-neon',
    ),
    [
      ['Codex', 'gpt-6', ['pr']],
      ['ChatGPT Dot', 'gpt-6.3-astra', ['write']],
      ['Antigravity', 'gemini-4-neon', ['review']],
    ],
  )
})
test('resolves short signatures without guessing a missing harness', () => {
  assert.deepEqual(credits('Co-Authored-By: Claude Opus 4.6 (1M context) <agent@example.com>'), [
    ['', 'claude-opus-4-6', ['unspecified']],
  ])
  assert.deepEqual(credits('Co-authored-by: OpenCode (gpt-5.6-sol) <agent@example.com>'), [
    ['OpenCode', 'gpt-5.6-sol', ['unspecified']],
  ])
  assert.deepEqual(
    credits('🤖 Generated with [Claude Code](https://example.com)\nCo-authored-by: Claude Opus 4.8'),
    [['Claude Code', 'claude-opus-4-8', ['unspecified']]],
  )
})
test('keeps multiple models, separate jobs, Chinese punctuation and custom names', () => {
  assert.deepEqual(
    credits(
      'AI-Assisted-by: implementation:foo:bar\nAI-Assisted-by: review:foo:bar\nAssisted-by: baz:qux',
    ),
    [
      ['foo', 'bar', ['write']],
      ['foo', 'bar', ['review']],
      ['baz', 'qux', ['unspecified']],
    ],
  )
  assert.deepEqual(
    credits(
      '## Agent\n- Harness：Claude Code\n- Model：claude-opus-5-6 (code), claude-fable-5-2 (window design)',
    ).map((p) => p[2]),
    [['write'], ['design']],
  )
  assert.deepEqual(
    credits('## Agent\n| Harness | Model |\n| --- | --- |\n| Custom | M1 |\n| Codex | Unknown |'),
    [
      ['Custom', 'm1', ['unspecified']],
      ['Codex', '', ['unspecified']],
    ],
  )
})
test('does not count prose assistance as implementation or leak trailer emails', () => {
  const result = parseAttribution(
    'Commit-Message-Assisted-by: Claude (via Claude Code)\nCo-authored-by: Someone <test@example.com>',
  )
  assert.deepEqual(result.p, [['Claude Code', '', ['message']]])
  assert.deepEqual(result.c, ['Someone'])
  assert.ok(!JSON.stringify(result).includes('@'))
})

test('consecutive Model fields share the preceding Harness', () => {
  assert.deepEqual(credits('## Agent\n- Harness: Claude Code\n- Model: alpha\n- Model: beta'), [
    ['Claude Code', 'alpha', ['unspecified']],
    ['Claude Code', 'beta', ['unspecified']],
  ])
})
test('a person named Claude does not imply an AI author', () => {
  assert.deepEqual(parseAttribution('Initial commit', 'Claude').p, [])
})
test('keeps a colon inside a model name', () => {
  assert.deepEqual(credits('Assisted-by: local:some-model:latest'), [
    ['local', 'some-model:latest', ['unspecified']],
  ])
})
