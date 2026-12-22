/**
 * npm run package - prepares dist/Wifora-windows.zip, which runs on a PC without Node.js, and the text of the release.
 * Run it on Windows: the Node.js that runs this script is the one that ends up in the zip.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist')
const FOLDER = join(DIST, 'Wifora')
const INCLUDED = ['Avvia Wifora.bat', 'LICENSE', 'package.json', 'package-lock.json', 'server', 'web']
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/** What CHANGELOG.md says about this version. */
function notes() {
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n')
  const [, text] = changelog.split(`\n## [${version}]`)
  if (!text) throw new Error(`CHANGELOG.md says nothing about ${version}`)
  const own = text
    .slice(text.indexOf('\n'))
    .split(/\n## \[|\n\[[^\]]+\]: /)[0]
    .trim()
  // GitHub shows every new line of a release as a new line: put long sentences back together.
  return own.replace(/(\S)\n +(?=\S)/g, '$1 ')
}

const tag = process.env.GITHUB_REF_NAME
if (tag?.startsWith('v') && tag !== `v${version}`)
  throw new Error(`The tag is ${tag}, but package.json says ${version}`)
if (process.platform !== 'win32') throw new Error('This has to run on Windows')

rmSync(DIST, { recursive: true, force: true })
mkdirSync(join(FOLDER, 'capture'), { recursive: true })
for (const name of INCLUDED) cpSync(join(ROOT, name), join(FOLDER, name), { recursive: true })
cpSync(join(ROOT, 'capture/wifora-capture.exe'), join(FOLDER, 'capture/wifora-capture.exe'))
execFileSync('npm ci --omit=dev --no-audit --no-fund', { cwd: FOLDER, shell: true, stdio: 'inherit' })
rmSync(join(FOLDER, 'package-lock.json'))

mkdirSync(join(FOLDER, 'node'))
cpSync(process.execPath, join(FOLDER, 'node/node.exe'))
const license = join(dirname(process.execPath), 'LICENSE')
if (existsSync(license)) cpSync(license, join(FOLDER, 'node/LICENSE'))
else {
  const response = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`)
  if (!response.ok) throw new Error('The license of Node.js is missing')
  writeFileSync(join(FOLDER, 'node/LICENSE'), await response.text())
}

const tar = join(process.env.SystemRoot, 'System32/tar.exe')
execFileSync(tar, ['-a', '-c', '-f', 'Wifora-windows.zip', 'Wifora'], { cwd: DIST })
writeFileSync(
  join(DIST, 'notes.md'),
  `**Download \`Wifora-windows.zip\`**, extract it and double-click \`Avvia Wifora.bat\`. Nothing else to install.\n
**Scarica \`Wifora-windows.zip\`**, estrailo e fai doppio clic su \`Avvia Wifora.bat\`. Non serve installare altro.\n
${notes()}\n`
)
console.log(`dist/Wifora-windows.zip is ready (Wifora ${version}, Node.js ${process.version})`)
