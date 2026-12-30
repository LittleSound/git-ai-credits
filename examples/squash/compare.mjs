import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * Check physical lines before Git unfolds trailers, then compare decoded values.
 * @param {string} file
 */
function disclosures(file) {
  const input = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  const block =
    input
      .trimEnd()
      .split(/\n[ \t]*\n/)
      .at(-1) ?? ''
  if (/^(AI-Credit(?:-for)?|Assisted-by):.*\n[ \t]/im.test(block)) {
    throw new Error(`${file} contains a wrapped disclosure`)
  }
  const parsed = execFileSync('git', ['interpret-trailers', '--parse', '--no-divider'], {
    input,
    encoding: 'utf8',
  })
  const records = new Set()
  const summaries = new Set()
  const derived = new Set()
  for (const line of parsed.split('\n')) {
    const match = /^(AI-Credit(?:-for)?|Assisted-by):\s*(.*)$/i.exec(line)
    if (!match) continue
    const [, key, value] = match
    if (key.toLowerCase() === 'assisted-by') {
      summaries.add(value)
      continue
    }
    const prior = key.toLowerCase() === 'ai-credit-for'
    const target = prior ? /^([a-f0-9]{40}|[a-f0-9]{64})\s+/i.exec(value) : null
    if (prior && !target) throw new Error(`${file} has an invalid AI-Credit-for target`)
    const record = JSON.parse(target ? value.slice(target[0].length) : value)
    if (Object.keys(record).sort().join(',') !== 'agent,harness,model,role') {
      throw new Error(`${file} has invalid AI-Credit fields`)
    }
    const { role, harness, model, agent } = record
    const fields = [role, harness, model, agent]
    if (target) {
      records.add(JSON.stringify([target[1].toLowerCase(), ...fields]))
      continue
    }
    records.add(JSON.stringify(fields))
    const shortModel = model && !/\s/.test(model) ? model : 'unknown'
    derived.add(`${harness ?? 'unknown'}:${shortModel}`)
  }
  if (!records.size) throw new Error(`${file} has no AI-Credit trailers`)
  if (derived.size !== summaries.size || [...derived].some((pair) => !summaries.has(pair))) {
    throw new Error(`${file} has inconsistent Assisted-by summaries`)
  }
  return records
}

const [reviewedFile, actualFile] = process.argv.slice(2)
if (!reviewedFile || !actualFile) throw new Error('Usage: node compare.mjs reviewed.txt actual.txt')

const expected = disclosures(reviewedFile)
const actual = disclosures(actualFile)
for (const record of expected) {
  if (!actual.has(record)) {
    console.error('Missing', record)
    process.exitCode = 1
  }
}
for (const record of actual) {
  if (!expected.has(record)) {
    console.error('Unexpected', record)
    process.exitCode = 1
  }
}
if (!process.exitCode) console.log(`Matched ${actual.size} credits and their summaries.`)
