/** @typedef {[harness: string, model: string, roles: string[], agent?: string]} Credit */
/** @typedef {{ target: string, credit: Credit, evidence: string }} Backfill */

const names = new Map([
  ['claude-code', 'Claude Code'],
  ['claude code', 'Claude Code'],
  ['codex', 'Codex'],
  ['openai codex', 'Codex'],
  ['codex cli', 'Codex'],
  ['chatgpt-codex-connector[bot]', 'Codex'],
  ['dot', 'ChatGPT Dot'],
  ['chatgpt-dot', 'ChatGPT Dot'],
  ['openai dot', 'ChatGPT Dot'],
  ['cursor agent', 'Cursor'],
  ['cursor', 'Cursor'],
  ['copilot', 'GitHub Copilot'],
  ['github copilot', 'GitHub Copilot'],
  ['copilot-swe-agent[bot]', 'GitHub Copilot'],
  ['gemini-code-assist[bot]', 'Gemini Code Assist'],
  ['gemini cli', 'Gemini CLI'],
  ['google-labs-jules[bot]', 'Jules'],
  ['jules', 'Jules'],
  ['opencode', 'OpenCode'],
  ['antigravity', 'Antigravity'],
  ['antigravity cli', 'Antigravity CLI'],
  ['devin', 'Devin'],
  ['sisyphus', 'Sisyphus'],
  ['chatgpt dot', 'ChatGPT Dot'],
  ['aider', 'Aider'],
  ['unknown', ''],
])
/** @param {string} h */
function harness(h) {
  const name = h.trim().replace(/\s*\(AI assistant\)$/i, '')
  return names.get(name.toLowerCase()) ?? name
}
/** @param {string} input */
function model(input) {
  const m = input
    .trim()
    .toLowerCase()
    .replace(/\s+\(\d+m context\)$/i, '')
    .replace(/ \(high\)$/, '-high')
  return /^(?:unknown|n\/a|claude)$/.test(m)
    ? ''
    : m.replace(/\s+/g, '-').replace(/^(claude-(?:opus|haiku|sonnet|fable)-\d+)\./, '$1-')
}
const jobs = {
  write: /\b(?:write|author|coding|code|implementation|implement|development)\b|实现|第一版/i,
  fix: /\bfix(?:es)?\b|修复/i,
  review: /\breview(?:er|ed)?\b|评审|审查/i,
  verify: /\b(?:validation|validate|verify|verification|test(?:ing|s)?)\b|验证|测试/i,
  design: /design|设计/i,
  edit: /revision|editing|修订/i,
  pr: /\bpr\b|pull request/i,
  plan: /orchestration|planning|编排/i,
  message: /commit[- ]message|文案/i,
  follow: /follow-up/i,
}
/** @param {string} text */
function roles(text) {
  const tags = Object.entries(jobs)
    .filter(([, pattern]) => pattern.test(text))
    .map(([key]) => key)
  return tags.length ? tags : ['unspecified']
}
/** @param {string} field */
function items(field) {
  return field.split(/,(?![^()]*\))/).map((item) => {
    const m = item.trim().match(/^(.+?)\s+\((.+)\)$/)
    return m && roles(m[2])[0] !== 'unspecified'
      ? { value: m[1], role: m[2].toLowerCase() }
      : { value: item.trim(), role: '' }
  })
}

const draftRoles = new Map([
  ['implementation', 'write'],
  ['review', 'review'],
  ['validation', 'verify'],
  ['orchestration', 'plan'],
  ['commit-message', 'message'],
  ['design', 'design'],
  ['documentation', 'documentation'],
  ['pr', 'pr'],
  ['unspecified', 'unspecified'],
])

/** Historical readers fold model names. Restore an exact spelling only when it is unique in this history.
 * @param {{ p: Credit[] }[]} rows
 */
export function alignModelNames(rows) {
  /** @type {Map<string, string | null>} */
  const spellings = new Map()
  for (const { p } of rows) {
    for (const [, id, , agent] of p) {
      if (agent === undefined || !id) continue
      const key = model(id)
      if (!key) continue
      if (!spellings.has(key)) spellings.set(key, id)
      else if (spellings.get(key) !== id) spellings.set(key, null)
    }
  }
  if (!spellings.size) return
  for (const { p } of rows) {
    for (const credit of p) {
      if (credit[3] === undefined) credit[1] = spellings.get(credit[1]) ?? credit[1]
    }
  }
}

/** Draft 1 requires exactly four unique keys. JSON.parse alone accepts repeated keys.
 * @param {string} text
 * @returns {Credit | undefined}
 */
