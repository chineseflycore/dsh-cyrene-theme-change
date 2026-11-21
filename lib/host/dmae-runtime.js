// DMAE 运行时：单例引擎 + 持久化 + 条目适配。
//
// 引擎本身是纯逻辑（dmae.js）；这里只负责：
//  1. 从 <DSH_HOME>/cyrene-dmae.json 恢复状态；
//  2. 把记忆条目适配成 DMAE 条目（keywords / intrinsicValue / permanent / enabled）；
//  3. 把状态写回磁盘。

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { DmaeEngine } from './dmae.js'
import { statePath } from './state.js'

const engine = new DmaeEngine()
let loaded = false

/** 引擎状态文件：和记忆库同目录。 */
export function dmaeStatePath() {
  return join(dirname(statePath()), 'cyrene-dmae.json')
}

/** 恢复一次（幂等）；失败不抛，用空状态继续。 */
export async function ensureDmae() {
  if (loaded) return engine
  loaded = true
  try {
    const raw = await readFile(dmaeStatePath(), 'utf8')
    const parsed = JSON.parse(raw)
    const entries = parsed !== null && typeof parsed === 'object' && typeof parsed.entries === 'object' ? parsed.entries : {}
    for (const [id, state] of Object.entries(entries)) {
      if (state !== null && typeof state === 'object' && Number.isFinite(Number(state.activation))) {
        engine.setState(id, {
          activation: Math.max(0, Number(state.activation)),
          userSilence: Math.max(0, Number(state.userSilence) || 0),
          modelSilence: Math.max(0, Number(state.modelSilence) || 0),
          recentUserHits: Array.isArray(state.recentUserHits) ? state.recentUserHits.filter((turn) => Number.isFinite(turn)) : [],
        })
      }
    }
  } catch {
    // 没有状态文件：从零开始
  }
  return engine
}

/** 写回磁盘（临时文件 + rename 的纪律）。 */
export async function persistDmae() {
  const target = dmaeStatePath()
  const entries = {}
  for (const [id, state] of engine.state) entries[id] = state
  await mkdir(dirname(target), { recursive: true })
  const temp = `${target}.${process.pid}.tmp`
  await writeFile(temp, `${JSON.stringify({ entries }, null, 2)}\n`, 'utf8')
  const { rename } = await import('node:fs/promises')
  await rename(temp, target)
}

/** L2 召回位次 → 内在价值（对齐上游 `L2_INTRINSIC_BY_RANK`）。
 *  排名越靠前 I 越大、衰减越慢；第 5 名之后不进表，走默认公式。 */
export const L2_INTRINSIC_BY_RANK = Object.freeze([36, 8, 8, 1])

/**
 * 记忆条目 → DMAE 条目。
 * 有召回排名时用上游的位次 I 值；否则 intrinsicValue 用情绪强度放大：
 * I = 60 × (1 + 0.5×emotion) —— 这就是「情绪激动的记忆更深刻」。
 */
export function adaptMemoryItem(item, rank) {
  const tags = Array.isArray(item.tags) ? item.tags : []
  const text = String(item.text ?? '')
  const keywords = [...new Set([...tags, ...text.slice(0, 24).split(/[\s，。、；：！？,.!?;:]+/).filter((part) => part.length >= 2)])]
  const emotion = Number.isFinite(Number(item.emotion)) ? Math.min(1, Math.max(0, Number(item.emotion))) : 0
  const ranked = Number.isInteger(rank) && rank >= 0 && rank < L2_INTRINSIC_BY_RANK.length
  return {
    id: item.id,
    keywords,
    intrinsicValue: ranked ? L2_INTRINSIC_BY_RANK[rank] : 60 * (1 + 0.5 * emotion),
    permanent: item.pinned === true,
    enabled: item.status !== 'archived',
  }
}

/** 给还没有 DMAE 状态的条目按 weight 建一个初始状态。 */
function ensureEntryStates(engine, items) {
  for (const item of Array.isArray(items) ? items : []) {
    if (item === null || typeof item !== 'object' || typeof item.id !== 'string') continue
    if (engine.getState(item.id) !== undefined) continue
    const weight = Number.isFinite(Number(item.weight)) ? Number(item.weight) : 0.5
    engine.setState(item.id, {
      activation: Math.max(0, Math.min(100, Math.round(weight * 100))),
      userSilence: 0,
      modelSilence: 0,
      recentUserHits: [],
    })
  }
}

/**
 * 驱动一轮 DMAE：更新激活值并落盘。
 * @param items     全部记忆条目
 * @param userText  本轮用户消息
 * @param modelText 本轮模型回复
 * @param turn      轮次（重复窗口用）
 * @param recallIds 最近一次注入的条目 id（按注入顺序 = 召回排名）
 * @returns 本轮用户命中的 id 集合
 */
export async function observeTurn(items, userText, modelText, turn = 0, recallIds = []) {
  const engine = await ensureDmae()
  const list = Array.isArray(items) ? items : []
  ensureEntryStates(engine, list)
  const rankOf = new Map()
  ;(Array.isArray(recallIds) ? recallIds : [])
    .slice(0, L2_INTRINSIC_BY_RANK.length)
    .forEach((id, index) => rankOf.set(id, index))
  const entries = list.map((item) => adaptMemoryItem(item, rankOf.get(item?.id)))
  const hits = engine.updateActivation(entries, userText, modelText, turn)
  await persistDmae()
  return hits
}

/** 给一组记忆条目算「当前 Active 的 id 集合」（同步，要求 ensureDmae 已跑过）。
 *  没有状态的条目按 weight×100 初始化（至少 30，保证旧记忆一开始可见）。 */
export function activeMemoryIds(items) {
  const list = Array.isArray(items) ? items : []
  for (const item of list) {
    if (item === null || typeof item !== 'object' || typeof item.id !== 'string') continue
    if (engine.getState(item.id) !== undefined) continue
    const weight = Number.isFinite(Number(item.weight)) ? Number(item.weight) : 0.5
    engine.setState(item.id, {
      activation: Math.max(0, Math.min(100, Math.round(weight * 100))),
      userSilence: 0,
      modelSilence: 0,
      recentUserHits: [],
    })
  }
  const entries = list.map(adaptMemoryItem)
  return new Set(engine.getActiveEntries(entries).map((entry) => entry.id))
}

/** 引擎单例（供 index.js 每轮驱动）。 */
export function dmaeEngine() {
  return engine
}

/** 测试用：重置内存状态（不删文件）。 */
export function resetDmae() {
  engine.clear()
  loaded = false
}
