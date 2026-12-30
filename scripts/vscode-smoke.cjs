const vs = require('vscode')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { execFileSync } = require('node:child_process')
const { commands, workspace, window, Position, Selection } = vs
/** Run only inside an isolated VS Code extension test host. */
module.exports.run = async () => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'credits-vscode-'))
  const file = join(dir, 'lines.js')
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      stdio: 'pipe',
      env: { ...process.env, GIT_CONFIG_GLOBAL: join(dir, 'unused'), GIT_CONFIG_NOSYSTEM: '1' },
    })
  try {
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Example')
    git('config', 'user.email', 'user@example.com')
    fs.writeFileSync(file, 'const a = 1\nconst b = 2\n')
    git('add', 'lines.js')
    git(
      'commit',
      '-m',
      'First',
      '-m',
      'AI-Credit: {"role":"implementation","harness":"editor","model":"demo-a","agent":"Mochi"}',
    )
    fs.writeFileSync(file, 'const a = 1\nconst b = 5\n')
    git(
      'commit',
      '-am',
      'Second',
      '-m',
      'AI-Credit: {"role":"review","harness":"inspector","model":"demo-b","agent":"Orbit"}',
    )

    const ext = vs.extensions.getExtension('LittleSound.git-ai-credits')
    assert.ok(ext)
    const api = await ext.activate()
    const doc = await workspace.openTextDocument(vs.Uri.file(file))
    const editor = await window.showTextDocument(doc)
    const state = await api.inspect(doc)
    assert.equal(state.repo.rows.get(state.view.spans[0].hash).p[0][3], 'Mochi')
    assert.equal(state.repo.rows.get(state.view.spans[1].hash).p[0][3], 'Orbit')
    const pos = new Position(1, 3)
    editor.selection = new Selection(pos, pos)
    const h = await commands.executeCommand('vscode.executeHoverProvider', doc.uri, pos)
    const text = h.flatMap((hover) => hover.contents.map((item) => item.value)).join(' ')
    assert.match(text, /Orbit/)
    assert.match(text, /demo-b/)
    assert.match(text, /const b = 2/)
    await commands.executeCommand('gitAiCredits.toggle')
    await commands.executeCommand('gitAiCredits.compare')
    const tab = window.tabGroups.activeTabGroup.activeTab
    assert.ok(tab.input instanceof vs.TabInputTextDiff)
    const before = await workspace.openTextDocument(tab.input.original)
    const after = await workspace.openTextDocument(tab.input.modified)
    assert.equal(before.lineAt(1).text, 'const b = 2')
    assert.equal(after.lineAt(1).text, 'const b = 5')
    await commands.executeCommand('workbench.action.closeActiveEditor')
    const edit = await window.showTextDocument(doc)
    await edit.edit((e) => e.insert(new Position(0, 0), 'new line\n'))
    const delta = await api.inspect(doc)
    assert.equal(delta.view.spans[0].hash, '')
    assert.equal(delta.repo.rows.get(delta.view.spans[1].hash).p[0][3], 'Mochi')
    await commands.executeCommand('workbench.action.files.revert')
    await commands.executeCommand('workbench.action.closeActiveEditor')
    console.log('Git AI Credits extension checks passed.')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
