// DMAE 引擎单测：公式与上游逐项对照（手算值）。
//
//   node test/host.dmae.spec.mjs

import {
  DMAE_CONSTANTS,
  DmaeEngine,
  L2_DMAE_PARAMS,
  decayAmount,
  deriveState,
  gateRepeat,
  gateSaturation,
  modelReward,
  userReward,
} from '../lib/host/dmae.js'
import { L2_INTRINSIC_BY_RANK, adaptMemoryItem } from '../lib/host/dmae-runtime.js'

let passed = 0
const failures = []
function ok(name, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failures.push(name)
    console.log(`  FAIL ${name} → ${JSON.stringify(detail)}`)
  }
}
const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps

console.log('\n状态机')
ok('<=0 → Archived', deriveState(0, 30) === 'Archived')
ok('0~30 → Dormant', deriveState(15, 30) === 'Dormant')
ok('>=30 → Active', deriveState(30, 30) === 'Active')

console.log('\n门函数')
ok('饱和门到顶为 0', gateSaturation(100, 2, 100) === 0)
ok('饱和门半程 = 0.25', close(gateSaturation(50, 2, 100), 0.25))
ok('重复门 n=0 → 1', close(gateRepeat(0, 0.5), 1))
ok('重复门 n=1 → 1/1.5', close(gateRepeat(1, 0.5), 1 / 1.5))

console.log('\n奖励公式（手算对照）')
const params = L2_DMAE_PARAMS
const entry = { id: 'mem-x', keywords: ['花'], intrinsicValue: 60 }
// userReward：0 分、沉默 0、重复 1 次 → 10 × 1 × 1 × (1/1.5)
ok('userReward 首轮命中',
  close(userReward(entry, { activation: 0, userSilence: 0, modelSilence: 0 }, params, 1), 10 * (1 / 1.5)),
  userReward(entry, { activation: 0, userSilence: 0, modelSilence: 0 }, params, 1))
// 久别增益：沉默 9 轮 → 10 × (1+0.5·ln10)
ok('userReward 久别增益',
  close(userReward(entry, { activation: 0, userSilence: 9, modelSilence: 0 }, params, 0), 10 * (1 + 0.5 * Math.log(10))),
  userReward(entry, { activation: 0, userSilence: 9, modelSilence: 0 }, params, 0))
// modelReward：4 × e^0
ok('modelReward 基准', close(modelReward(entry, { activation: 0, userSilence: 0, modelSilence: 0 }, params), 4))
// 衰减：(1×1 + 0.2×1)/√60
const decay1 = decayAmount(entry, { userSilence: 1, modelSilence: 1 }, params)
ok('衰减公式', close(decay1, 1.2 / Math.sqrt(60)), decay1)

console.log('\n主循环')
const engine = new DmaeEngine()
const entries = [
  { id: 'a', keywords: ['花'], intrinsicValue: 60, permanent: false, enabled: true },
  { id: 'b', keywords: ['旧事'], intrinsicValue: 60, permanent: false, enabled: true },
  { id: 'c', keywords: ['常驻'], intrinsicValue: 60, permanent: true, enabled: true },
]
engine.initEntries(entries)
ok('常驻条目不进 DMAE', engine.getState('c') === undefined)

// 第 0 轮：只说「花」
engine.updateActivation(entries, '今天看到一朵花', '', 0)
const a0 = engine.getState('a').activation
ok('用户命中后涨分', a0 > 0 && a0 < DMAE_CONSTANTS.DEFAULT_INTRINSIC_VALUE, a0)
ok('未命中的 b 不涨', engine.getState('b').activation === 0, engine.getState('b'))

// 连续命中把它顶进 Active
for (let turn = 1; turn <= 10; turn += 1) {
  engine.updateActivation(entries, '花', '', turn)
}
const aActive = engine.getState('a').activation
ok('连续命中进入 Active（>=30）', aActive >= params.promptThreshold, aActive)
ok('getActiveEntries 命中它', engine.getActiveEntries(entries).some((e) => e.id === 'a'), engine.getActiveEntries(entries))

// 沉默衰减：什么都不说，连续 10 轮
for (let turn = 11; turn <= 20; turn += 1) {
  engine.updateActivation(entries, '', '', turn)
}
const aAfter = engine.getState('a').activation
ok('沉默后激活值下降', aAfter < aActive, { before: aActive, after: aAfter })

// 雪藏到 Archived 后再次命中 → Wake-Up 回到阈值以上
const cold = new DmaeEngine()
cold.initEntries(entries)
cold.setState('b', { activation: 0, userSilence: 3, modelSilence: 3, recentUserHits: [] })
cold.updateActivation(entries, '旧事', '', 1)
const bState = cold.getState('b').activation
ok('Archived 被命中 → Wake-Up 回阈值', bState >= params.promptThreshold, bState)

console.log('\n注入上限')
const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, keywords: [`k${i}`], intrinsicValue: 60, permanent: false, enabled: true }))
const cap = new DmaeEngine()
cap.initEntries(many)
for (const e of many) cap.setState(e.id, { activation: 50, userSilence: 0, modelSilence: 0, recentUserHits: [] })
ok('最多注入 MAX_ACTIVE 条', cap.getActiveEntries(many).length === DMAE_CONSTANTS.MAX_ACTIVE, cap.getActiveEntries(many).length)

console.log('\n召回位次 I 值')
ok('位次表与上游一致', JSON.stringify(L2_INTRINSIC_BY_RANK) === JSON.stringify([36, 8, 8, 1]), L2_INTRINSIC_BY_RANK)
ok('第 1 名 → I=36', adaptMemoryItem({ id: 'r0', text: '花' }, 0).intrinsicValue === 36)
ok('第 2 名 → I=8', adaptMemoryItem({ id: 'r1', text: '花' }, 1).intrinsicValue === 8)
ok('第 4 名 → I=1', adaptMemoryItem({ id: 'r3', text: '花' }, 3).intrinsicValue === 1)
ok('无排名走情绪公式（emotion=0 → 60）', adaptMemoryItem({ id: 'n', text: '花' }).intrinsicValue === 60)
ok('无排名且情绪拉满 → 90', adaptMemoryItem({ id: 'n', text: '花', emotion: 1 }).intrinsicValue === 90)
ok('排名 1 比排名 4 衰减慢',
  decayAmount(adaptMemoryItem({ id: 'r0', text: '花' }, 0), { userSilence: 2, modelSilence: 2 }, params)
  < decayAmount(adaptMemoryItem({ id: 'r3', text: '花' }, 3), { userSilence: 2, modelSilence: 2 }, params))

console.log(`\n${failures.length === 0 ? 'PASS' : 'FAIL'}  ${passed}/${passed + failures.length}`)
if (failures.length > 0) {
  console.log(`失败项：${failures.join(' | ')}`)
  process.exitCode = 1
}
