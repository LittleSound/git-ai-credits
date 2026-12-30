import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const cli = fileURLToPath(new URL('../bin/git-ai-credits.js', import.meta.url))
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'credits-test-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: join(dir, 'unused'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Example Author',
    GIT_COMMITTER_NAME: 'Example Committer',
    GIT_AUTHOR_EMAIL: 'author@example.com',
    GIT_COMMITTER_EMAIL: 'example@example.com',
  }
  const run = (...args) =>
    execFileSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env, stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  return { dir, git, run }
}

test('honors first-parent history, refs and limits without touching the checkout', (t) => {
  const { dir, git, run } = fixture(t)
  git('commit', '--allow-empty', '-m', 'Root')
  git('switch', '-c', 'topic')
  git('commit', '--allow-empty', '-m', 'Work', '-m', 'Assisted-by: demo:m1\nAssisted-by: demo:m2')
  git('switch', 'main')
  git('merge', '--no-ff', '-m', 'Merge', 'topic')
  assert.equal(JSON.parse(run('--json')).commits, 2)
  const json = JSON.parse(run('--json', '--all-parents'))
  assert.equal(json.commits, 3)
  assert.equal(json.participations, 2)
  assert.equal(json.harnesses.demo, 1)
  assert.equal(json.multiModel, 1)
  assert.equal(JSON.parse(run('--json', '--limit', '1', '--ref', 'topic')).disclosed, 1)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(git('branch', '--show-current').trim(), 'main')
  assert.ok(dir)
})
test('builds an offline report from a subdirectory, preserving hostile text as data', (t) => {
  const { dir, git, run } = fixture(t)
  mkdirSync(join(dir, 'nested'))
  writeFileSync(join(dir, 'nested', 'a b.ts'), 'let x = 1\nlet y = 2\n')
  git('add', '.')
  git(
    'commit',
    '-m',
    '</script><script>unexpected()</script> $& @@style@@',
    '-m',
    'Co-authored-by: Codex <bot@example.com>',
  )
  git('remote', 'add', 'origin', 'https://user:credential@github.com/example/repo.git')
  run('nested', '--blame', '-o', 'out.html')
  const html = readFileSync(join(dir, 'out.html'), 'utf8')
  assert.ok(!html.includes('credential'))
  assert.ok(!html.includes('bot@example.com'))
  assert.ok(!html.includes('<script>unexpected()'))
  assert.ok(!html.includes('<script src='))
  const data = JSON.parse(html.match(/<script[^>]*id="data"[^>]*>([^<]+)<\/script>/)[1])
  assert.equal(data.meta.name, 'example/repo')
  assert.equal(data.rows[0].l, 2)
  assert.equal(data.rows[0].f[0][1], 'nested/a b.ts')
  assert.ok(data.rows[0].s.includes('$& @@style@@'))
  assert.throws(() => run('-o', 'out.html'), /EEXIST/)
})
test('explains an empty repo and rejects invalid input', (t) => {
  const { dir } = fixture(t)
  for (const args of [[], ['--limit', '0'], ['--ref', '--help'], ['--unknown']]) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /git-ai-credits:/)
  }
})
