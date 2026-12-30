'use strict'
const $ = (id) => document.getElementById(id),
  { rows, meta, explorer } = JSON.parse($('data').textContent)
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const num = (n) => n.toLocaleString('en-US'),
  percent = (n, d) => (d ? ((100 * n) / d).toFixed(1) + '%' : '—')
const unique = (xs) => new Set(xs).size
const roleNames = {
  write: '实现',
  fix: '修复',
  edit: '修订',
  review: '评审',
  plan: '编排',
  verify: '验证',
  pr: 'PR 交付',
  design: '设计',
  documentation: '文档',
  message: '提交文案',
  follow: '后续工作',
  unspecified: '分工未注明',
}
const colors = {
  'Claude Code': '#ff9979',
  Codex: '#55e5d0',
  Antigravity: '#b29aff',
  'Antigravity CLI': '#e39afb',
  'Gemini Code Assist': '#6ca9ff',
  Cursor: '#f1cd69',
  'ChatGPT Dot': '#70d6fa',
  'GitHub Copilot': '#c3ed7f',
  OpenCode: '#f196bd',
  '': '#909bb2',
}
const color = (h) => (Object.hasOwn(colors, h) ? colors[h] : '#a1d6ef')
const url = (r) =>
  !meta.base
    ? '<code>' + r.h.slice(0, 9) + '</code>'
    : '<a target="_blank" rel="noopener noreferrer" href="' +
      esc(meta.base) +
      r.h +
      '"><code>' +
      r.h.slice(0, 9) +
      ' ↗</code></a>'
const multi = (r) => unique(r.p.map((p) => p[1]).filter(Boolean)) > 1
const pretty = (m) =>
  m
    .replace(/^claude-/, '')
    .replace(/(opus|haiku|fable|sonnet)-(\d)-(\d)/, '$1 $2.$3')
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace('Gpt ', 'GPT-')
let scope = [],
  links = [],
  picked = null,
  tab = 'ai',
  current = '',
  filtered = [],
  limit = 60
const hasAgents = rows.some((r) => r.p.some((p) => p[3]))
const buckets = d3.group(rows, (r) => r.d.slice(0, 7))
const months = [...buckets.keys()].sort()
const maxMonth = d3.max(buckets.values(), (group) => group.length)
document.title = 'Git AI Credits · ' + meta.name
$('repo').textContent = meta.name
$('ref').textContent = '⑂ ' + meta.ref
$('head').innerHTML = url({ h: meta.sha })
$('scopeInfo').textContent = [
  meta.firstParent ? '第一父链' : '包含合并历史',
  meta.shallow ? '浅克隆，历史不完整' : '',
  meta.limit ? '最多 ' + num(meta.limit) + ' 条' : '',
  meta.since ? '自 ' + meta.since + ' 起' : '',
]
  .filter(Boolean)
  .join(' · ')
$('period').options[0].text = '全部时间 · ' + months[0] + ' – ' + months.at(-1)
$('lineInfo').textContent = meta.blame
  ? '对选定版本的 ' + num(meta.files) + ' 个源码文件运行 git blame -w。包含注释和空行，忽略空白差异。'
  : '使用 --blame 可额外统计留存行。'