function draftCredit(text) {
  if (text.match(/"(?:[^"\\]|\\.)*"\s*:/g)?.length !== 4) return
  let record
  try {
    record = JSON.parse(text)
  } catch {
    return
  }
  if (!record || Object.keys(record).sort().join(',') !== 'agent,harness,model,role') return
  const { role, harness: tool, model: id, agent } = record
  const tag = draftRoles.get(role)
  if (!tag) return
  for (const value of [agent, tool, id]) {
    if (value === null) continue
    if (typeof value !== 'string' || !value || value.trim() !== value || /\p{Cc}/u.test(value)) return
  }
  if (tool !== null && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tool)) return
  return [harness(tool ?? ''), id ?? '', [tag], agent ?? '']
}

/** A short summary drops agent names, roles and model IDs containing whitespace.
 * Keep unrelated historical evidence, including distinct roles on the same pair.
 * @param {Credit[]} records
 * @param {Credit[]} older
 */
export function combine(records, older) {
  if (!records.length) return older
  return records.concat(
    older.filter(
      ([h, m, tags, agent]) =>
        agent !== undefined ||
        !records.some(
          ([tool, id, jobs]) =>
            tool === h &&
            (model(id) === m || (!m && /\s/.test(id))) &&
            tags.every((tag) => tag === 'unspecified' || jobs.includes(tag)),
        ),
    ),
  )
}

/** Match known AI identities only in an author field. Never infer a model from the harness name.
 * @param {string} value
 * @returns {[string,string] | undefined}
 */
function identity(value) {
  const name = value.trim().replace(/\s*\(AI assistant\)$/i, '')
  if (/^claude (opus|sonnet|haiku|fable)\b/i.test(name)) return ['', model(name)]
  if (/^claude(?:\[bot\])?$/i.test(name)) return ['', '']
  const match = name.match(/^(.+?)\s+\(((?:gpt|claude|gemini|o\d|grok|muse)[^)]*)\)$/i)
  const key = (match?.[1] ?? name).toLowerCase()
  if (names.get(key)) return [harness(key), model(match?.[2] ?? '')]
}

/** Filenames, examples and feature discussions can mention AI tools. Read only named fields, signatures and explicit declarations.
 * @param {string} body
 * @param {string} [author]
 */
