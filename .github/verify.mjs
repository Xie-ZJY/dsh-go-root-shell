// 仓库自检：清单一致、包结构、凭据扫描、模块脚本。可带 --verbose。
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const verbose = process.argv.includes('--verbose')
const failures = []
const ok = (text) => { if (verbose) console.log(`ok  ${text}`) }
const bad = (text) => { failures.push(text); console.error(`ERR ${text}`) }

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
if (pkg.name !== 'dsh-go-root-shell') bad('包名不对')
else ok('包名')

const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
if (!patch.includes(`name: ${pkg.name}`)) bad('cordis.patch.yml 的 name 与包名不一致')
else ok('cordis.patch.yml')

if (!pkg.dsh?.bundle?.patch || !existsSync(join(root, pkg.dsh.bundle.patch))) bad('缺少 dsh.bundle.patch 文件')
else ok('dsh.bundle.patch')

if (!pkg.license) bad('缺少 license')
if (!pkg.repository?.url?.startsWith('git+https://github.com/')) bad('repository 不是公开仓库地址')
else ok('repository')

if (!pkg.dshGo || pkg.dshGo.v !== 1) bad('缺少 dshGo 清单')
else ok('dshGo 清单')

for (const file of ['index.js', 'lib/channel.js', 'icon.svg', 'README.md', 'LICENSE']) {
  if (!existsSync(join(root, file))) bad(`缺少 ${file}`)
}

const forbidden = [/[0-9a-f]{48}/, /ghp_[A-Za-z0-9]+/, /sk-[A-Za-z0-9]{16,}/]
const scan = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) { scan(path); continue }
    if (!/\.(m?js|json|ya?ml|md|sh|prop)$/.test(entry.name)) continue
    if (entry.name === 'channel.test.js' || entry.name === 'verify.mjs') continue
    const text = readFileSync(path, 'utf8')
    for (const pattern of forbidden) {
      if (pattern.test(text)) bad(`${path.replace(root + '/', '')} 命中凭据/密钥模式 ${pattern}`)
    }
  }
}
scan(root)
ok('凭据扫描')

const moduleDir = join(root, 'module')
for (const file of readdirSync(moduleDir)) {
  if (!file.endsWith('.sh')) continue
  const text = readFileSync(join(moduleDir, file), 'utf8')
  if (!text.startsWith('#!/system/bin/sh')) bad(`${file} 缺 shell 头`)
}
ok('模块脚本')

if (failures.length) {
  console.error(`\n${failures.length} 项失败`)
  process.exit(1)
}
console.log(`自检通过（${pkg.name}@${pkg.version}）`)
