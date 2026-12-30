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

test('keeps distinct names and jobs without counting the short pair again', () => {
  const lines = [
    'Assisted-by: editor:org/model:2',
    'AI-Credit: {"role":"implementation","agent":"One","harness":"editor","model":"org/model:2"}',
    'AI-Credit: {"role":"review","agent":"One","harness":"editor","model":"org/model:2"}',
    'ai-credit: {"agent":"Two","role":"review","model":"org/model:2","harness":"editor"}',
    'AI-Credit: {"role":"review","agent":"Two","harness":"editor","model":"org/model:2"}',
    'Assisted-by: another:m3',
  ]
  assert.deepEqual(credits(lines.join('\n')), [
    ['editor', 'org/model:2', ['write'], 'One'],
    ['editor', 'org/model:2', ['review'], 'One'],
    ['editor', 'org/model:2', ['review'], 'Two'],
    ['another', 'm3', ['unspecified']],
  ])
})

test('keeps partial records and exact model IDs with spaces or different case', () => {
  assert.deepEqual(
    credits(
      [
        'Assisted-by: unknown:unknown',
        'Assisted-by: codex:unknown',
        'AI-Credit: {"role":"unspecified","agent":null,"model":null,"harness":null}',
        'AI-Credit: {"role":"documentation","agent":"团子","model":"Alpha 2","harness":"codex"}',
        'AI-Credit: {"role":"orchestration","agent":"团子","model":"alpha 2","harness":"codex"}',
      ].join('\n'),
    ),
    [
      ['', '', ['unspecified'], ''],
      ['Codex', 'Alpha 2', ['documentation'], '团子'],
      ['Codex', 'alpha 2', ['plan'], '团子'],
    ],
  )
})

test('skips malformed, folded and quoted examples without losing older evidence', () => {
  const line = 'AI-Credit: {"agent":"One","role":"review","model":"m","harness":"editor"}'
  for (const body of [
    line + '\n\nMore prose',
    '~~~text\n' + line + '\n~~~',
    line + '\n continued',
    line.replace('"agent"', '"agent":"Other","agent"'),
    line.replace('review', '__proto__'),
    line.replace('One', ' '),
    line.slice(0, -1),
  ]) {
    assert.deepEqual(credits(body), [])
  }
  assert.deepEqual(credits('Assisted-by: editor:m\nAI-Credit: {bad'), [['editor', 'm', ['unspecified']]])
})