$('lineMethod').hidden = !meta.blame
for (const ym of months) {
  const all = buckets.get(ym),
    ai = all.filter((r) => r.p.length).length,
    button = document.createElement('button')
  const label = ym + ' · ' + ai + ' / ' + all.length + ' 条有 AI 声明'
  button.title = label
  button.setAttribute('aria-label', label)
  button.dataset.month = ym
  button.style.height = (100 * all.length) / maxMonth + '%'
  button.style.background =
    'linear-gradient(0deg,#78f1d4 ' +
    percent(ai, all.length) +
    ',#414960 ' +
    percent(ai, all.length) +
    ')'
  button.onclick = () => {
    $('period').value = $('period').value === ym ? '' : ym
    reset()
  }
  if (months.length <= 100) $('trend').append(button)
  $('period').add(new Option(ym + ' · ' + num(all.length) + ' 条提交', ym), 1)
}
if (months.length < 2 || months.length > 100) $('trend').style.display = 'none'
function metrics() {
  const ai = scope.filter((r) => r.p.length),
    named = ai.filter((r) => r.p.some((p) => p[1])),
    lines = (rs) => rs.reduce((s, r) => s + r.l, 0)
  const left = implementationLines(ai)
  $('stats').innerHTML = [
    [meta.firstParent ? '主线提交' : '可达提交', scope.length, '', '#f0f4ff'],
    ['有 AI 声明', ai.length, percent(ai.length, scope.length), '#78f1d4'],
    [
      '注明模型',
      named.length,
      unique(named.flatMap((r) => r.p.map((p) => p[1]).filter(Boolean))) + ' 种',
      '#c2b1ff',
    ],
    ['涉及多个模型', ai.filter(multi).length, '', '#ffab8c'],
    meta.blame
      ? ['实现关联行', left, percent(left, lines(scope)), '#e7efff']
      : ['Git 作者', unique(scope.map((r) => r.a)), '人或账号', '#e7efff'],
  ]
    .map(
      ([label, n, extra, c]) =>
        '<div class="metric"><div>' +
        label +
        '</div><b style="color:' +
        c +
        '">' +
        num(n) +
        '<small>' +
        extra +
        '</small></b></div>',
    )
    .join('')
}
function records() {
  const selection = picked?.set ?? links
  const linked = new Set(selection.map((l) => l.r.h))
  const reviewed = roleCommits(selection, 'review')
  const messages = roleCommits(selection, 'message')
  const active = scope.filter((r) => linked.has(r.h) && r.p.length)
  const types = {
    ...(authorMode
      ? { authors: [picked?.label || '所有作者', picked ? scope.filter((r) => linked.has(r.h)) : scope] }
      : {}),
    ai: ['有 AI 声明', active],
    multi: ['多模型', active.filter(multi)],
    review: ['评审', active.filter((r) => reviewed.has(r))],
    message: ['提交文案', active.filter((r) => messages.has(r))],
    all: ['全部提交', scope],
  }
  if (authorMode) delete types.all
  if (!types[tab]) tab = authorMode ? 'authors' : 'ai'
  $('tabs').replaceChildren()
  for (const [key, [label, rs]] of Object.entries(types)) {
    const b = document.createElement('button')
    b.textContent = label + ' ' + num(rs.length)
    b.classList.toggle('on', key === tab)
    b.onclick = () => {
      tab = key
      limit = 60
      current = ''
      if (key === 'all') {
        picked = null
        $('role').value = ''
        plot()
      }
      records()
    }
    $('tabs').append(b)
  }
  const term = $('search').value.trim().toLowerCase()
  filtered = types[tab][1].filter(
    (r) =>
      !term ||
      [r.h, r.s, r.a, ...r.c, ...r.e, ...r.p.flat(2), ...r.p.map((p) => pretty(p[1]))]
        .join(' ')
        .toLowerCase()
        .includes(term),
  )
  if (!filtered.some((r) => r.h.startsWith(current)) || !current) current = filtered[0]?.h
  const list = $('items')
  list.replaceChildren()
  if (!filtered.length) {
    list.innerHTML = '<p class="empty">没有匹配记录。请调整筛选或搜索词。</p>'
    $('detail').hidden = true
    return
  }
  $('detail').hidden = false
  function append(start) {
    for (const r of filtered.slice(start, limit)) {
      const b = document.createElement('button')
      b.className = 'item'
      b.dataset.h = r.h
      b.innerHTML =
        '<div class="row"><code>' +
        r.h.slice(0, 9) +
        '</code>' +
        esc(r.a) +
        '<span class="push"></span>' +
        [...new Set(r.p.map((p) => p[0]))]
          .map((h) => '<i class="dot" style="--t:' + color(h) + '"></i>')
          .join('') +
        '<small>' +
        r.d +
        '</small></div><div class="sub">' +
        esc(r.s) +
        '</div>'
      b.onclick = () => {
        show(r)
        if (innerWidth < 970) $('detail').scrollIntoView({ block: 'nearest' })
      }
      list.append(b)
    }
    if (limit < filtered.length) {
      const b = document.createElement('button')
      b.textContent = '显示更多'
      b.onclick = () => {
        b.remove()
        limit += 60
        append(limit - 60)
      }
      list.append(b)
    }
  }
  append(0)
  show(filtered.find((r) => r.h.startsWith(current)))
  const selected = list.querySelector('.active')
  list.scrollTop = selected
    ? selected.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
    : 0
}
function show(r) {
  current = r.h
  for (const b of $('items').querySelectorAll('.item'))
    b.classList.toggle('active', b.dataset.h === current)
  const roles = r.p
    .map(
      ([h, m, tags, agent]) =>
        '<div class="role"><i class="dot" style="--t:' +
        color(h) +
        '"></i><b>' +
        (hasAgents ? '<strong>' + esc(agent || 'Agent 未注明') + '</strong> · ' : '') +
        esc(h || '工具未注明') +
        '</b><code>' +
        esc(m || '模型未注明') +
        '</code><span>' +
        tags.map((t) => roleNames[t]).join(' · ') +
        '</span></div>',
    )
    .join('')
  $('detail').innerHTML =
    '<div class="flex">' +
    url(r) +
    '<small>' +
    r.d +
    ' · ' +
    esc(r.a) +
    '</small></div><h2>' +
    esc(r.s) +
    '</h2>' +
    (r.c.length ? '<p>其他署名　' + esc(r.c.join(' · ')) + '</p>' : '') +
    (r.backfills?.length
      ? '<p>署名补录自　' + r.backfills.map((h) => url({ h })).join(' · ') + '</p>'
      : '') +
    '<div class="roles">' +
    (roles || '<p>未识别到明确的 AI 声明。</p>') +
    '</div>' +
    (r.e.length
      ? '<small>归因摘录 · 已合并换行，移除邮箱及重复项</small><pre>' + esc(r.e.join('\n')) + '</pre>'
      : '') +
    (meta.blame ? '<p>该提交在当前样本中留下 ' + num(r.l) + ' 行。</p>' : '') +
    (r.f.length
      ? '<details><summary>查看留存行最多的文件</summary><pre>' +
        r.f.map(([n, k]) => n + '　' + esc(k)).join('\n') +
        '</pre></details>'
      : '')
  if (explorer?.live) {
    const files = document.createElement('button')
    files.className = 'browse-change'
    files.textContent = '查看改动文件 →'
    files.onclick = () => browserView.changed(r.h)
    $('detail').append(files)
  }
}
function reset() {
  scope = rows.filter((r) => r.d.startsWith($('period').value))
  for (const b of $('trend').children) b.classList.toggle('on', b.dataset.month === $('period').value)
  authorMode = !scope.some((r) => r.p.length)
  tab = authorMode ? 'authors' : 'ai'
  picked = null
  expanded.clear()
  current = scope.find((r) => multi(r) && r.p.some((p) => p[2].includes('review')))?.h || ''
  limit = 60
  $('search').value = ''
  $('clear').hidden = true
  metrics()
  plot()
  records()
}
$('search').oninput = () => {
  limit = 60
  records()
}
$('period').onchange = reset
$('role').onchange = reset
$('clear').onclick = () => {
  picked = null
  tab = authorMode ? 'authors' : 'ai'
  $('search').value = ''
  plot()
  records()
}
$('about').onclick = () => $('info').showModal()
$('close').onclick = () => $('info').close()

