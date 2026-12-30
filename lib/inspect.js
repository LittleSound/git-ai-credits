import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { analyze } from './history.js'

/** @typedef {Awaited<ReturnType<typeof analyze>>} Report */
/** @typedef {{hash:string,start:number,end:number,original:number,path:string}} Span */
/** @typedef {{path:string,lines:string[],spans:Span[],dirty:boolean}} FileView */

/** Keep paths literal and read blobs from Git, including when the worktree contains symlinks.
 * @param {string} cwd @param {string[]} args @param {string} [input]
 */
function git(cwd, args, input) {
  return new Promise(
    /** @param {(text:string)=>void} done */ (done, fail) => {
      const child = execFile(
        'git',
        ['--literal-pathspecs', '-c', 'core.quotePath=false', ...args],
        {
          cwd,
          encoding: 'utf8',
          timeout: 30000,
          maxBuffer: 32 * 1024 * 1024,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            GIT_NO_LAZY_FETCH: '1',
            GIT_OPTIONAL_LOCKS: '0',
          },
        },
        (error, stdout, stderr) =>
          error ? fail(new Error(stderr.trim() || error.message)) : done(stdout),
      )
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    },
  )
}

/** @param {string} cwd */
export async function repositoryHead(cwd) {
  const [root, prefix, sha] = await Promise.all([
    git(cwd, ['rev-parse', '--show-toplevel']),
    git(cwd, ['rev-parse', '--show-prefix']),
    git(cwd, ['rev-parse', 'HEAD']),
  ])
  return { root: root.trimEnd(), prefix: prefix.trimEnd(), sha: sha.trim() }
}

/** @param {string} raw */
function gitPath(raw) {
  if (!raw.startsWith('"')) return raw
  return String(JSON.parse(raw.replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)))))
}

/** @param {string} raw @param {number} length */
export function lineRange(raw, length) {
  const parsed = /^([1-9]\d*)(?:[-:]([1-9]\d*))?$/.exec(raw)
  const start = Number(parsed?.[1]),
    end = Number(parsed?.[2] ?? start)
  if (!parsed || end < start || end > length)
    throw new Error('Invalid line range. Use a line or start-end within 1–' + length + '.')
  return { start, end }
}

/** @param {FileView} file @param {number} start @param {number} end */
export function selectedSpans(file, start, end) {
  return file.spans
    .filter((s) => s.end >= start && s.start <= end)
    .map((s) => ({
      ...s,
      original: s.original + Math.max(0, start - s.start),
      start: Math.max(start, s.start),
      end: Math.min(end, s.end),
    }))
}

/** Read one immutable revision with the same attribution and parent policy as the overview. */
export class Inspector {
  /** @param {string} cwd @param {Report} [report] */
  static async open(cwd, report) {
    const data = report ?? (await analyze(cwd))
    const bare = (await git(cwd, ['rev-parse', '--is-bare-repository'])).trim() === 'true'
    const root = bare ? resolve(cwd) : (await git(cwd, ['rev-parse', '--show-toplevel'])).trimEnd()
    const files = (await git(root, ['ls-tree', '-r', '--name-only', '-z', data.meta.sha]))
      .split('\0')
      .filter(Boolean)
    return new Inspector(root, data, files)
  }

  /** @param {string} root @param {Report} data @param {string[]} files */
  constructor(root, data, files) {
    this.root = root
    this.data = data
    this.files = files
    this.paths = new Set(files)
    this.rows = new Map(data.rows.map((r) => [r.h, r]))
    this.first = data.meta.firstParent ? ['--first-parent'] : []
    this.sha = data.meta.sha
  }

  /** @param {string} path */
  check(path) {
    if (!this.paths.has(path)) throw new Error('Choose a tracked path at the selected revision.')
  }

