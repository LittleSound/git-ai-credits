import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { basename, resolve } from 'node:path'
import { alignModelNames, combine, parseAttribution } from './attribution.js'

/** @typedef {{h:string, d:string, a:string, s:string, l:number, f:[number,string][], backfills?:string[]} & Omit<ReturnType<typeof parseAttribution>, 'forEarlier'>} Row */
/** @typedef {{ref?:string,remote?:string,limit?:number,since?:string,allParents?:boolean,blame?:boolean}} Options */

const env = {
  ...process.env,
  GIT_NO_LAZY_FETCH: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
}

/** Read exactly one NUL-delimited field at a time. Commit bodies can contain newlines and other separator characters.
 * @param {string} cwd @param {string[]} args
 */
async function* fields(cwd, args) {
  const proc = spawn('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
  const exit = new Promise((resolve, reject) => {
    proc.once('error', reject)
    proc.once('close', resolve)
  })
  let pending = '',
    error = ''
  proc.stderr.setEncoding('utf8').on('data', (s) => {
    error += s
  })
  for await (const chunk of proc.stdout.setEncoding('utf8')) {
    const parts = (pending + chunk).split('\0')
    pending = parts.pop() ?? ''
    yield* parts
  }
  if (await exit) throw new Error(error.trim() || 'Git could not read history.')
  if (pending) yield pending
}

/** Only build outbound links for known forges. Never embed the raw remote URL or its credentials.
 * @param {string} url @param {string} fallback
 */
function repository(url, fallback) {
  const match = url
    .replace(/\.git\/?$/, '')
    .match(
      /^(?:(?:https?|ssh|git):\/\/)?(?:[^/]*@)?(github\.com|gitlab\.com|bitbucket\.org)[:/]([\w.-]+(?:\/[\w.-]+)+)\/?$/i,
    )
  if (!match) return { name: fallback.replace(/\.git$/, ''), base: '' }
  const [, host, name] = match
  const suffix =
    host === 'gitlab.com' ? '/-/commit/' : host === 'bitbucket.org' ? '/commits/' : '/commit/'
  return { name, base: 'https://' + host + '/' + name + suffix }
}

/** Resolve only selected ancestors. A merge can make two unrelated branches visible in one report.
 * @param {string} cwd
 * @param {Row[]} rows
 * @param {{source:string, entries:import('./attribution.js').Backfill[]}[]} pending
 */
function applyBackfills(cwd, rows, pending) {
  if (!pending.length) return
  const index = new Map(rows.map((row) => [row.h, row]))
  for (const { source, entries } of pending.reverse()) {
    const checked = new Map()
    for (const { target, credit, evidence } of entries) {
      const row = index.get(target)
      if (!row || source === target) continue
      if (!checked.has(target)) {
        const result = spawnSync('git', ['merge-base', '--is-ancestor', target, source], {
          cwd,
          env,
          stdio: 'ignore',
        })
        checked.set(target, result.status === 0)
      }
      if (!checked.get(target) || row.p.some((p) => JSON.stringify(p) === JSON.stringify(credit)))
        continue
      row.p = combine([credit], row.p)
      row.e.push(evidence)
      row.backfills ??= []
      if (!row.backfills.includes(source)) row.backfills.push(source)
    }
  }
}

/** @param {string} cwd @param {Options} [options] */
export async function analyze(cwd, options = {}) {
  /** @param {string[]} args @param {boolean} [optional] */
  function git(args, optional = false) {
    try {
      return execFileSync('git', args, {
        cwd,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      }).trimEnd()
    } catch (error) {
      if (optional) return ''
      if (error instanceof Error && 'stderr' in error && error.stderr)
        throw new Error(String(error.stderr).trim())
      throw error
    }
  }
  const bare = git(['rev-parse', '--is-bare-repository']) === 'true'
  const root = bare ? git(['rev-parse', '--absolute-git-dir']) : git(['rev-parse', '--show-toplevel'])
  const ref = options.ref || 'HEAD'
  const sha = git(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], true)
  if (!sha)
    throw new Error(
      'Cannot resolve ' + ref + '. Check the ref and make sure the repository has a commit.',
    )
  const label = ref === 'HEAD' ? git(['symbolic-ref', '-q', '--short', 'HEAD'], true) || 'HEAD' : ref
  const remotes = git(['remote']).split('\n').filter(Boolean)
  const tracked = git(
    ['for-each-ref', '--format=%(upstream:remotename)', 'refs/heads/' + label],
    true,
  ).split('\n')[0]
  const remote =
    options.remote ||
    remotes.find((r) => label.startsWith(r + '/') || label.startsWith('refs/remotes/' + r + '/')) ||
    tracked ||
    (remotes.includes('origin') ? 'origin' : remotes[0])
  if (options.remote && !remotes.includes(options.remote))
    throw new Error('Unknown Git remote: ' + options.remote)
  const info = repository(
    remote ? git(['remote', 'get-url', '--', remote], true) : '',
    basename(resolve(root)),
  )
  const first = options.allParents ? [] : ['--first-parent']
  const args = [
    'log',
    '--no-notes',
    '--no-show-signature',
    '--no-decorate',
    '--no-use-mailmap',
    '--no-color',
    '--format=%H%x00%cs%x00%an%x00%s%x00%b',
    '-z',
    ...first,
  ]
  if (options.limit) args.push('--max-count=' + options.limit)
  if (options.since) args.push('--since=' + options.since)
  /** @type {Row[]} */
  const rows = []
  const pending = []
  const part = []
  for await (const field of fields(cwd, [...args, sha, '--'])) {
    part.push(field)
    if (part.length === 5) {
      const [h, d, a, s, body] = part
      const { forEarlier, ...attribution } = parseAttribution(body, a)
      if (forEarlier.length) pending.push({ source: h, entries: forEarlier })
      rows.push({ h, d, a, s, ...attribution, l: 0, f: [] })
      part.length = 0
    }
  }
  if (!rows.length) throw new Error('No commits in this range. Try an earlier --since date.')
  applyBackfills(cwd, rows, pending)
  alignModelNames(rows)
  const shallow = git(['rev-parse', '--is-shallow-repository']) === 'true'
  let files = 0
  if (options.blame) {
    const index = new Map(rows.map((r) => [r.h, r]))
    for await (const file of fields(root, ['ls-tree', '-r', '--name-only', '-z', sha])) {
      if (
        !/\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|swift|java|kt|rs|go|cpp|cc|h|c|cs|php|scala|lua|sh|sql|css|scss|html|dart|zig|exs?|hs|clj|r|pl|toml|yaml|yml)$/i.test(
          file,
        ) ||
        /(?:^|\/)(?:vendor|generated|node_modules|dist|build|target|coverage)\/|(?:\.min|\.generated|\.gen|\.lock|\.d)\.[^.]+$|(?:^|\/)pnpm-lock\.yaml$/i.test(
          file,
        )
      )
        continue
      const output = git(['-C', root, 'blame', ...first, '-w', '--incremental', sha, '--', file])
      /** @type {Map<Row,number>} */
      const hits = new Map()
      for (const match of output.matchAll(/^([a-f0-9]{40,64}) \d+ \d+ (\d+)$/gm)) {
        const row = index.get(match[1])
        if (row) hits.set(row, (hits.get(row) || 0) + Number(match[2]))
      }
      for (const [row, count] of hits) {
        row.l += count
        row.f.push([count, file])
        row.f.sort((a, b) => b[0] - a[0]).splice(3)
      }
      files++
    }
  }
  return {
    meta: {
      ...info,
      ref: label,
      sha,
      firstParent: !options.allParents,
      shallow,
      blame: !!options.blame,
      files,
      limit: options.limit,
      since: options.since,
    },
    rows,
  }
}

