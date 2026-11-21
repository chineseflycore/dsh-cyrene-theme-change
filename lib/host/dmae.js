// DMAE（Dynamic Memory Activation Engine）完整移植。
//
// 上游：Cyrene-Agent `src/main/rag/worldbook.ts` + `src/main/memory/l2-dmae-manager.ts`
// 本文档只做纯逻辑，不碰文件/服务；条目状态由调用方（memory-store）注入。
//
// 核心模型：
//   每条记忆一个激活值 activation ∈ [0, maxScore=100]
//   状态：Active（>=30 注入）/ Dormant（0~30 雪藏）/ Archived（<=0 归档）
//   衰减：D = (α·U² + β·M²) / √I     （U=用户沉默轮，M=模型沉默轮，I=内在价值）
//   奖励（用户命中）：Ru = Bu × (1+γ·ln(1+U_old)) × G_sat × G_repeat
//   奖励（模型命中）：Rm = Bm × e^(−λ·U_old)   （clamp 到 [0, D−ε]）
//   唤醒：Archived 被用户命中 → A_init = threshold + wakeBonus

/** 非算法常量（和上游 worldbook-constants.ts 对齐）。 */
export const DMAE_CONSTANTS = {
  /** 终态注入上限：一次最多注入几条 Active。 */
  MAX_ACTIVE: 8,
  /** 条目没写内在价值时的 fallback。 */
  DEFAULT_INTRINSIC_VALUE: 60,
  /** 除零保护：sqrt(0) 会爆。 */
  MIN_INTRINSIC_VALUE: 1,
  /** Rm < D 的不变量保护。 */
  EPSILON: 0.01,
  /** 只有 Archived 复活时才触发 Floor。 */
  FLOOR_TRIGGER_STATE: 'Archived',
}

/** L2 专用参数（与上游 L2_DMAE_PARAMS 一致）。 */
export const L2_DMAE_PARAMS = Object.freeze({
  maxScore: 100,
  promptThreshold: 30,
  userRewardBase: 10,
  wakeGamma: 0.5,
  modelRewardBase: 4,
  wakeLambda: 0.3,
  decayAlpha: 1.0,
  decayBeta: 0.2,
  repeatRho: 0.5,
  satPower: 2,
  repeatWindow: 6,
  wakeBonus: 5,
})

/**
 * 状态派生：<=0 → Archived；>= threshold → Active；之间 → Dormant。
 * 纯函数，和上游 deriveState 逐字一致。
 */
export function deriveState(activation, threshold) {
  if (activation <= 0) return 'Archived'
  if (activation >= threshold) return 'Active'
  return 'Dormant'
}

/** 饱和门：(1 - A/A_max)^p；到顶返回 0。 */
export function gateSaturation(activation, p, aMax) {
  if (activation >= aMax) return 0
  return Math.pow(1 - activation / aMax, p)
}

/** 重复抑制门：1 / (1 + ρ·n_w)。 */
export function gateRepeat(hitCount, rho) {
  return 1 / (1 + rho * hitCount)
}

/** 用户命中奖励（Ru*，上游 DefaultRewardStrategy.userReward）。 */
export function userReward(entry, snap, params, recentHitCount) {
  const base = params.userRewardBase * (1 + params.wakeGamma * Math.log(1 + snap.userSilence))
  const gSat = gateSaturation(snap.activation, params.satPower, params.maxScore)
  const gRep = gateRepeat(recentHitCount, params.repeatRho)
  return base * gSat * gRep
}

/** 模型命中奖励（Rm，上游 DefaultRewardStrategy.modelReward）。 */
export function modelReward(entry, snap, params) {
  return params.modelRewardBase * Math.exp(-params.wakeLambda * snap.userSilence)
}

/** 二次阻力衰减（QuadraticResistanceDecay）。 */
export function decayAmount(entry, snap, params) {
  const I = Math.max(DMAE_CONSTANTS.MIN_INTRINSIC_VALUE, entry.intrinsicValue ?? 0)
  const resistance = 1 / Math.sqrt(I)
  const raw = params.decayAlpha * snap.userSilence * snap.userSilence
    + params.decayBeta * snap.modelSilence * snap.modelSilence
  return raw * resistance
}

/**
 * DMAE 引擎：只维护内存状态（Map），不落盘。
 * 状态结构：{ activation, userSilence, modelSilence, recentUserHits: number[] }
 */
export class DmaeEngine {
  constructor(params = {}) {
    this.params = { ...L2_DMAE_PARAMS, ...params }
    this.state = new Map()
  }

  getParams() {
    return this.params
  }