export function parseAttribution(body, author = '') {
  /** @type {Credit[]} */
  const p = []
  /** @type {Map<string, Credit>} */
  const records = new Map()
  /** @type {Backfill[]} */
  const forEarlier = []
  const evidence = new Set(),
    coauthors = new Set()
  /** @type {[string,string][]} */
  const signatures = []
  const aiAuthor = /(?:\[bot\]|^Copilot$|^Claude Code$|^Cursor Agent$)/i.test(author)
    ? identity(author)
    : undefined
  if (aiAuthor) {
    signatures.push(aiAuthor)
    evidence.add('Git author: ' + author)
  }
  /** @param {string} h @param {string} [m] @param {string} [role] */
  function add(h, m = '', role = '') {
    const credit = roles(role),
      a = harness(h),
      b = model(m)
    if (!p.some(([x, y, z]) => x === a && y === b && z.join() === credit.join())) p.push([a, b, credit])
  }
  const lines = body
    .trimEnd()
    .replaceAll('\r', '')
    .replace(/(Harness[:：]|Model[:：])\s*\n\s*/gi, '$1 ')
    .replace(/\n\s*\((implementation|code|PR preparation)\)/gi, ' ($1)')
    .replace(/(Generated by \[Claude)\nCode\]/gi, '$1 Code]')
    .replace(/independent code\nreview\./gi, 'independent code review.')
    .split('\n')
  let agent = false,
    table = false,
    fence = '',
    pending = '',
    previousHarness = '',
    lastAgent = '',
    assumed = false
  const footer = lines.lastIndexOf('')
  for (const [i, source] of lines.entries()) {
    const raw = source
      .trim()
      .replace(/\s*<[^>]*>/g, '')
      .trim()
    if (/^(?:\x60{3}|~~~)/.test(raw)) {
      if (!fence) fence = raw.slice(0, 3)
      else if (raw.startsWith(fence)) fence = ''
      continue
    }
    if (fence) continue
    const record = /^AI-Credit(?:-for:\s+([0-9a-f]{40}|[0-9a-f]{64})\s+|:\s*)(.*)$/i.exec(source)
    if (record) {
      if (i > footer && !/^[ \t]/.test(lines[i + 1] ?? '')) {
        const parsed = draftCredit(record[2])
        if (parsed && record[1]) {
          forEarlier.push({ target: record[1].toLowerCase(), credit: parsed, evidence: raw })
        } else if (parsed) {
          records.set(JSON.stringify(parsed), parsed)
          evidence.add(raw)
        }
      }
      continue
    }
    const line = raw
      .replaceAll('：', ':')
      .replaceAll('，', ',')
      .replace(/[\x60*]/g, '')
      .trim()
    if (line.startsWith('#')) {
      previousHarness = ''
      agent = /^#+\s+(?:agent|ai assistance|ai attribution)s?\s*$/i.test(line)
      table = false
      continue
    }
    if (/^\|\s*Harness\s*\|\s*Model\s*\|$/i.test(line)) {
      table = true
      continue
    }
    if (!line.startsWith('|')) table = false
    let m
    if ((m = line.match(/^AI-Assisted-by:\s*([^:]+):([^:]+):(.+)$/i))) {
      add(m[2], m[3], m[1])
    } else if ((m = line.match(/^(?:AI-)?Assisted-by:\s*([^:]+):(.+)$/i))) {
      add(m[1], m[2])
    } else if ((m = line.match(/^(?:co-)?authored-by-agent:\s*(?:co-authored-by:\s*)?(.+)$/i))) {
      const pair = identity(m[1]) ?? [harness(m[1]), '']
      lastAgent = pair[0]
      signatures.push(pair)
    } else if ((m = line.match(/^(?:co-)?authored-by-model:\s*(.+)$/i))) {
      add(lastAgent, m[1])
      lastAgent = ''
    } else if ((m = line.match(/^(?:co-)?authored-by:\s*(.+)$/i))) {
      const pair = identity(m[1])
      if (!pair) {
        coauthors.add(m[1].trim())
        continue
      }
      signatures.push(pair)
    } else if (
      (m = line.match(
        /^(AI-Reviewed-by|Reviewed-by(?:-agent)?|AI-Assisted-by|Assisted-by|AI assistance|Commit-Message-Assisted-by):\s*(.+?)(?: \(via (.+?)\))?\.?$/i,
      ))
    ) {
      const tag = m[1].toLowerCase()
      const [h, ...rest] = (m[3] || m[2]).split(':')
      const pair = identity(h)
      if (!pair && ['reviewed-by', 'assisted-by'].includes(tag)) continue
      add(pair?.[0] ?? h, rest.join(':') || pair?.[1], tag.includes('review') ? 'review' : tag)
    } else if (/^Assume-(?:co-authored|assisted)-by-agent:/i.test(line)) {
      assumed = true
    } else if (
      (m = line.match(/^(?:[- ]*)?(.+?)(?:\s+[—–-]|:)\s*Harness:\s*(.+?),\s*Model:\s*(.+)$/i))
    ) {
      add(m[2], m[3], m[1])
    } else if ((m = line.match(/^(?:- )?Harness:\s*(.+)$/i)) && (agent || line.startsWith('- '))) {
      if (pending) items(pending).forEach((entry) => add(entry.value, '', entry.role))
      pending = m[1]
    } else if ((m = line.match(/^(?:- )?Model:\s*(.+)$/i)) && (pending || agent)) {
      const hs = items(pending || previousHarness)
      previousHarness = pending || previousHarness
      const models = items(m[1].split('. The original work')[0])
      for (const entry of models) {
        const h =
          hs.find((h) => entry.role && h.role === entry.role) ?? (hs.length === 1 ? hs[0] : undefined)
        add(h?.value ?? '', entry.value, entry.role || h?.role)
      }
      for (const h of hs)
        if (hs.length > 1 && !models.some((e) => e.role && e.role === h.role)) add(h.value, '', h.role)
      pending = ''
    } else if ((m = line.match(/^(?:- )?(Follow-up )?Harness (?:and|\/) model:\s*(.+?), (.+?)\.?$/i))) {
      add(m[2], m[3], m[1])
    } else if ((m = line.match(/^- (第一版|接手修复|工具):\s*(.+?),\s*(?:模型\s*)?([^。]+)/))) {
      add(m[2], m[3], m[1])
    } else if ((m = line.match(/^- Agent: (.+?) \((?:[^:]+):([^)]+)\)/i))) {
      add(m[1], m[2])
    } else if (
      table &&
      (m = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/)) &&
      !/^:?-+/.test(m[1])
    ) {
      add(m[1], m[2])
    } else if (
      (m = line.match(
        /^(?:🤖\s*)?_?(?:Generated (?:by|with)|Made with|Ultraworked with)\s+\[?([^\]]+?)(?:\]\(.*\))?_?$/i,
      ))
    ) {
      const pair = identity(m[1])
      if (!pair) continue
      signatures.push(pair)
    } else if (
      /^AI assistance was used for implementation, tests, and independent code review\./i.test(line)
    ) {
      add('', '', 'implementation tests review')
    } else continue
    evidence.add(raw)
  }
  if (pending) items(pending).forEach((entry) => add(entry.value, '', entry.role))
  for (const [h, m] of signatures) {
    if (!h && !m) continue
    if (h && !m && p.some((row) => row[0] === h)) continue
    if (!h && m && p.some((row) => row[1] === m)) continue
    if (!h && m.startsWith('claude-') && signatures.some(([tool]) => tool === 'Claude Code')) {
      const row = p.find((row) => row[0] === 'Claude Code' && !row[1])
      if (row) row[1] = m
      else add('Claude Code', m)
    } else add(h, m)
  }
  if (signatures.length && !p.length) add('')
  return {
    p: combine([...records.values()], p),
    c: [...coauthors],
    e: [...evidence],
    x: assumed,
    forEarlier,
  }
}
