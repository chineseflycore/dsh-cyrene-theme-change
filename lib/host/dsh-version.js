// 探测 DSH 运行时版本（不是客户端版本、不是插件版本）。
//
// 三条路，按可靠性排：
//  1. require.resolve('@deepseek-ai/dsh/package.json')——包解析得到时最准；
//  2. 从 process.argv[1]（dsh 的 bin 路径）向上找 package.json，认 name 为 dsh；
//  3. 都没有就返回 null（探测不到不是错误，调用方降级）。
//
// 注意：本模块只读文件，不依赖任何宿主服务，方便单测。

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const DSH_PACKAGE_NAMES = new Set(['@deepseek-ai/dsh', 'dsh'])

function readManifest(dir) {
  try {
    const manifestPath = join(dir, 'package.json')
    if (!existsSync(manifestPath)) return null
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    return manifest !== null && typeof manifest === 'object' ? manifest : null
  } catch {
    return null
  }
}

/** 从某个入口文件向上找 DSH 的 package.json。 */
function versionFromEntry(entry) {
  if (typeof entry !== 'string' || entry === '') return null
  let dir = dirname(entry)
  for (let depth = 0; depth < 8; depth += 1) {
    const manifest = readManifest(dir)
    if (manifest !== null && DSH_PACKAGE_NAMES.has(manifest.name) && typeof manifest.version === 'string') {
      return manifest.version
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

/** 探测当前 DSH 运行时版本；探测不到返回 null。 */
export function detectDshVersion(options = {}) {
  // 1) 包解析
  try {
    const require = createRequire(import.meta.url)
    const pkgPath = require.resolve('@deepseek-ai/dsh/package.json')
    const manifest = JSON.parse(readFileSync(pkgPath, 'utf8'))
    if (typeof manifest?.version === 'string') return manifest.version
  } catch {
    // 解析不到就继续
  }
  // 2) 从 bin 入口向上找
  const entry = options.entry ?? process.argv[1]
  const fromEntry = versionFromEntry(entry)
  if (fromEntry !== null) return fromEntry
  // 3) 从常见安装路径兜底（Termux / 桌面端）
  const candidates = options.candidates ?? []
  for (const dir of candidates) {
    const manifest = readManifest(dir)
    if (manifest !== null && DSH_PACKAGE_NAMES.has(manifest.name) && typeof manifest.version === 'string') {
      return manifest.version
    }
  }
  return null
}

/** 语义化版本粗比较：返回 -1 / 0 / 1；不合法返回 null。 */
export function compareVersion(a, b) {
  const parse = (value) => {
    const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(value ?? ''))
    return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])]
  }
  const left = parse(a)
  const right = parse(b)
  if (left === null || right === null) return null
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1
  }
  return 0
}
