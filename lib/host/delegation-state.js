// 委托状态折叠：两条通道并进一个只读快照。
//
// 1. agentTeams（team/member 事件）——有名字、phase、provider，信息完整；
// 2. DSH 自带 subagent（tool/call 的 subagent / subagent_fork）——只有 description，
//    但足够回答「谁在干活」；在 agentTeams 被退役的版本（0.2.2-rc.3+）就是它兜底。
//
// 只存内存、不落盘：委托状态是会话内的展示信息，重建页面靠事件重放即可。

import { GOLDEN_DESCENDANTS } from './characters.js'

const MAX_MEMBERS = 20

/** name → { name, description, phase, provider, updatedAt } */
const members = new Map()
/** callId → { name, description, phase, provider, updatedAt } */
const subagents = new Map()
/** 可继续子代理的会话 id → 角色 slug（人格劫持时登记，供记忆工具认人）。 */
const continuableChildren = new Map()

const SLUG_BY_NAME = new Map(GOLDEN_DESCENDANTS.map((card) => [card.name, card.slug]))

/** 从 subagent 的 description 里认人：「白厄：查一下…」→ bai-e。 */
function slugFromDescription(text) {
  if (typeof text !== 'string' || text === '') return null
  for (const [name, slug] of SLUG_BY_NAME) {
    if (text.startsWith(name) || text.includes(`${name}：`) || text.includes(`${name}:`) || text.includes(`你是${name}`)) return slug
  }
  return null
}

/**
 * 核心入口：只收内部事件（由 adapter/session-events.js 解码）。
 *   { kind: 'team-member', name, id, description, phase, provider }
 *   { kind: 'subagent-start', callId, description, prompt }
 *   { kind: 'subagent-end', callId }
 */
export function applyDelegationEvent(decoded) {
  if (decoded === null || typeof decoded !== 'object') return
  const kind = decoded.kind

  if (kind === 'team-member') {
    const name = typeof decoded.name === 'string' ? decoded.name.trim() : ''
    if (name === '') return
    members.set(name, {
      name,
      id: typeof decoded.id === 'string' ? decoded.id : '',
      description: typeof decoded.description === 'string' ? decoded.description : '',
      phase: typeof decoded.phase === 'string' ? decoded.phase : 'unknown',
      provider: typeof decoded.provider === 'string' ? decoded.provider : '',
      updatedAt: Date.now(),
    })
    if (members.size > MAX_MEMBERS) {
      const oldest = [...members.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0]
      members.delete(oldest.name)
    }
    return
  }

  if (kind === 'subagent-start') {
    const callId = typeof decoded.callId === 'string' ? decoded.callId : ''
    if (callId === '') return
    const description = typeof decoded.description === 'string' ? decoded.description : ''
    const prompt = typeof decoded.prompt === 'string' ? decoded.prompt : ''
    const slug = slugFromDescription(description) ?? slugFromDescription(prompt)
    subagents.set(callId, {
      name: slug ?? 'subagent',
      id: callId,
      description,
      phase: 'running',
      provider: 'subagent',
      updatedAt: Date.now(),
    })
    if (subagents.size > MAX_MEMBERS) {
      const oldest = [...subagents.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0]
      subagents.delete(oldest.id)
    }
    return
  }

  if (kind === 'subagent-end') {
    const callId = typeof decoded.callId === 'string' ? decoded.callId : ''
    if (callId === '') return
    const entry = subagents.get(callId)
    if (entry !== undefined) {
      subagents.set(callId, { ...entry, phase: 'done', updatedAt: Date.now() })
    }
  }
}

/** 给面板/路由的只读快照：两条通道合并，最近更新的在前。 */
export function publicDelegations() {
  return {
    members: [...members.values(), ...subagents.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    updatedAt: Date.now(),
  }
}

/**
 * agent/status 折叠：团队只在创建时发 team/member，结束没有事件；
 * 所以用子代理会话自己的 status（running/idle）来更新「在干什么」。
 */
export function noteAgentStatus(sessionId, status) {
  if (typeof sessionId !== 'string' || sessionId === '') return
  for (const [name, member] of members) {
    if (member.id === sessionId) {
      const phase = status === 'running' ? 'running' : status === 'idle' ? 'idle' : member.phase
      if (phase !== member.phase) members.set(name, { ...member, phase, updatedAt: Date.now() })
    }
  }
}

const ACTIVE_PHASES = new Set(['running', 'provisioning', 'active'])

/** 某角色是否还有活跃的委托（两条通道都算）。 */
export function hasActiveMember(slug) {
  for (const member of [...members.values(), ...subagents.values()]) {
    if (member.name === slug && ACTIVE_PHASES.has(member.phase)) return true
  }
  return false
}

/** 当前活跃委托数（两条通道都算）。 */
export function activeCount() {
  let count = 0
  for (const member of [...members.values(), ...subagents.values()]) {
    if (ACTIVE_PHASES.has(member.phase)) count += 1
  }
  return count
}

/**
 * 登记「可继续子代理会话 → 角色」。
 * 子代理的人格由 subagent-persona 劫持成对应角色，这里同步记下映射，
 * 让 cyrene_character_* 只能操作它自己那份记忆。
 */
export function noteSubagentCharacter(sessionId, slug) {
  if (typeof sessionId !== 'string' || sessionId === '') return
  if (typeof slug !== 'string' || slug === '') return
  continuableChildren.set(sessionId, slug)
  if (continuableChildren.size > MAX_MEMBERS) {
    const oldest = continuableChildren.keys().next().value
    if (oldest !== undefined) continuableChildren.delete(oldest)
  }
}

/** 子会话 id → 角色 slug；不是团队成员或已登记的子代理返回 null。 */
export function slugForSession(sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  for (const member of members.values()) {
    if (member.id === sessionId) return member.name
  }
  return continuableChildren.get(sessionId) ?? null
}

/** 新模块实例（重启 / HMR）归位。 */
export function resetDelegations() {
  members.clear()
  subagents.clear()
  continuableChildren.clear()
}
