import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'extension/package.json'), 'utf8'))
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
if (manifest.version !== version)
  throw new Error('Match the extension version to the CLI before packaging.')
const out = resolve(process.argv[2] || 'git-ai-credits-' + version + '.vsix')
const dir = mkdtempSync(join(tmpdir(), 'git-ai-credits-vsix-'))
try {
  mkdirSync(join(dir, 'extension'))
  mkdirSync(join(dir, 'lib'))
  for (const file of [
    'extension/extension.cjs',
    'lib/inspect.js',
    'lib/history.js',
    'lib/attribution.js',
  ]) {
    copyFileSync(join(root, file), join(dir, file))
  }
  copyFileSync(join(root, 'extension/README.md'), join(dir, 'README.md'))
  writeFileSync(join(dir, 'lib/package.json'), JSON.stringify({ type: 'module' }))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      { ...manifest, main: './extension/extension.cjs', files: ['extension/extension.cjs', 'lib/**'] },
      null,
      2,
    ),
  )
  execFileSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['--yes', '@vscode/vsce@4.1.1', 'package', '--no-dependencies', '--skip-license', '--out', out],
    { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' },
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
