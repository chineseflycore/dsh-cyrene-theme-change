// 安装「纯文本对话模式」预设到某个 DSH profile。
//
// DSH 0.2.2 起，`$DSH_HOME/.agent-presets/<id>/` 这套旧目录不再被读取；
// 预设改成 Loader 的声明行（`id: preset-<id>` + `name: '@deepseek-ai/dsh-agent-preset'`
// + `config.plugins`），落在 profile 自己的 cordis.patch.yml 里。
//
// 用法：
//   node scripts/install-preset.mjs --dry-run              # 只打印计划
//   node scripts/install-preset.mjs --profile desktop      # 安装到 profiles/desktop
//   node scripts/install-preset.mjs --profile desktop --force   # 覆盖已安装的声明行
//
// 默认 profile 是 web。桌面版 DSH 用 desktop（由 Electron 管理，但 patch 文件可写）。
// 装完重启 DSH，在模式列表里选「纯文本对话模式」。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = join(here, '..', 'preset', 'chat')
const home = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
  ? process.env.DSH_HOME.trim()
  : join(homedir(), '.dsh')

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const force = args.includes('--force')
const profileIndex = args.indexOf('--profile')
const profile = profileIndex === -1 ? 'web' : (args[profileIndex + 1] ?? '').trim()

const MARK_BEGIN = '# >>> cyrene-preset-chat (install-preset.mjs) >>>'
const MARK_END = '# <<< cyrene-preset-chat <<<'

if (profile === '') {
  console.error('--profile 后面要跟 profile 名（例如 desktop / web）')
  process.exit(1)
}

const target = join(home, 'profiles', profile, 'cordis.patch.yml')

/** preset.yml 只用来看展示文本，行式解析就够，不为它引 yaml 依赖。 */
function metaField(text, name) {
  const match = new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(text)
  return match === null ? '' : match[1].trim()
}

function quote(value) {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

function buildBlock() {
  const meta = readFileSync(join(source, 'preset.yml'), 'utf8')
  const plugins = readFileSync(join(source, 'agent.cordis.yml'), 'utf8').replace(/\r\n/g, '\n')
  const indented = plugins
    .split('\n')
    .map((line) => (line === '' ? '' : '          ' + line))
    .join('\n')
    .trimEnd()
  return [
    MARK_BEGIN,
    '- insert:',
    '    - id: preset-chat',
    '      name: "@deepseek-ai/dsh-agent-preset"',
    '      config:',
    '        id: chat',
    `        name: ${quote(metaField(meta, 'name'))}`,
    `        description: ${quote(metaField(meta, 'description'))}`,
    `        order: ${metaField(meta, 'order') || '2'}`,
    '        plugins:',
    indented,
    MARK_END,
    '',
  ].join('\n')
}

const block = buildBlock()
const existing = existsSync(target) ? readFileSync(target, 'utf8') : ''
const begin = existing.indexOf(MARK_BEGIN)
const end = existing.indexOf(MARK_END)

console.log(`源目录: ${source}`)
console.log(`目标:   ${target}`)
console.log(`Profile: ${profile}`)
console.log(`模式:   ${dryRun ? 'dry-run' : force ? 'force' : 'install'}`)

// 已经装了同一份就 no-op；内容不同则要 --force，避免悄悄盖掉用户改过的声明。
if (begin !== -1 && end !== -1) {
  const currentBlock = existing.slice(begin, end + MARK_END.length + 1)
  if (currentBlock.trimEnd() === block.trimEnd()) {
    console.log('\n声明行已是最新，无需改动。')
    process.exit(0)
  }
  if (!force) {
    console.error('\n已有不同版本的「纯文本对话模式」声明行。加 --force 覆盖。')
    process.exit(1)
  }
}

let next
if (begin !== -1 && end !== -1) {
  next = existing.slice(0, begin) + block + existing.slice(end + MARK_END.length + 1)
} else {
  next = (existing === '' ? '' : existing.trimEnd() + '\n\n') + block
}

if (dryRun) {
  console.log(`\n计划：${begin === -1 ? '追加' : '替换'}声明行（plugins ${block.split('\n').length} 行）`)
  console.log('\n[dry-run] 未写入任何文件。')
  process.exit(0)
}

mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, next, 'utf8')
console.log('\n已写入声明行。重启 DSH 后在模式列表里选「纯文本对话模式」。')