const samples = new Map()
for (const r of rows) {
  if (!r.e.length) continue
  const key = r.e
    .map((s) => s.split(/[:：]/)[0])
    .join('|')
    .slice(0, 120)
  if (!samples.has(key)) samples.set(key, r)
  if (samples.size >= 60) break
}
$('samples').innerHTML =
  '<h2>' +
  samples.size +
  ' 条署名样本</h2><p class="intro">从选定历史中按字段组合抽样，最多展示 60 条。' +
  (samples.size ? '' : '未找到明确署名。') +
  '</p><div class="samples">' +
  [...samples.values()]
    .map(
      (r) =>
        '<article class="sample"><div class="flex"><strong>' +
        esc(r.a) +
        '</strong>' +
        url(r) +
        '</div><pre>' +
        esc(r.e.join('\n')) +
        '</pre></article>',
    )
    .join('') +
  '</div>'
const browserView = setupExplorer(explorer)
function view() {
  const samples = location.hash === '#samples'
  const code = location.hash.startsWith('#code')
  $('workspace').hidden = !code
  $('browse').classList.toggle('on', code)
  $('samples').hidden = !samples
  $('atlas').hidden = samples || code
  $('time').style.display = samples || code ? 'none' : 'flex'
  $('examples').classList.toggle('on', samples)
  $('viz').classList.toggle('on', !samples && !code)
  if (code) browserView.open()
  if (!samples && !code) {
    plot()
    records()
  }
}
$('examples').onclick = () => (location.hash = 'samples')
$('browse').onclick = () => browserView.resume()
$('viz').onclick = () => (location.hash = 'atlas')
window.onhashchange = view
window.onresize = () => {
  if (!$('workspace').hidden) browserView.resize()
  if (!$('atlas').hidden) {
    plot()
    records()
  }
}
reset()
view()
