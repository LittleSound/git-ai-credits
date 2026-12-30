/** Keep the file view local to one report. Only the visible lines enter the DOM. */
export function setupExplorer(data) {
  const byHash = new Map(rows.map((row) => [row.h, row]))
  const source = $('source'),
    virtual = $('virtual'),
    picker = $('picker'),
    tip = $('lineTip')
  const height = 27
  let file,
    owners = [],
    anchor = 1,
    cursor = 1,
    request = 0,
    showNames = true,
    previewTimer,
    patchTimer
  let choices = [],
    changedBy = '',
    lastUrl = '#code',
    historyRequest = 0
  const span = () => [Math.min(anchor, cursor), Math.max(anchor, cursor)]
  const label = (a, b) => (a === b ? String(a) : a + '-' + b)
  const link = (path, start, end) => '#code?' + new URLSearchParams({ path, lines: label(start, end) })
  const gitLabel = (hash) => byHash.get(hash)?.a || (hash ? '范围外提交' : '未提交')
  const tone = (hash) => 'hsl(' + (parseInt(hash.slice(0, 5), 16) % 360) + ' 64% 73%)'
  const creditText = ([h, m, tags, agent]) =>
    [agent, h, m, tags.map((tag) => roleNames[tag]).join('、')].filter(Boolean).join(' · ')
  function groupedCredits(records) {
    return d3
      .groups(records, (p) => JSON.stringify([p[0], p[1], p[3]]))
      .map(([, group]) => {
        const [h, m, , agent] = group[0]
        return [h, m, [...new Set(group.flatMap((p) => p[2]))], agent]
      })
  }
  const badges = (row) =>
    row?.p.length
      ? groupedCredits(row.p)
          .map(
            (p) =>
              '<div class="credit-tag"><i style="background:' +
              color(p[0]) +
              '"></i>' +
              esc(creditText(p)) +
              '</div>',
          )
          .join('')
      : '<small>未发现 AI 署名</small>'
  const rangeInfo = (hash, count) => {
    const r = byHash.get(hash)
    return (
      '<div class="flex"><b style="color:' +
      tone(hash) +
      '">' +
      esc(gitLabel(hash)) +
      '</b><small>' +
      count +
      ' 行</small></div><div class="commit-meta">' +
      url({ h: hash }) +
      '　' +
      esc(r?.d || '') +
      '</div><p>' +
      esc(r?.s || '此提交不在统计范围内') +
      '</p>' +
      (r ? badges(r) : '') +
      (r?.backfills?.length
        ? '<small>补录自 ' + r.backfills.map((h) => url({ h })).join(' · ') + '</small>'
        : '')
    )
  }
  async function get(endpoint, params) {
    const response = await fetch(endpoint + '?' + new URLSearchParams(params))
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || '无法读取 Git 数据')
    return result
  }
  function files(paths, title, hash = '') {
    choices = paths
    changedBy = hash
    $('pickTitle').textContent = title + ' · ' + num(paths.length)
    $('fileQuery').value = ''
    filterFiles()
    if (!picker.open) picker.showModal()
    $('fileQuery').focus()
  }
  function filterFiles() {
    const term = $('fileQuery').value.toLowerCase()
    const matches = choices.filter((path) => path.toLowerCase().includes(term))
    const list = $('paths')
    list.replaceChildren()
    if (!matches.length) list.textContent = '当前版本没有匹配的文件。'
    for (const path of matches.slice(0, 150)) {
      const b = document.createElement('button')
      const last = path.lastIndexOf('/') + 1
      b.innerHTML =
        '<b>' + esc(path.slice(last)) + '</b><small>' + esc(path.slice(0, last) || '/') + '</small>'
      b.onclick = () => {
        const hash = changedBy
        picker.close()
        const route = link(path, 1, 1) + (hash ? '&commit=' + hash : '')
        if (location.hash === route) open()
        else location.hash = route
      }
      list.append(b)
    }
    if (matches.length > 150) list.insertAdjacentHTML('beforeend', '<p>输入更完整的路径可缩小范围。</p>')
  }
  $('fileQuery').oninput = filterFiles
  $('fileQuery').onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      $('paths').querySelector('button')?.click()
    }
  }
  $('closeFiles').onclick = () => picker.close()
  $('choose').onclick = () => files(data.files, '仓库文件')
  $('choose').hidden = !data?.live
  $('lineRange').onkeydown = (e) => {
    if (e.key !== 'Enter' || !file) return
    const m = /^(\d+)(?:[-:](\d+))?$/.exec(e.target.value.trim())
    const a = Number(m?.[1]),
      b = Number(m?.[2] || a)
    if (!m || a < 1 || b < a || b > file.lines.length) {
      e.target.setCustomValidity('请输入文件范围内的行号，例如 2 或 2-5')
      e.target.reportValidity()
      return
    }
    select(a, b, true)
  }
  $('lineRange').oninput = (e) => e.target.setCustomValidity('')
  $('annotations').onclick = () => {
    showNames = !showNames
    $('annotations').setAttribute('aria-pressed', String(showNames))
    source.classList.toggle('without-names', !showNames)
  }
  $('copyLines').onclick = async () => {
    const [a, b] = span()
    try {
      await navigator.clipboard.writeText(file.lines.slice(a - 1, b).join('\n'))
      $('copyLines').textContent = '已复制'
    } catch {
      $('copyLines').textContent = '浏览器禁止复制'
    }
    setTimeout(() => ($('copyLines').textContent = '复制代码'), 1600)
  }
  let hits = [],
    hit = -1
  const find = $('findCode')
  function locate(step) {
    if (!hits.length) return
    hit = (hit + step + hits.length) % hits.length
    $('findCount').textContent = hit + 1 + ' / ' + hits.length
    select(hits[hit], hits[hit], true)
  }
  find.oninput = () => {
    const term = find.value.toLowerCase()
    hits = []
    hit = -1
    if (file && term)
      file.lines.forEach((line, i) => {
        if (line.toLowerCase().includes(term)) hits.push(i + 1)
      })
    $('findCount').textContent = term ? '匹配 ' + hits.length + ' 行' : ''
    paintLines()
  }
  find.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      locate(e.shiftKey ? (hit === -1 ? 0 : -1) : 1)
    }
    if (e.key === 'Escape') {
      find.value = ''
      find.oninput()
      source.focus()
    }
  }

  /** Highlight only short, visible lines. Escape every source fragment before adding markup. */
  function codeText(text) {
    const term = find.value.toLowerCase()
    if (term) {
      const pos = text.toLowerCase().indexOf(term)
      if (pos !== -1)
        return (
          esc(text.slice(0, pos)) +
          '<mark>' +
          esc(text.slice(pos, pos + term.length)) +
          '</mark>' +
          esc(text.slice(pos + term.length))
        )
    }
    if (text.length > 2048) return esc(text)
    const tokens =
      /(\/\/.*|^\s*(?:#|\/\*|\* ).*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60[^\x60]*\x60)|\b(import|export|from|const|let|return|new|if|else|try|catch|class|function|async|await|for|of|in|var|def|fn|pub|type|interface|extends|throw|yield|while|switch|case|default|break|continue|package|func|struct|true|false|null|undefined)\b|(\b\d+(?:\.\d+)?\b)|(\b[\w$]+(?=\())/g
    let html = '',
      index = 0
    for (const match of text.matchAll(tokens)) {
      html +=
        esc(text.slice(index, match.index)) +
        '<span class="tok' +
        match.findIndex((part, i) => i > 0 && part !== undefined) +
        '">' +
        esc(match[0]) +
        '</span>'
      index = match.index + match[0].length
    }
    return html + esc(text.slice(index))
  }
  function paintLines() {
    if (!file) return
    const start = Math.max(1, Math.floor(source.scrollTop / height) - 8)
    const end = Math.min(file.lines.length, start + Math.ceil(source.clientHeight / height) + 18)
    const [a, b] = span()
    let result = ''
    for (let i = start; i <= end; i++) {
      const h = owners[i],
        r = byHash.get(h)
      const who = gitLabel(h),
        agent = [...new Set(r?.p.map((p) => p[3] || p[0]).filter(Boolean))].join(', ')
      const text = file.lines[i - 1]
      result +=
        '<div data-n="' +
        i +
        '" class="loc' +
        (i >= a && i <= b ? ' marked' : '') +
        (i === cursor ? ' active-line' : '') +
        '" style="--shade:' +
        tone(h) +
        '">' +
        '<span class="stamp">' +
        (h === owners[i - 1] && i !== cursor && i !== start
          ? ''
          : esc(who) + (agent ? '<em>' + esc(agent) + '</em>' : '')) +
        '</span>' +
        '<button class="ln" aria-label="行 ' +
        i +
        '">' +
        i +
        '</button><code>' +
        codeText(text) +
        '</code>' +
        (i === cursor
          ? '<small>' + esc([who, r?.d, r?.s].filter(Boolean).join(' · ')) + '</small>'
          : '') +
        '</div>'
    }
    virtual.style.paddingTop = (start - 1) * height + 'px'
    virtual.innerHTML = result
  }
  function select(a, b, reveal) {
    if (!file?.lines.length) return
    anchor = a
    cursor = b
    const [low, high] = span()
    lastUrl = link(file.path, low, high)
    if (location.hash !== lastUrl) history.replaceState(null, '', lastUrl)
    $('lineRange').value = label(low, high)
    $('lineTitle').textContent = 'L' + label(low, high) + '　·　' + (high - low + 1) + ' 行'
    const groups = d3
      .rollups(
        owners.slice(low, high + 1),
        (g) => g.length,
        (h) => h,
      )
      .sort((x, y) => y[1] - x[1])
    $('attribution').innerHTML =
      '<div class="composition">' +
      groups.map(([h, n]) => '<i style="background:' + tone(h) + ';flex:' + n + '"></i>').join('') +
      '</div>' +
      groups.map(([h, n]) => '<article>' + rangeInfo(h, n) + '</article>').join('')
    $('lineInspector').scrollTop = 0
    if (reveal) source.scrollTop = Math.max(0, (low - 1) * height - source.clientHeight / 3)
    else if ((b - 1) * height < source.scrollTop || b * height > source.scrollTop + source.clientHeight)
      source.scrollTop = Math.max(0, b * height - source.clientHeight / 2)
    paintLines()
    const ticket = ++historyRequest
    clearTimeout(patchTimer)
    $('patches').textContent = '读取中…'
    patchTimer = setTimeout(async () => {
      try {
        const history = data.live
          ? await get('history', { path: file.path, lines: label(low, high) })
          : low === data.focus?.start && high === data.focus?.end
            ? data.history
            : null
        if (ticket !== historyRequest) return
        $('patches').innerHTML = history?.length
          ? history
              .map(({ hash, patch }, index) => {
                const r = byHash.get(hash)
                return (
                  '<details ' +
                  (!index ? 'open' : '') +
                  '><summary>' +
                  esc(gitLabel(hash)) +
                  ' · ' +
                  esc(r?.d || hash.slice(0, 9)) +
                  '</summary>' +
                  url({ h: hash }) +
                  ' ' +
                  esc(r?.s || '') +
                  (r ? badges(r) : '') +
                  '<pre>' +
                  patch
                    .split('\n')
                    .map(
                      (line) =>
                        '<span class="' +
                        (line.startsWith('+') ? 'addition' : line.startsWith('-') ? 'deletion' : '') +
                        '">' +
                        esc(line) +
                        '</span>',
                    )
                    .join('') +
                  '</pre></details>'
                )
              })
              .join('')
          : history
            ? '未找到变更。'
            : '离线报告只保存初始选区的差异。使用 --serve 浏览其他行的历史。'
      } catch (error) {
        if (ticket === historyRequest) $('patches').textContent = error.message
      }
    }, 120)
  }
  virtual.onclick = (e) => {
    const n = Number(e.target.closest('[data-n]')?.dataset.n)
    if (!n || (!e.shiftKey && window.getSelection()?.toString())) return
    hideTip()
    window.getSelection()?.removeAllRanges()
    select(e.shiftKey ? anchor : n, n, false)
    source.focus({ preventScroll: true })
  }
  virtual.onmousedown = (e) => {
    if (e.shiftKey) e.preventDefault()
  }
  source.onkeydown = (e) => {
    if (!file || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    const n = Math.max(1, Math.min(file.lines.length, cursor + (e.key === 'ArrowDown' ? 1 : -1)))
    select(e.shiftKey ? anchor : n, n, false)
  }
  const hideTip = () => {
    clearTimeout(previewTimer)
    tip.hidden = true
  }
  virtual.onmouseover = (e) => {
    const line = e.target.closest('[data-n]')
    if (!line || line.contains(e.relatedTarget)) return
    hideTip()
    previewTimer = setTimeout(() => {
      const h = owners[+line.dataset.n]
      tip.innerHTML = rangeInfo(h, 1)
      tip.hidden = false
      tip.style.left = Math.max(8, Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 12)) + 'px'
      tip.style.top = Math.max(8, Math.min(e.clientY + 20, innerHeight - tip.offsetHeight - 12)) + 'px'
    }, 350)
  }
  virtual.onmouseleave = hideTip
  source.onscroll = () => {
    hideTip()
    paintLines()
  }
  document.addEventListener('keydown', (e) => {
    if ($('workspace').hidden || picker.open) return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && file) {
      e.preventDefault()
      find.focus()
      find.select()
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p' && data?.live) {
      e.preventDefault()
      $('choose').click()
    }
  })
  async function open() {
    const ticket = ++request
    ++historyRequest
    const q = new URLSearchParams(location.hash.split('?')[1])
    const path = q.get('path') || data?.file?.path
    const empty = $('codeEmpty')
    $('reader').hidden = true
    empty.hidden = false
    find.disabled = true
    find.value = ''
    hits = []
    $('findCount').textContent = ''
    $('fileSize').textContent = ''
    $('filename').textContent = path || '代码浏览'
    $('lineRange').disabled = $('annotations').disabled = true
    if (!data) {
      empty.innerHTML =
        '<h2>当前报告没有打包源码</h2><p>在仓库内运行下列命令，按需浏览任意文件。</p><code>git-ai-credits --serve</code>'
      return
    }
    if (!path) {
      empty.textContent = '打开文件，或按 Ctrl / ⌘ + P 搜索路径。'
      $('choose').click()
      return
    }
    empty.textContent = '正在读取文件…'
    try {
      const next =
        file?.path === path
          ? file
          : data.file?.path === path
            ? data.file
            : data.live
              ? await get('file', { path })
              : null
      if (ticket !== request) return
      if (!next) throw new Error('离线报告未包含这个文件。')
      file = next
      if (!file.lines.length) {
        empty.textContent = '这个文件是空的。'
        return
      }
      owners = Array.from({ length: file.lines.length + 1 })
      for (const s of file.spans) owners.fill(s.hash, s.start, s.end + 1)
      const target = file.spans.find((s) => s.hash === q.get('commit'))
      const [a, b] = q.get('lines')?.split('-').map(Number) || [data.focus?.start, data.focus?.end]
      const start = target?.start || (Number.isInteger(a) && a > 0 && a <= file.lines.length ? a : 1)
      const end =
        target?.end || (Number.isInteger(b) && b >= start && b <= file.lines.length ? b : start)
      find.disabled = false
      $('reader').hidden = false
      $('lineRange').disabled = $('annotations').disabled = false
      empty.hidden = true
      $('fileSize').textContent =
        num(file.lines.length) + ' 行' + (q.has('commit') && !target ? ' · 原提交的行已被修改' : '')
      virtual.style.height = file.lines.length * height + 'px'
      source.scrollLeft = 0
      select(start, end, true)
    } catch (error) {
      if (ticket === request) empty.textContent = error.message
    }
  }
  if (data?.file && !location.hash) history.replaceState(null, '', '#code')
  return {
    open,
    resize: paintLines,
    resume: () => {
      if (location.hash === lastUrl) open()
      else location.hash = lastUrl
    },
    async changed(hash) {
      try {
        const paths = await get('changes', { hash })
        files(paths, hash.slice(0, 9) + ' · 当前版本仍存在的文件', hash)
      } catch (error) {
        $('detail').append(document.createTextNode(error.message))
      }
    },
  }
}