  /** @param {string} hash @param {string} path */
  async blob(hash, path) {
    if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?(?:\^)?$/.test(hash)) throw new Error('Invalid revision.')
    const spec = hash + ':' + path
    if (Number(await git(this.root, ['cat-file', '-s', spec])) > 2 * 1024 * 1024)
      throw new Error('This file exceeds the 2 MiB preview limit.')
    const text = await git(this.root, ['cat-file', 'blob', spec])
    if (text.includes('\0')) throw new Error('Binary file. Choose a text file.')
    return text
  }

  /** Pass unsaved editor text through stdin so new lines never inherit a previous author's credits.
   * @param {string} path @param {string} [buffer] @returns {Promise<FileView>}
   */
  async file(path, buffer) {
    this.check(path)
    const saved = await this.blob(this.sha, path)
    const text = (buffer ?? saved).replaceAll('\r\n', '\n')
    if (text.length > 2 * 1024 * 1024 || text.includes('\0'))
      throw new Error('Choose a text file up to 2 MiB.')
    const dirty = text !== saved.replaceAll('\r\n', '\n')
    const lines = text.split('\n')
    if (lines.at(-1) === '') lines.pop()
    if (lines.length > 50000) throw new Error('This file exceeds the 50,000 line preview limit.')
    /** @type {Span[]} */
    const spans = []
    if (lines.length) {
      const result = await git(
        this.root,
        [
          'blame',
          '--incremental',
          ...this.first,
          ...(dirty ? ['--contents', '-'] : ['-w', this.sha]),
          '--',
          path,
        ],
        dirty ? text : undefined,
      )
      for (const match of result.matchAll(
        /^([0-9a-f]{40,64}) (\d+) (\d+) (\d+)\n(?:[^\n]*\n)*?filename (.*)$/gm,
      )) {
        const [, hash, original, start, count, source] = match
        spans.push({
          hash: /^0+$/.test(hash) ? '' : hash,
          start: +start,
          end: +start + +count - 1,
          original: +original,
          path: gitPath(source),
        })
      }
      spans.sort((a, b) => a.start - b.start)
      if (spans.reduce((n, s) => n + s.end - s.start + 1, 0) !== lines.length)
        throw new Error('Git could not map this file to its source lines.')
    }
    return { path, lines, spans, dirty }
  }

  /** Follow the selected lines across renames. The patch keeps the exact hunk that changed the range.
   * @param {string} path @param {number} start @param {number} end @param {string} [revision]
   */
  async history(path, start, end, revision = this.sha) {
    if (revision === this.sha) this.check(path)
    if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(revision)) throw new Error('Invalid revision.')
    lineRange(start + '-' + end, Number.MAX_SAFE_INTEGER)
    const result = await git(this.root, [
      'log',
      '--no-color',
      '--no-notes',
      '--no-show-signature',
      '--no-textconv',
      '--no-ext-diff',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      ...this.first,
      '-n',
      '40',
      '--format=%x00%H',
      '-L',
      start + ',' + end + ':' + path,
      revision,
    ])
    return result
      .split('\0')
      .filter(Boolean)
      .map((section) => {
        const [hash, ...body] = section.split('\n')
        const patch = body.join('\n').trimEnd()
        const before = /^--- (.+)$/m.exec(patch)?.[1].replace(/\t$/, '')
        const after = /^\+\+\+ (.+)$/m.exec(patch)?.[1].replace(/\t$/, '')
        return {
          hash,
          patch: patch.slice(Math.max(0, patch.indexOf('@@ '))),
          before: before && before !== '/dev/null' ? gitPath(before).slice(2) : '',
          after: after ? gitPath(after).slice(2) : path,
        }
      })
  }

  /** @param {string} hash */
  async changes(hash) {
    if (!this.rows.has(hash)) throw new Error('Unknown commit.')
    const result = await git(this.root, [
      'diff-tree',
      '--first-parent',
      '--diff-merges=first-parent',
      '--root',
      '--no-commit-id',
      '-r',
      '--name-only',
      '-z',
      hash,
    ])
    return result.split('\0').filter((path) => this.paths.has(path))
  }

  /** @param {FileView} file @param {number} start @param {number} end */
  summary(file, start, end) {
    const spans = selectedSpans(file, start, end)
    const commits = Object.fromEntries(spans.map(({ hash }) => [hash, this.rows.get(hash) ?? null]))
    const lines = spans.flatMap((s) =>
      file.lines.slice(s.start - 1, s.end).map((text, i) => ({
        number: s.start + i,
        text,
        commit: s.hash,
        original: s.original + i,
        path: s.path,
      })),
    )
    return { sha: this.sha, path: file.path, start, end, lines, commits }
  }
}
