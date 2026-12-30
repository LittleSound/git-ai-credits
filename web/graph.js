const matches = (p) =>
  !$('role').value ||
  p[2].includes($('role').value) ||
  ($('role').value === 'write' && p[2].includes('fix'))
const axisNames = ['Git 作者', 'Harness', '模型']
const expanded = new Set()
let rankMode = innerWidth < 700,
  authorMode = false
const distinct = (set) => unique(set.map((l) => l.r.h))
const category = (key, axis) => (key ? (axis === 2 ? pretty(key) : key) : '未注明')
const hue = (n) =>
  n.axis === 0
    ? '#a3b8e1'
    : n.axis === 1
      ? color(n.key)
      : !n.key
        ? '#97a3b9'
        : color(
            d3
              .rollups(
                n.set,
                (g) => g.length,
                (l) => l.p[0],
              )
              .sort((a, b) => b[1] - a[1])[0][0],
          )

/** Group only the displayed nodes. The original records stay available for exact cross-column highlights. */
function column(axis, cap) {
  const groups = d3
    .groups(links, (l) => l.keys[axis])
    .map(([key, set]) => ({
      key,
      set,
      axis,
      label: category(key, axis),
      count: distinct(set),
      id: JSON.stringify([axis, key]),
    }))
  groups.sort((a, b) => (rankMode ? b.count - a.count : b.set.length - a.set.length))
  if (rankMode) return groups
  const named = groups.filter((g) => g.key)
  const rest = groups.filter((g) => !g.key)
  const limit = cap - rest.length
  const kept = named.length > limit ? named.slice(0, limit - 1) : named

  if (kept.length < named.length) {
    const more = named.slice(kept.length)
    const set = more.flatMap((g) => g.set)
    kept.push({
      axis,
      key: null,
      id: 'other' + axis,
      set,
      count: distinct(set),
      label: '其他 (' + more.length + ')',
    })
  }
  return [...kept, ...rest]
}

/** Reserve extra room for text outside short bars. No minimum or maximum applies to the encoded height. */
function measure(columns, height, labelHeight) {
  const slot = (n, unit) => Math.max(labelHeight, n.set.length * unit + 11)
  const sum = (col, unit) => d3.sum(col, (n) => slot(n, unit))
  let lo = 0,
    hi = height / links.length
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2
    if (columns.every((col) => sum(col, mid) <= height)) lo = mid
    else hi = mid
  }
  const scale = d3.scaleLinear([0, links.length], [0, lo * links.length])
  for (const col of columns) {
    const slack = (height - sum(col, lo)) / col.length
    let y = 28
    for (const [order, n] of col.entries()) {
      const room = slot(n, lo) + slack
      n.order = order
      n.center = y + room / 2
      n.height = scale(n.set.length)
      n.top = n.center - n.height / 2
      for (const l of n.set) l.nodes[n.axis] = n
      y += room
    }
  }
  return scale
}

