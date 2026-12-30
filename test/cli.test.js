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

test('summarizes the published squash example once per agent and commit', (t) => {
  const { git, run } = fixture(t)
  git(
    'commit',
    '--allow-empty',
    '-m',
    'Example',
    '-m',
    readFileSync(new URL('../examples/squash/reviewed.txt', import.meta.url), 'utf8'),
  )
  const result = JSON.parse(run('--json'))
  assert.deepEqual(result.agents, { Mochi: 1, Orbit: 1 })
  assert.equal(result.namedAgent, 1)
  assert.equal(result.participations, 3)
  assert.deepEqual(result.roles, { write: 1, review: 1 })
  assert.equal(result.multiModel, 1)
})

test('groups historical model spelling only when one exact Draft 1 ID matches', (t) => {
  const { git, run } = fixture(t)
  git('commit', '--allow-empty', '-m', 'Older', '-m', 'Assisted-by: editor:MyModel')
  for (const model of ['MyModel', 'MYMODEL']) {
    git(
      'commit',
      '--allow-empty',
      '-m',
      'New',
      '-m',
      'AI-Credit: ' +
        JSON.stringify({ role: 'implementation', agent: 'Demo', harness: 'editor', model }),
    )
    const result = JSON.parse(run('--json'))
    if (model === 'MyModel') assert.deepEqual(result.models, { MyModel: 2 })
    else assert.deepEqual(result.models, { MyModel: 1, MYMODEL: 1, mymodel: 1 })
  }
})

test('applies backfilled work only to a selected ancestor and links to the source', (t) => {
  const { dir, git, run } = fixture(t)
  git('commit', '--allow-empty', '-m', 'Original', '-m', 'Assisted-by: editor:m1')
  const original = git('rev-parse', 'HEAD').trim()
  const detail = JSON.stringify({ role: 'implementation', agent: 'One', harness: 'editor', model: 'm1' })
  const line = 'AI-Credit-for: ' + original + ' ' + detail
  git(
    'commit',
    '--allow-empty',
    '-m',
    'Follow-up',
    '-m',
    [
      'Assisted-by: editor:m2',
      'AI-Credit: {"role":"review","agent":"Two","harness":"editor","model":"m2"}',
      line,
      line,
    ].join('\n'),
  )
  const followup = git('rev-parse', 'HEAD').trim()
  git('commit', '--allow-empty', '-m', 'Duplicate', '-m', line)
  const summary = JSON.parse(run('--json'))
  assert.deepEqual(summary.agents, { One: 1, Two: 1 })
  assert.deepEqual(summary.roles, { write: 1, review: 1 })
  assert.equal(summary.backfilled, 1)
  assert.equal(summary.disclosed, 2)
  assert.equal(summary.participations, 2)
  assert.equal(JSON.parse(run('--json', '--limit', '1')).disclosed, 0)
  assert.equal(JSON.parse(run('--json', '--ref', original)).namedAgent, 0)
  run('-o', 'result.html')
  const html = readFileSync(join(dir, 'result.html'), 'utf8')
  const { rows } = JSON.parse(html.match(/<script[^>]*id="data"[^>]*>([^<]+)<\/script>/)[1])
  const target = rows.find((r) => r.h === original)
  assert.deepEqual(target.p, [['editor', 'm1', ['write'], 'One']])
  assert.deepEqual(target.backfills, [followup])
  assert.ok(target.e.includes(line))
  assert.equal(rows[0].p.length, 0)
})

test('ignores a backfill targeting a sibling branch', (t) => {
  const { git, run } = fixture(t)
  git('commit', '--allow-empty', '-m', 'Base')
  git('switch', '-c', 'side')
  git('commit', '--allow-empty', '-m', 'Sibling')
  const target = git('rev-parse', 'HEAD').trim()
  git('switch', 'main')
  git(
    'commit',
    '--allow-empty',
    '-m',
    'Other',
    '-m',
    'AI-Credit-for: ' + target + ' {"role":"review","agent":"One","harness":"editor","model":"m"}',
  )
  git('merge', '--no-ff', '-m', 'Merge', 'side')
  assert.equal(JSON.parse(run('--json', '--all-parents')).disclosed, 0)
})

test('backfilling a second agent preserves the first agent on the same role and model', (t) => {
  const { git, run } = fixture(t)
  const first = '{"role":"review","harness":"editor","model":"m","agent":"One"}'
  git('commit', '--allow-empty', '-m', 'Example', '-m', 'AI-Credit: ' + first)
  const target = git('rev-parse', 'HEAD').trim()
  git(
    'commit',
    '--allow-empty',
    '-m',
    'Additional reviewer',
    '-m',
    'AI-Credit-for: ' + target + ' ' + first.replace('One', 'Two'),
  )
  const summary = JSON.parse(run('--json'))
  assert.deepEqual(summary.agents, { One: 1, Two: 1 })
  assert.equal(summary.participations, 2)
  assert.equal(summary.disclosed, 1)
})