  initEntry(id) {
    this.state.set(id, { activation: 0, userSilence: 0, modelSilence: 0, recentUserHits: [] })
  }

  initEntries(entries) {
    this.state.clear()
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (entry !== null && typeof entry === 'object' && entry.enabled !== false && entry.permanent !== true) {
        this.initEntry(entry.id)
      }
    }
  }

  removeEntry(id) {
    this.state.delete(id)
  }

  clear() {
    this.state.clear()
  }

  getState(id) {
    return this.state.get(id)
  }

  setState(id, state) {
    this.state.set(id, state)
  }

  /**
   * 主循环（上游 updateActivation 的逐行移植）。
   * @param entries 条目列表（{ id, keywords, intrinsicValue, permanent, enabled }）
   * @param userText 本轮用户消息
   * @param modelText 本轮模型回复
   * @param turn 轮次（用于重复窗口）
   * @returns 本轮用户命中的 id 集合
   */
  updateActivation(entries, userText, modelText, turn = 0) {
    const params = this.params
    const max = params.maxScore
    const threshold = params.promptThreshold
    const user = userText ?? ''
    const model = modelText ?? ''
    const userHitIds = new Set()

    for (const entry of Array.isArray(entries) ? entries : []) {
      if (entry === null || typeof entry !== 'object') continue
      if (entry.enabled === false || entry.permanent === true) continue
      const keywords = Array.isArray(entry.keywords) ? entry.keywords : []
      if (keywords.length === 0) continue

      const userHit = keywords.some((kw) => typeof kw === 'string' && kw !== '' && user.includes(kw))
      const modelHit = keywords.some((kw) => typeof kw === 'string' && kw !== '' && model.includes(kw))
      if (userHit) userHitIds.add(entry.id)

      const st = this.state.get(entry.id)
      if (st === undefined) continue

      const aOld = st.activation
      const usOld = st.userSilence
      const msOld = st.modelSilence
      const oldState = deriveState(aOld, threshold)

      // 未命中的 Archived 条目跳过本轮计算。
      if (oldState === DMAE_CONSTANTS.FLOOR_TRIGGER_STATE && !userHit && !modelHit) continue

      // Wake-Up：Archived 被用户命中 → 直接回到阈值以上。
      let aInit = aOld
      let wokeUp = false
      if (userHit && oldState === DMAE_CONSTANTS.FLOOR_TRIGGER_STATE) {
        aInit = Math.min(max, threshold + params.wakeBonus)
        wokeUp = true
      }

      const usNew = userHit ? 0 : usOld + 1
      const msNew = (userHit || modelHit) ? 0 : msOld + 1

      // 重复窗口：最近 repeatWindow 轮内的用户命中。
      let recentHits = Array.isArray(st.recentUserHits) ? st.recentUserHits : []
      if (userHit) {
        recentHits = [...recentHits, turn].filter((t) => t > turn - params.repeatWindow)
      } else {
        recentHits = recentHits.filter((t) => t > turn - params.repeatWindow)
      }
      const recentHitCount = recentHits.length

      const snap = { activation: aInit, userSilence: usOld, modelSilence: msOld }
      const userR = userHit ? userReward(entry, snap, params, recentHitCount) : 0

      const decay = decayAmount(entry, { userSilence: usNew, modelSilence: msNew }, params)

      let modelR = 0
      if (modelHit && oldState === 'Active') {
        const raw = modelReward(entry, { activation: aOld, userSilence: usOld, modelSilence: msOld }, params)
        modelR = Math.max(0, Math.min(raw, decay - DMAE_CONSTANTS.EPSILON))
      }

      let aNew = aInit + userR + modelR - decay
      aNew = Math.max(0, Math.min(max, aNew))

      st.activation = aNew
      st.userSilence = usNew
      st.modelSilence = msNew
      st.recentUserHits = recentHits
      st.lastReason = { wokeUp, userReward: userR, modelReward: modelR, decay }
    }

    return userHitIds
  }

  /** 返回 activation >= threshold 的条目（降序、最多 MAX_ACTIVE）。 */
  getActiveEntries(entries, threshold) {
    const th = threshold ?? this.params.promptThreshold
    const active = []
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (entry === null || typeof entry !== 'object') continue
      if (entry.enabled === false || entry.permanent === true) continue
      const st = this.state.get(entry.id)
      if (st === undefined) continue
      if (deriveState(st.activation, th) !== 'Active') continue
      active.push({ entry, activation: st.activation })
    }
    active.sort((a, b) => b.activation - a.activation)
    return active.slice(0, DMAE_CONSTANTS.MAX_ACTIVE).map((item) => item.entry)
  }
}
