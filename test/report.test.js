import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { implementationLines, roleCommits } from '../web/selection.js'
test('review and message filters respect the selected path', () => {
  const r = {
    h: 'example',
    p: [
      ['Editor', 'one', ['write']],
      ['Checker', 'two', ['review']],
      ['Writer', 'three', ['message']],
    ],
  }
  const paths = r.p.map((p) => ({ r, p }))
  assert.equal(roleCommits(paths.slice(0, 1), 'review').size, 0)
  assert.equal(roleCommits(paths.slice(1), 'review').size, 1)
  assert.equal(roleCommits(paths.slice(0, 2), 'message').size, 0)
  assert.equal(roleCommits([{ r }], 'message').size, 1)
  assert.equal(roleCommits([...paths, ...paths], 'review').size, 1)
})

test('counts surviving lines only once on commits with an explicit implementation or fix', () => {
  const row = (...tags) => ({ l: 4, p: tags.map((role) => ['editor', 'm', [role]]) })
  assert.equal(
    implementationLines([
      row('review'),
      row('message'),
      row('verify'),
      row('unspecified'),
      row('documentation'),
    ]),
    0,
  )
  assert.equal(implementationLines([row('write', 'review', 'write'), row('fix')]), 8)
})