/** Each ribbon reserves the same number of vertical pixels at its source and its target. */
function bundles(columns, scale) {
  const flows = []
  for (let axis = 0; axis < 2; axis++) {
    const offset = new Map(columns[axis + 1].map((n) => [n, n.top]))
    for (const a of columns[axis]) {
      let y = a.top
      const destinations = d3
        .groups(a.set, (l) => l.nodes[axis + 1])
        .sort(([a], [b]) => a.order - b.order)
      for (const [b, set] of destinations) {
        const thickness = scale(set.length)
        flows.push({
          a,
          b,
          set,
          thickness,
          y,
          Y: offset.get(b),
          count: distinct(set),
          id: 'link' + a.id + '>' + b.id,
          label: a.label + ' → ' + b.label,
          tint: hue(axis ? a : b),
        })
        y += thickness
        offset.set(b, offset.get(b) + thickness)
      }
    }
  }
  return flows
}
function pathFor(f, h = f.thickness) {
  const { a, b, y, Y } = f,
    x = a.x + a.width,
    X = b.x,
    m = (x + X) / 2
  const p = d3.path()
  p.moveTo(x, y)
  p.bezierCurveTo(m, y, m, Y, X, Y)
  p.lineTo(X, Y + h)
  p.bezierCurveTo(m, Y + h, m, y + h, x, y + h)
  p.closePath()
  return p.toString()
}
function plot() {
  const el = $('plot'),
    w = el.clientWidth
  if (!w) return
  const small = w <= 700 || innerWidth <= 770
  for (const [key, active] of [
    ['sankey', !rankMode && !authorMode],
    ['ranking', rankMode && !authorMode],
    ['authors', authorMode],
  ]) {
    const b = $(key)
    b.classList.toggle('on', active)
    b.setAttribute('aria-pressed', String(active))
  }
  $('role').hidden = authorMode
  $('identity').hidden = authorMode || !hasAgents
  const byAgent = $('identity').value === 'agent'
  axisNames[0] = byAgent ? 'Agent 名字' : 'Git 作者'
  $('chartTitle').textContent = authorMode ? 'Git 作者' : 'AI 参与记录'
  if (authorMode) {
    plotAuthors(el)
    return
  }

  el.style.height = ''
  el.className = rankMode ? 'rankings' : 'flow'
  el.replaceChildren()
  links = scope.flatMap((r) =>
    r.p
      .filter(matches)
      .map((p) => ({ r, p, keys: [byAgent ? p[3] || '' : r.a, p[0], p[1]], nodes: [] })),
  )
  const total = distinct(links)
  const columns = axisNames.map((_, i) => column(i, small ? 6 : 8))
  const nodes = columns.flat(),
    parts = []
  const maxCount = d3.max(nodes, (n) => n.count) || 0
  $('summary').textContent = '· ' + total + ' 条提交 · ' + links.length + ' 条参与记录'
  if (byAgent) {
    const named = new Set(links.map((l) => l.p[3]).filter(Boolean))
    $('summary').textContent += ' · ' + named.size + ' 个 Agent 名字'
  }
  $('guide').innerHTML = rankMode
    ? '横条按<b>去重提交数</b>排序，三列共用 0–' + maxCount + ' 刻度。占比按 ' + total + ' 条提交计算。'
    : '<b>节点高度和流带宽度</b>都按参与记录数同比例绘制。一次提交可以有多条记录。'
  $('hint').textContent = ''
  $('clear').hidden = !picked
  if (!links.length) {
    el.className = ''
    el.innerHTML = '<p class="empty">没有匹配的参与记录。请换一个月份或分工。</p>'
    return
  }
  let ribbons = [],
    scale
  if (rankMode) {
    const length = d3.scaleLinear([0, maxCount], [0, 100])
    for (const [axis, col] of columns.entries()) {
      const panel = document.createElement('section')
      panel.className = 'rankcolumn'
      el.append(panel)
      panel.innerHTML =
        '<div class="rankheading">' + axisNames[axis] + '<small>提交数　占比</small></div>'
      for (const n of col.slice(0, expanded.has(axis) ? col.length : 8)) {
        const b = document.createElement('button')
        b.className = 'rankrow' + (axis === 1 ? ' harness' : '')
        b.style.setProperty('--t', hue(n))
        b.innerHTML =
          '<span class="tag">' +
          esc(n.label) +
          '</span><code>' +
          n.count +
          '<em>' +
          percent(n.count, total) +
          '</em></code><span class="rail"><span class="bar" style="width:' +
          length(n.count) +
          '%"><span class="share"></span></span></span>'
        panel.append(b)
        bind(b, n)
      }
      if (col.length > 8) {
        const b = document.createElement('button')
        b.className = 'more'
        b.textContent = expanded.has(axis) ? '收起 ↑' : '展开全部 ' + col.length + ' 项 ↓'
        b.onclick = () => {
          if (expanded.has(axis)) expanded.delete(axis)
          else expanded.add(axis)
          plot()
          records()
        }
        panel.append(b)
      }
    }
  } else {
    const side = Math.min(175, w * (small ? 0.224 : 0.198)),
      mid = Math.min(196, w * (small ? 0.25 : 0.235))
    const bounds = [
      [0, side],
      [(w - mid) / 2, mid],
      [w - side, side],
    ]
    el.style.height =
      links.length <= 10
        ? 'max(255px,' + (d3.max(columns, (c) => c.length) * (small ? 64 : 44) + 40) + 'px)'
        : ''
    const H = el.clientHeight
    scale = measure(columns, H - 30, small ? 59 : 36)
    const svg = d3
      .select(el)
      .append('svg')
      .attr('viewBox', '0 0 ' + w + ' ' + H)
    const defs = svg.append('defs')
    for (const [i, [x, width]] of bounds.entries()) {
      const head = document.createElement('div')
      head.className = 'axis'
      head.style.cssText = 'left:' + x + 'px;width:' + width + 'px'
      head.textContent = axisNames[i].toUpperCase()
      el.append(head)
      for (const n of columns[i]) {
        Object.assign(n, { x, width })
        const b = document.createElement('button')
        b.className = 'node ' + ['start', 'harness', 'end'][i] + (!n.key ? ' other' : '')
        b.style.cssText =
          'left:' +
          x +
          'px;top:' +
          n.center +
          'px;width:' +
          width +
          'px;height:' +
          n.height +
          'px;--t:' +
          hue(n)
        const bar = '<i style="height:' + n.height + 'px"></i>'
        b.innerHTML =
          (i === 1 ? bar : '') +
          '<span class="name">' +
          esc(n.label) +
          '</span><code>' +
          n.set.length +
          '</code>' +
          bar
        el.append(b)
        bind(b, n)
      }
    }
    ribbons = bundles(columns, scale)
    for (const [i, f] of ribbons
      .slice()
      .sort((a, b) => b.thickness - a.thickness)
      .entries()) {
      const grad = defs.append('linearGradient').attr('id', 'band' + i)
      const stops =
        f.a.axis === 0
          ? [
              [0, 0.35],
              [0.65, 0.53],
              [1, 0.76],
            ]
          : [
              [0, 0.76],
              [0.4, 0.56],
              [1, 0.37],
            ]
      for (const [at, opacity] of stops)
        grad.append('stop').attr('offset', at).attr('stop-color', f.tint).attr('stop-opacity', opacity)
      const band = svg
        .append('path')
        .attr('class', 'band')
        .attr('d', pathFor(f))
        .attr('fill', 'url(#band' + i + ')')
        .attr('data-weight', f.set.length)
        .attr('data-thickness', f.thickness)
      f.bright = svg.append('path').attr('class', 'light').attr('fill', f.tint).attr('opacity', 0)
      bind(band.node(), f)
    }
  }
  picked = parts.find((o) => o.id === picked?.id) || null
  paint(picked)
  function bind(b, n) {
    n.el = b
    parts.push(n)
    const label = n.label + ' · ' + n.set.length + ' 条记录 · ' + n.count + ' 条提交'
    b.setAttribute('aria-label', label)
    if (n.a) {
      b.setAttribute('role', 'button')
      b.setAttribute('tabindex', 0)
      b.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          b.onclick()
        }
      }
    } else b.title = label
    b.onmouseenter = () => paint(n)
    b.onmouseleave = () => paint(picked)
    b.onfocus = () => paint(n)
    b.onblur = () => paint(picked)
    b.onclick = () => {
      picked = picked === n ? null : n
      tab = 'ai'
      $('search').value = ''
      limit = 60
      current = ''
      paint(picked)
      records()
    }
  }
  function paint(focus) {
    const chosen = new Set(focus?.set || links)
    for (const n of parts) {
      const included = n.set.filter((l) => chosen.has(l))
      n.el.setAttribute('aria-pressed', String(n === picked))
      if (n.a) {
        n.el.setAttribute('opacity', focus ? 0.11 : 1)
        n.bright
          .attr('opacity', focus && included.length ? 0.86 : 0)
          .attr('d', pathFor(n, scale(included.length)))
      } else {
        n.el.classList.toggle('out', !included.length)
        n.el.classList.toggle('chosen', n === focus)
        if (rankMode)
          n.el.querySelector('.share').style.width = focus
            ? (100 * distinct(included)) / n.count + '%'
            : '0'
      }
    }
    $('hint').textContent = focus
      ? focus.label +
        '　' +
        (rankMode
          ? focus.count + ' 条提交，占 ' + percent(focus.count, total)
          : focus.set.length +
            ' 条参与记录，占 ' +
            percent(focus.set.length, links.length) +
            '，涉及 ' +
            focus.count +
            ' 条提交') +
        '。点击可筛选下方提交。'
      : rankMode
        ? '同一提交在每一项中只算一次。点选横条可查看相关提交。'
        : '点选节点或流带，查看路径和对应的提交原文。颜色区分工具。'
    $('clear').hidden = !picked
  }
}
function changeMode(rank) {
  authorMode = false
  rankMode = rank
  picked = null
  tab = 'ai'
  plot()
  records()
}
document.addEventListener('DOMContentLoaded', () => {
  $('sankey').onclick = () => changeMode(false)
  $('ranking').onclick = () => changeMode(true)
  $('identity').onchange = () => changeMode(rankMode)

  $('authors').onclick = () => {
    authorMode = true
    picked = null
    tab = 'authors'
    plot()
    records()
  }
})
/** Include commits without disclosures. The inner segment counts only explicit mentions. */
function plotAuthors(el) {
  links = scope.map((r) => ({ r }))
  el.className = 'allauthors'
  el.style.height = ''
  el.replaceChildren()
  const groups = d3.groups(links, (l) => l.r.a).sort((a, b) => b[1].length - a[1].length)
  const max = groups[0][1].length
  const scale = d3.scaleLinear([0, max], [0, 100])
  $('summary').textContent = ' · ' + num(groups.length) + ' 个名字 · ' + num(scope.length) + ' 条提交'
  $('guide').textContent =
    (scope.some((r) => r.p.length) ? '' : '这段历史没有明确的 AI 声明。') +
    '横条为全部提交，绿色部分为有 AI 声明的提交。包括机器人账号。'
  $('hint').textContent = '按 Git 作者显示名分组。选一位作者可以查看对应的提交。'
  $('clear').hidden = !picked
  const panel = document.createElement('div')
  panel.className = 'authorbars'
  el.append(panel)
  const cap = expanded.has('authors') ? groups.length : 12
  for (const [label, set] of groups.slice(0, cap)) {
    const count = set.filter((l) => l.r.p.length).length
    const b = document.createElement('button')
    b.className = 'rankrow'
    b.classList.toggle('chosen', picked?.label === label)
    b.setAttribute('aria-pressed', String(picked?.label === label))
    b.style.setProperty('--t', '#7182a2')
    b.innerHTML =
      '<span class="tag">' +
      esc(label) +
      '</span><code>' +
      num(set.length) +
      '<em class="mint">AI ' +
      num(count) +
      '</em></code><span class="rail"><span class="bar" style="width:' +
      scale(set.length) +
      '%"><span class="share" style="opacity:1;background:#78f1d4;width:' +
      (100 * count) / set.length +
      '%"></span></span></span>'
    b.onclick = () => {
      picked = picked?.label === label ? null : { label, set }
      tab = 'authors'
      current = ''
      limit = 60
      $('search').value = ''
      plot()
      records()
    }
    panel.append(b)
  }
  if (groups.length > 12) {
    const more = document.createElement('button')
    more.className = 'more'
    more.textContent = cap === 12 ? '展开全部 ' + num(groups.length) + ' 项 ↓' : '收起 ↑'
    more.onclick = () => {
      if (expanded.has('authors')) expanded.delete('authors')
      else expanded.add('authors')
      plot()
    }
    el.append(more)
  }
}
