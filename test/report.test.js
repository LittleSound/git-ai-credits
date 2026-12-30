import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { roleCommits } from '../web/selection.js'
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