/** Each group counts a given commit once, even if two signatures name the same tool.
 * @param {Row[]} rows
 */
export function summarize(rows) {
  const ai = rows.filter((r) => r.p.length)
  /** @param {(r: Row)=>string[]} keys */
  function counts(keys) {
    /** @type {Map<string,number>} */
    const freq = new Map()
    for (const row of ai)
      for (const key of new Set(keys(row))) if (key) freq.set(key, (freq.get(key) || 0) + 1)
    return Object.fromEntries([...freq].sort((a, b) => b[1] - a[1]))
  }
  return {
    commits: rows.length,
    disclosed: ai.length,
    backfilled: ai.filter((r) => r.backfills?.length).length,
    participations: ai.reduce((sum, r) => sum + r.p.length, 0),
    namedAgent: ai.filter((r) => r.p.some((p) => p[3])).length,
    agents: counts((r) => r.p.map((p) => p[3] ?? '')),
    namedModel: ai.filter((r) => r.p.some((p) => p[1])).length,
    multiModel: ai.filter((r) => new Set(r.p.map((p) => p[1]).filter(Boolean)).size > 1).length,
    harnesses: counts((r) => r.p.map((p) => p[0])),
    models: counts((r) => r.p.map((p) => p[1])),
    roles: counts((r) => r.p.flatMap((p) => p[2])),
  }
}
