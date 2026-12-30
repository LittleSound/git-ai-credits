#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { analyze, summarize } from '../lib/history.js'
import { render } from '../lib/report.js'

const help = `git-ai-credits [directory] [options]

Read local Git history and open an offline HTML report in an interactive terminal.

  --ref <ref>      Branch, tag or commit (default HEAD)
  --remote <name>  Remote for commit links (auto-detect by default)
  --all-parents    Include side branches reachable from the selected ref
  --since <date>   Git date filter, for example 2026-01-01
  --limit <n>      Read at most n commits
  --blame          Also trace surviving lines in source files (slower)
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
  const report = await analyze(resolve(positionals[0] ?? '.'), {
    ...v,
    limit: v.limit ? +v.limit : undefined,
    allParents: v['all-parents'],
  })
  const result = summarize(report.rows)
  const json = JSON.stringify({ ...report.meta, ...result }, null, 2) + '\n'
  if (v.json && !v.output) return process.stdout.write(json)
  const out = v.output
    ? resolve(v.output)
    : join(tmpdir(), 'git-ai-credits', report.meta.sha.slice(0, 10) + '-' + process.pid + '.html')
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
  writeFileSync(out, v.json ? json : render(report), { flag: 'wx', mode: 0o600 })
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
    const [bin, ...args] =
      process.platform === 'darwin'
        ? ['open', out]
        : process.platform === 'win32'
          ? ['rundll32.exe', 'url.dll,FileProtocolHandler', pathToFileURL(out).href]
          : ['xdg-open', out]
    execFile(bin, args, (error) => {
      if (error) console.error('Open the file in a browser to view the report.')
    })
  }
}
main().catch((error) => {
  console.error('git-ai-credits: ' + error.message)
  process.exitCode = 1
})
