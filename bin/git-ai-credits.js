#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve, dirname, join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { analyze, summarize } from '../lib/history.js'
import { render } from '../lib/report.js'
import { Inspector, lineRange } from '../lib/inspect.js'
import { serve } from '../lib/server.js'

const help = `git-ai-credits [directory] [options]

Inspect local Git history in a browser or export an offline report.

  --ref <ref>      Branch, tag or commit (default HEAD)
  --remote <name>  Remote for commit links (auto-detect by default)
  --all-parents    Include side branches reachable from the selected ref
  --since <date>   Git date filter, for example 2026-01-01
  --limit <n>      Read at most n commits
  --blame          Also trace surviving lines in source files (slower)
  --file <path>    Inspect a tracked file at the selected revision
  --lines <range>  Focus one line or a range, for example 12 or 12-35
  --serve          Browse files on localhost until Ctrl+C (interactive default)
  --json           Print a JSON summary instead of HTML
  -o, --output <file>  Write a new report at this path
  --open           Open the HTML even with redirected output
  --no-open        Only print the HTML file path
  -v, --version    Print version
  -h, --help       Show help`

async function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      ref: { type: 'string' },
      remote: { type: 'string' },
      limit: { type: 'string' },
      since: { type: 'string' },
      'all-parents': { type: 'boolean' },
      blame: { type: 'boolean' },
      file: { type: 'string' },
      lines: { type: 'string' },
      serve: { type: 'boolean' },
      json: { type: 'boolean' },
      output: { type: 'string', short: 'o' },
      open: { type: 'boolean' },
      'no-open': { type: 'boolean' },
    },
  })
  if (v.help) return console.log(help)
  if (v.version)
    return console.log(
      JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version,
    )
  if (positionals.length > 1) throw new Error('Expected one repository directory.')
  if (v.limit !== undefined && (!/^[1-9]\d*$/.test(v.limit) || !Number.isSafeInteger(+v.limit)))
    throw new Error('--limit requires a positive integer.')
  if (v.open && (v.json || v['no-open'])) throw new Error('--open conflicts with --json and --no-open.')
  if (v.json && v.blame) throw new Error('--blame applies to HTML reports only.')
  if (v.lines !== undefined && !v.file) throw new Error('--lines requires --file.')
  if (v.serve && (v.json || v.output)) throw new Error('--serve cannot write an output file or JSON.')
  const cwd = realpathSync(resolve(positionals[0] ?? '.'))
  const live = v.serve || (!v.json && !v.output && !v['no-open'] && (v.open || process.stdout.isTTY))
  const report = await analyze(cwd, {
    ...v,
    limit: v.limit ? +v.limit : undefined,
    allParents: v['all-parents'],
  })
  const result = summarize(report.rows)
  const repo = live || v.file ? await Inspector.open(cwd, report) : undefined
  const path =
    repo && v.file
      ? repo.paths.has(v.file)
        ? v.file
        : relative(repo.root, resolve(cwd, v.file)).split(sep).join('/')
      : ''
  const file = repo && v.file ? await repo.file(path) : undefined
  const range =
    file && v.lines !== undefined ? lineRange(v.lines, file.lines.length) : { start: 1, end: 1 }
  const focus = file && file.lines.length ? range : null
  const history =
    repo && file && focus && !v.json && !live ? await repo.history(path, range.start, range.end) : []
  const explorer = repo
    ? { live: !!live, files: live ? repo.files : [path], file, focus, history }
    : undefined
  const json = v.json
    ? JSON.stringify(
        repo && file
          ? repo.summary(file, v.lines ? range.start : 1, v.lines ? range.end : file.lines.length)
          : { ...report.meta, ...result },
        null,
        2,
      ) + '\n'
    : ''
  if (v.json && !v.output) return process.stdout.write(json)
  if (live && repo) {
    const { url, server } = await serve(repo, render({ ...report, explorer }))
    console.log(url)
    console.error('Browsing ' + report.meta.name + ' locally. Press Ctrl+C to stop.')
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
    if (!v['no-open'] && (v.open || process.stdout.isTTY)) launch(url)
    return
  }
  const out = v.output
    ? resolve(v.output)
    : join(tmpdir(), 'git-ai-credits', report.meta.sha.slice(0, 10) + '-' + process.pid + '.html')
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
  writeFileSync(out, v.json ? json : render({ ...report, explorer }), { flag: 'wx', mode: 0o600 })
  console.error(
    report.meta.name +
      ' · ' +
      report.meta.ref +
      ' · ' +
      result.disclosed +
      ' / ' +
      result.commits +
      ' commits with AI disclosures',
  )
  console.log(out)
  if (!v.json && !v['no-open'] && (v.open || (!v.output && process.stdout.isTTY))) {
    launch(out)
  }
}
/** @param {string} out */
function launch(out) {
  const [bin, ...args] =
    process.platform === 'darwin'
      ? ['open', out]
      : process.platform === 'win32'
        ? [
            'rundll32.exe',
            'url.dll,FileProtocolHandler',
            out.startsWith('http://') ? out : pathToFileURL(out).href,
          ]
        : ['xdg-open', out]
  execFile(bin, args, (error) => {
    if (error) console.error('Open the file in a browser to view the report.')
  })
}
main().catch((error) => {
  console.error('git-ai-credits: ' + error.message)
  process.exitCode = 1
})
