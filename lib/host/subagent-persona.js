// 子代理人格劫持：新建的可继续子会话必须对应一位黄金裔，而不是匿名 SUB。
//
// 两条线：
//  1. 创建时：用 DSH 的 `subagents.registerContinuableSetup` 拿到 childCtx，
//     在子作用域注册一个与全局同名的 `cyrene:persona` section —— 最近的
//     作用域同名遮蔽全局，所以子会话看到的是角色人格，不是昔涟。
//  2. 运行时：子会话的第一条 user/message（委托 prompt）或 descriptor label
//     里认出角色后，登记 sessionId → slug，让 cyrene_character_* 只认自己。
//
// 没能认人时返回全局人格（fallback），保证子会话不会拿到空人格；
// 未指定角色的 SUB 会在 tools guard 那一层被直接拒绝，不进入这里。

import { GOLDEN_DESCENDANTS, characterPersonaText, findDescendant } from './characters.js'
import { noteSubagentCharacter } from './delegation-state.js'
import { eventText } from './text.js'

/** 与 index.js 的全局人格 section 同名：子作用域同名即遮蔽。 */
const PERSONA_SECTION_NAME = 'cyrene:persona'
/** 与全局人格默认 order 对齐（部署人格前缀 0 + 100）。 */
const PERSONA_ORDER = 100

/** 会话对象 → { length, card }，避免每次组装都扫一遍全部事件。 */
const sessionCache = new WeakMap()

/**
 * 从一条子会话里认人：先看委托 prompt（最权威），再看 descriptor 的 label。
 * 认不出返回 null；同一个会话认出一次后结果会被缓存。
 */
export function characterFromSession(session) {
  if (session === null || typeof session !== 'object') return null
  const cached = sessionCache.get(session)
  if (cached !== undefined && (cached.card !== null || cached.length === session.events?.length)) {
    return cached.card
  }
  const events = Array.isArray(session.events) ? session.events : []
  let card = null
  for (const event of events) {
    if (event?.type !== 'user/message') continue
    const kind = event?.data?.source?.kind
    if (typeof kind === 'string' && kind !== 'user') continue
    card = findDescendant(eventText(event))
    if (card !== null) break
  }
  if (card === null) {
    for (const event of events) {
      if (event?.type !== 'subagent/descriptor') continue
      card = findDescendant(typeof event?.data?.label === 'string' ? event.data.label : '')
      if (card !== null) break
    }
  }
  sessionCache.set(session, { length: events.length, card })
  return card
}

/** 把一次工具调用的参数拼成可读文本，给「必须指定角色」的守卫用。 */
export function subagentCallText(args) {
  if (args === null || typeof args !== 'object') return ''
  const parts = []
  for (const key of ['name', 'description', 'prompt', 'message', 'task']) {
    if (typeof args[key] === 'string') parts.push(args[key])
  }
  return parts.join('\n')
}

/** 守卫拒绝时的提示：直接给出可选角色，模型下一轮就能改正。 */
export function missingCharacterReason() {
  const names = GOLDEN_DESCENDANTS.map((card) => `${card.name}（${card.slug}）`).join('、')
  return '委托必须对应一位黄金裔，不能创建匿名 SUB：请在 description 或 prompt 开头写明「你是<角色名>。」。'
    + `可选角色：${names}。`
}

/** 这个工具名是否属于委托类（需要强制角色）。 */
export function isDelegationTool(name) {
  return name === 'subagent' || name === 'subagent_fork' || name === 'spawn_teammate'
}

/**
 * 委托守卫：所有委托类工具都必须点名一位黄金裔。
 * 返回拒绝理由；不拦截时返回 undefined。
 */
export function delegationGuardReason(exec) {
  if (exec === null || typeof exec !== 'object' || !isDelegationTool(exec.name)) return undefined
  if (findDescendant(subagentCallText(exec.arguments)) !== null) return undefined
  return missingCharacterReason()
}

/**
 * 给一个可继续子代理装上「角色人格 + 记忆归属」。
 * 返回 disposer；childCtx 形状不对时安静跳过（不让插件带崩宿主）。
 */
function installChild(childCtx, fallback) {
  if (childCtx === null || typeof childCtx !== 'object') return () => {}
  const readCard = () => {
    const session = childCtx.agent?.session
    const card = characterFromSession(session)
    if (card !== null) {
      const id = session?.header?.id
      if (typeof id === 'string' && id !== '') noteSubagentCharacter(id, card.slug)
    }
    return card
  }

  let offEvent = null
  if (typeof childCtx.on === 'function') {
    try {
      offEvent = childCtx.on('session/event', (_session, event) => {
        const type = event?.type
        if (type !== 'user/message' && type !== 'subagent/descriptor') return
        readCard()
      })
    } catch {
      offEvent = null
    }
  }

  let offSection = null
  const prompt = childCtx.systemPrompt
  if (prompt !== null && typeof prompt === 'object' && typeof prompt.section === 'function') {
    try {
      offSection = prompt.section({
        name: PERSONA_SECTION_NAME,
        order: PERSONA_ORDER,
        // 组装上下文里的 agent 一定对应当前这个子会话；
        // childCtx.agent 在发布后不保证一直可用，所以优先用上下文。
        text: (context) => {
          const session = context?.agent?.session ?? childCtx.agent?.session
          const card = characterFromSession(session)
          if (card !== null) {
            const id = session?.header?.id
            if (typeof id === 'string' && id !== '') noteSubagentCharacter(id, card.slug)
          }
          // 认不出角色就退回全局人格：宁可还是昔涟，也不能给空人格。
          return card === null ? String(fallback() ?? '') : characterPersonaText(card)
        },
      })
    } catch {
      offSection = null
    }
  }

  return () => {
    if (typeof offSection === 'function') offSection()
    if (typeof offEvent === 'function') offEvent()
    else if (offEvent !== null && typeof offEvent?.dispose === 'function') offEvent.dispose()
  }
}

/**
 * 订阅宿主的 subagents 服务，把每个可继续子代理劫持成对应角色。
 * @param ctx - 插件上下文
 * @param options.fallback - 认不出角色时使用的全局人格正文
 * @returns 是否装上了（宿主没有该能力时为 false，插件其余功能照常）
 */
export function registerSubagentPersona(ctx, options = {}) {
  if (ctx === null || typeof ctx !== 'object') return false
  const fallback = typeof options.fallback === 'function' ? options.fallback : () => ''
  let registered = false
  const install = (service) => {
    if (registered) return true
    if (service === null || typeof service !== 'object') return false
    if (typeof service.registerContinuableSetup !== 'function') return false
    try {
      service.registerContinuableSetup((childCtx) => installChild(childCtx, fallback))
      registered = true
      ctx.logger?.info?.('dsh-cyrene-theme-change: 子代理人格劫持已启用（可继续子会话按角色注入人格）')
      return true
    } catch (error) {
      ctx.logger?.warn?.('子代理人格劫持注册失败（其余功能照常）', error)
      return false
    }
  }
  // 宿主可能已经把 subagents 服务注册好（apply 前加载完），先直接取一次；
  // 没有就监听服务出现；再不行才退回动态 inject（等待依赖）。
  try {
    if (install(ctx.get?.('subagents'))) return true
  } catch { /* 服务未就绪，走后面的兜底 */ }
  try {
    if (install(ctx.subagents)) return true
  } catch { /* 同上 */ }
  if (typeof ctx.on === 'function') {
    ctx.on('internal/service', (name, value) => {
      if (name === 'subagents') install(value)
    })
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['subagents'], (scoped) => {
      install(scoped?.subagents)
    })
  }
  return registered
}