test('the squash comparison detects a dropped historical credit', (t) => {
  const { dir, git } = fixture(t)
  git('commit', '--allow-empty', '-m', 'Root')
  const sha = git('rev-parse', 'HEAD').trim()
  const body = readFileSync(new URL('../examples/squash/reviewed.txt', import.meta.url), 'utf8')
  const review =
    'AI-Credit-for: ' + sha + ' {"role":"review","agent":"Three","harness":"editor","model":"m"}'
  writeFileSync(join(dir, 'before.txt'), body + review + '\n')
  writeFileSync(join(dir, 'after.txt'), body)
  const comparison = fileURLToPath(new URL('../examples/squash/compare.mjs', import.meta.url))
  const compare = (other) =>
    spawnSync(process.execPath, [comparison, 'before.txt', other], { cwd: dir, encoding: 'utf8' })
  assert.equal(compare('before.txt').status, 0)
  const dropped = compare('after.txt')
  assert.equal(dropped.status, 1)
  assert.match(dropped.stderr, /Missing/)
})

test('inspects line ranges with exact source, history, roles and dirty buffers', async (t) => {
  const { dir, git, run } = fixture(t)
  const old = 'old file.js'
  const file = '目录/a [x].js'
  writeFileSync(join(dir, old), 'const a = 1\nconst b = 2\nconst c = 3\nconst d = 4\n')
  git('add', '.')
  git('commit', '-m', 'First', '-m', 'Assisted-by: editor:m1')
  const first = git('rev-parse', 'HEAD').trim()
  mkdirSync(join(dir, '目录'))
  git('mv', old, file)
  writeFileSync(join(dir, file), 'const a = 1\nconst b = 5\nconst c = 3\nconst d = 4\n')
  git(
    'commit',
    '-am',
    'Second',
    '-m',
    'AI-Credit: {"role":"review","agent":"Orbit","model":"m2","harness":"editor"}',
  )
  const second = git('rev-parse', 'HEAD').trim()
  const result = JSON.parse(run('--file', file, '--lines', '2-3', '--json'))
  assert.deepEqual(
    result.lines.map((l) => l.text),
    ['const b = 5', 'const c = 3'],
  )
  assert.deepEqual(
    result.lines.map((l) => l.commit),
    [second, first],
  )
  assert.equal(result.commits[second].p[0][3], 'Orbit')
  assert.equal(result.commits[first].p[0][1], 'm1')
  assert.equal(
    JSON.parse(run('--file', old, '--lines', '2', '--ref', first, '--json')).lines[0].text,
    'const b = 2',
  )
  assert.throws(() => run('--file', file, '--lines', '4-8', '--json'), /range/i)
  assert.throws(() => run('--lines', '1-3', '--json'), /--file/)
  assert.throws(() => run('--file', '../outside', '--json'), /path|track/i)
  run('--file', file, '--lines', '2', '-o', 'focus.html')
  const html = readFileSync(join(dir, 'focus.html'), 'utf8')
  assert.match(html, /const b = 5/)
  assert.match(html, /const b = 2/)
  const { Inspector } = await import('../lib/inspect.js')
  const repo = await Inspector.open(dir)
  const focus = await repo.file(file, 'inserted\nconst a = 1\nconst b = 5\nconst c = 3\nconst d = 4\n')
  assert.equal(focus.spans[0].hash, '')
  assert.equal(focus.spans[1].hash, first)
  const history = await repo.history(file, 2, 2)
  assert.equal(history[0].hash, second)
  assert.equal(history[0].before, old)
  assert.equal(history[0].after, file)
  assert.match(await repo.blob(second + '^', history[0].before), /const b = 2/)
  assert.match(history[0].patch, /-const b = 2/)
  assert.ok(history.some((item) => item.hash === first))
  assert.deepEqual(await repo.changes(second), [file])
})

test('refuses binary blobs and keeps untracked files out of the explorer', async (t) => {
  const { dir, git } = fixture(t)
  writeFileSync(join(dir, 'binary'), Buffer.from([1, 0, 2]))
  git('add', '.')
  git('commit', '-m', 'Binary')
  writeFileSync(join(dir, 'untracked'), 'local only')
  const { Inspector } = await import('../lib/inspect.js')
  const repo = await Inspector.open(dir)
  assert.deepEqual(repo.files, ['binary'])
  await assert.rejects(repo.file('untracked'), /tracked/)
  await assert.rejects(repo.file('binary'), /Binary/)
})

test('serves only tracked snapshots and validates file and history requests', async (t) => {
  const { dir, git } = fixture(t)
  writeFileSync(join(dir, 'a.js'), 'hello\n')
  git('add', '.')
  git('commit', '-m', 'First')
  const { Inspector } = await import('../lib/inspect.js')
  const { serve } = await import('../lib/server.js')
  const repo = await Inspector.open(dir)
  const { server, url } = await serve(repo, '<title>Example</title>')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  writeFileSync(join(dir, 'a.js'), 'second\n')
  git('commit', '-am', 'Second')
  const get = (path, options = {}) => fetch(url + path, options)
  assert.equal((await fetch(new URL('/file?path=a.js', url))).status, 403)
  assert.equal((await get('file?path=a.js', { headers: { origin: 'https://example.com' } })).status, 403)
  assert.equal((await get('file?path=../outside')).status, 400)
  assert.equal((await get('history?path=a.js&lines=-1')).status, 400)
  assert.equal((await get('changes?hash=HEAD')).status, 400)
  assert.equal((await get('file?path=a.js', { method: 'POST' })).status, 403)
  const file = await (await get('file?path=a.js')).json()
  assert.deepEqual(file.lines, ['hello'])
  const history = await (await get('history?path=a.js&lines=1')).json()
  assert.equal(history[0].hash, repo.sha)
})
