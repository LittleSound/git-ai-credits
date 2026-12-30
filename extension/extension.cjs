const vscode = require('vscode')
const path = require('node:path')
const { window, workspace, commands, Uri, Range, ThemeColor, MarkdownString } = vscode
const name = 'gitAiCredits'
const titles = {
  write: 'implementation',
  fix: 'fix',
  plan: 'orchestration',
  verify: 'validation',
  message: 'commit message',
  pr: 'PR',
  unspecified: 'role unknown',
}
const role = (tag) => titles[tag] || tag
const credits = (row) =>
  row.p.map(([tool, model, tags, agent]) =>
    [agent, tool, model, tags.map(role).join(' + ')].filter(Boolean).join(' · '),
  )
const cfg = () => workspace.getConfiguration(name)
const describe = (row) => [row.a, row.d, ...credits(row), row.s].join('  ·  ')

/** Selection endpoints at column zero exclude the last line, like VS Code's line commands. */
function rangeFor(editor, file) {
  const { start, end, isEmpty } = editor.selection
  const a = start.line + 1
  const b = Math.min(file.lines.length, end.line + (!isEmpty && end.character === 0 ? 0 : 1))
  if (a > b) throw new Error('Select a line containing tracked text.')
  return [a, b]
}

async function activate(context) {
  const { Inspector, repositoryHead, selectedSpans } = await import('../lib/inspect.js')
  const { analyze } = await import('../lib/history.js')
  const subscriptions = context.subscriptions
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Right, 45)
  status.command = name + '.inspect'
  status.tooltip = 'Inspect line or selection · Git AI Credits'
  const inline = window.createTextEditorDecorationType({
    after: {
      margin: '0 0 0 3em',
      color: new ThemeColor('editorCodeLens.foreground'),
      fontStyle: 'italic',
    },
  })
  const gutter = window.createTextEditorDecorationType({
    before: { width: '28ch', margin: '0 1.5em 0 0', color: new ThemeColor('editorCodeLens.foreground') },
  })
  const snapshots = new Map()
  let sequence = 0
  const scheme = 'git-ai-credits'
  subscriptions.push(
    status,
    inline,
    gutter,
    workspace.registerTextDocumentContentProvider(scheme, {
      provideTextDocumentContent(uri) {
        return snapshots.get(uri.toString()) || ''
      },
    }),
    workspace.onDidCloseTextDocument((doc) => snapshots.delete(doc.uri.toString())),
  )
  function snapshot(file, hash, text) {
    const uri = Uri.from({
      scheme,
      path: '/' + hash + '/' + path.basename(file),
      query: String(++sequence),
    })
    snapshots.set(uri.toString(), text)
    return uri
  }
  let cache,
    index,
    timer,
    lastEditor,
    active = 0
  let all = cfg().get('fileAnnotations', false)
  /** Reuse the history index across files, and blame only when the document or HEAD changes. */
  async function inspect(document) {
    if (!document || document.uri.scheme !== 'file' || !workspace.isTrusted)
      throw new Error('Open a tracked file in a trusted Git workspace.')
    if (document.lineCount > 50001) throw new Error('This file exceeds the preview limit.')
    const version = document.version
    if (cache?.document === document && cache.version === version) return cache.result
    const result = (async () => {
      const { root, prefix, sha } = await repositoryHead(path.dirname(document.fileName))
      const file = prefix + path.basename(document.fileName)
      if (index?.root !== root || index.sha !== sha) {
        const report = analyze(root, { ref: sha, allParents: cfg().get('allParents', false) })
        index = { root, sha, promise: report.then((data) => Inspector.open(root, data)) }
      }
      const repo = await index.promise
      const view = await repo.file(file, document.getText())
      if (document.version !== version || document.isClosed)
        throw new Error('Document changed. Please try again.')
      return { repo, view }
    })()
    cache = { document, version, result }
    try {
      return await result
    } catch (err) {
      if (cache?.result === result) cache = undefined
      throw err
    }
  }
  function owner(state, n) {
    const block = state.view.spans.find((s) => s.start <= n && s.end >= n)
    return block?.hash ? state.repo.rows.get(block.hash) : null
  }
  /** History for a dirty line uses its original coordinates. Inserted lines have no prior commit. */
  async function historyFor(state, a, b) {
    const { repo, view } = state
    if (!view.dirty) return repo.history(view.path, a, b)
    const groups = selectedSpans(view, a, b)
    if (groups.length !== 1 || !groups[0].hash) return []
    const group = groups[0]
    return repo.history(group.path, group.original, group.original + b - a, group.hash)
  }
  async function diff(repo, item) {
    const { hash, after, before } = item
    const [left, right] = await Promise.all([
      before ? repo.blob(hash + '^', before) : '',
      repo.blob(hash, after),
    ])
    const near = /^@@ .*?\+(\d+)/m.exec(item.patch)
    const line = Math.max(0, Number(near?.[1] || 1) - 1)
    return commands.executeCommand(
      'vscode.diff',
      snapshot(before || after, hash.slice(0, 8) + '^', left),
      snapshot(after, hash.slice(0, 8), right),
      path.basename(after) + ' · ' + hash.slice(0, 9) + '^ ↔ ' + hash.slice(0, 9),
      { preview: true, selection: new Range(line, 0, line, 0) },
    )
  }
  async function compareBuffer(state, editor) {
    const { repo, view } = state
    const head = await repo.blob(repo.sha, view.path)
    return commands.executeCommand(
      'vscode.diff',
      snapshot(view.path, 'HEAD', head),
      editor.document.uri,
      path.basename(view.path) + ' · HEAD ↔ Working Tree',
      { preview: true, selection: editor.selection },
    )
  }
  function clear(editor) {
    if (editor && !editor.document.isClosed) {
      editor.setDecorations(inline, [])
      editor.setDecorations(gutter, [])
    }
  }
  async function paint(editor, id) {
    if (!editor || editor.document.uri.scheme !== 'file') return
    const state = await inspect(editor.document)
    if (id !== active || editor !== window.activeTextEditor) return
    const line = editor.selection.active.line
    const row = owner(state, line + 1)
    const text = row ? describe(row) : 'Uncommitted'
    const decorations = []
    if (all) {
      for (const range of editor.visibleRanges) {
        for (let i = range.start.line; i <= Math.min(range.end.line, state.view.lines.length - 1); i++) {
          const r = owner(state, i + 1)
          const label = r
            ? [r.h.slice(0, 7), r.a, r.p[0]?.[3] || r.p[0]?.[0]].filter(Boolean).join(' · ')
            : 'Uncommitted'
          decorations.push({
            range: new Range(i, 0, i, 0),
            renderOptions: {
              before: { contentText: label.length > 27 ? label.slice(0, 26) + '…' : label },
            },
          })
        }
      }
    }
    editor.setDecorations(gutter, decorations)
    if (line >= state.view.lines.length && editor.selection.isEmpty) {
      editor.setDecorations(inline, [])
      status.hide()
      return
    }
    editor.setDecorations(
      inline,
      cfg().get('currentLine', true)
        ? [
            {
              range: editor.document.lineAt(line).range,
              renderOptions: { after: { contentText: text.slice(0, 240) } },
            },
          ]
        : [],
    )
    const n = editor.selection.isEmpty
      ? 0
      : rangeFor(editor, state.view)[1] - editor.selection.start.line
    status.text =
      n > 1
        ? '$(list-selection) ' + n + ' lines'
        : '$(git-commit) ' +
          (row
            ? [row.a, row.p[0]?.[3] || row.p[0]?.[0], row.p[0]?.[1]].filter(Boolean).join(' · ')
            : 'Uncommitted'
          ).slice(0, 70)
    status.show()
  }
  function refresh(invalidate = false, delay = 75) {
    if (invalidate) cache = undefined
    const editor = window.activeTextEditor
    if (lastEditor !== editor || invalidate) {
      clear(lastEditor)
      status.hide()
    }
    lastEditor = editor
    clearTimeout(timer)
    const id = ++active
    timer = setTimeout(
      () =>
        paint(editor, id).catch(() => {
          if (id === active) {
            clear(editor)
            status.hide()
          }
        }),
      delay,
    )
  }
  subscriptions.push(
    {
      dispose() {
        clearTimeout(timer)
        active++
        snapshots.clear()
      },
    },
    window.onDidChangeActiveTextEditor(() => refresh(true)),
    window.onDidChangeTextEditorSelection((e) => {
      if (e.textEditor === window.activeTextEditor) refresh()
    }),
    window.onDidChangeTextEditorVisibleRanges((e) => {
      if (all && e.textEditor === window.activeTextEditor) refresh()
    }),
    workspace.onDidChangeTextDocument((e) => {
      if (e.contentChanges.length && e.document === window.activeTextEditor?.document) refresh(true, 300)
    }),
    workspace.onDidSaveTextDocument(() => refresh(true)),
    window.onDidChangeWindowState((e) => {
      if (e.focused) refresh(true)
    }),
    workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(name)) {
        index = undefined
        all = cfg().get('fileAnnotations', false)
        refresh(true)
      }
    }),
  )
  const git = vscode.extensions.getExtension('vscode.git')
  if (git)
    git
      .activate()
      .then((exports) => {
        const api = exports.getAPI(1)
        const watch = (repo) => subscriptions.push(repo.state.onDidChange(() => refresh(true, 250)))
        api.repositories.forEach(watch)
        subscriptions.push(api.onDidOpenRepository(watch))
      })
      .catch(() => {})
  subscriptions.push(
    vscode.languages.registerHoverProvider(
      { scheme: 'file' },
      {
        async provideHover(document, position, token) {
          try {
            const state = await inspect(document)
            const n = position.line + 1
            if (n > state.view.lines.length || token.isCancellationRequested) return
            const r = owner(state, n)
            const md = new MarkdownString()
            if (!r) md.appendText('Uncommitted line · No recorded author')
            else {
              md.appendMarkdown('**Git AI Credits**　').appendText(
                r.a + ' · ' + r.d + ' · ' + r.h.slice(0, 9),
              )
              md.appendMarkdown('\n\n').appendText(r.s)
              for (const record of credits(r)) md.appendMarkdown('\n\n- ').appendText(record)
              if (!r.p.length) md.appendMarkdown('\n\n_No AI disclosure_')
              if (r.backfills?.length)
                md.appendMarkdown('\n\n').appendText(
                  'Added in ' + r.backfills.map((h) => h.slice(0, 9)).join(', '),
                )
              const [item] = await historyFor(state, n, n).catch(() => [])
              if (token.isCancellationRequested) return
              if (item) md.appendCodeblock(item.patch.slice(0, 1200), 'diff')
            }
            return new vscode.Hover(md, document.lineAt(position.line).range)
          } catch {
            return undefined
          }
        },
      },
    ),
  )
  function command(id, action) {
    subscriptions.push(
      commands.registerCommand(name + '.' + id, async () => {
        const editor = window.activeTextEditor
        if (!editor) return
        try {
          const state = await inspect(editor.document)
          const [a, b] = id === 'toggle' ? [0, 0] : rangeFor(editor, state.view)
          await action(editor, state, a, b)
        } catch (err) {
          window.showWarningMessage('Git AI Credits · ' + (err.message || String(err)))
        }
      }),
    )
  }
  command('toggle', () => {
    all = !all
    refresh()
  })
  command('copy', async (editor, state, a) => {
    const r = owner(state, a)
    if (!r) throw new Error('This line has no commit yet.')
    await vscode.env.clipboard.writeText(r.h)
  })
  command('compare', async (editor, state, a, b) => {
    if (state.view.dirty) return compareBuffer(state, editor)
    const [item] = await historyFor(state, a, b)
    if (!item) throw new Error('No earlier change was found.')
    return diff(state.repo, item)
  })
  command('history', async (editor, state, a, b) => {
    const items = await historyFor(state, a, b)
    if (!items.length) {
      if (state.view.dirty) return compareBuffer(state, editor)
      throw new Error('No matching history.')
    }
    const choice = await window.showQuickPick(
      items.map((item) => {
        const row = state.repo.rows.get(item.hash)
        return {
          label: row?.s || item.hash,
          description: [item.hash.slice(0, 9), row?.a, row?.d].join(' · '),
          detail: row ? credits(row).join(' | ') : '',
          item,
        }
      }),
      {
        title: 'Line history · ' + a + '–' + b,
        placeHolder: 'Choose a change to compare it with its parent',
        matchOnDetail: true,
      },
    )
    if (choice) return diff(state.repo, choice.item)
  })
  command('inspect', async (editor, state, a, b) => {
    const groups = new Map()
    for (const s of selectedSpans(state.view, a, b)) {
      const item = groups.get(s.hash) || { n: 0, start: s.start, end: s.end }
      item.n += s.end - s.start + 1
      groups.set(s.hash, item)
    }
    const items = [...groups].map(([hash, group]) => {
      const row = state.repo.rows.get(hash)
      return {
        label: group.n + ' lines · ' + (row?.a || 'Uncommitted'),
        description: row ? hash.slice(0, 9) + ' · ' + row.s : '',
        detail: row ? credits(row).join(' | ') || 'No AI disclosure' : 'Compare with HEAD',
        group,
      }
    })
    const picked = await window.showQuickPick(items, {
      title: 'Git AI Credits · ' + a + '–' + b,
      matchOnDetail: true,
      placeHolder: 'Choose a contribution to reveal its first block',
    })
    if (picked) {
      const { start, end } = picked.group
      editor.selection = new vscode.Selection(
        start - 1,
        0,
        end - 1,
        editor.document.lineAt(end - 1).text.length,
      )
      editor.revealRange(editor.selection)
    }
  })
  refresh()
  return { inspect }
}

module.exports = { activate }
