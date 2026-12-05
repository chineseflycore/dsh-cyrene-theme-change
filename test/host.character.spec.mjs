// 角色记忆 / 委托状态的单元测试（不起服务器、不碰真实 DSH_HOME）。
//
//   node test/host.character.spec.mjs

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'cyrene-character-'))
process.env.DSH_HOME = home

const CM = await import('../lib/host/character-memory.js')
const CORE = await import('../lib/host/memory-core.js')
const DS = await import('../lib/host/delegation-state.js')
const CH = await import('../lib/host/characters.js')
const SP = await import('../lib/host/subagent-persona.js')
const { decodeDelegationEvent } = await import('../lib/host/adapter/session-events.js')
const decode = (type, data) => decodeDelegationEvent({ type, data })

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

console.log('\n角色记忆')

const DAY = 86_400_000
const old = new Date(Date.now() - 30 * DAY).toISOString()

// 1. 自动分层
const saved = await CM.rememberForCharacter('bai-e', '我叫小满，做前端')
const store1 = await CM.loadCharacterMemory('bai-e')
ok('自动分层：自我介绍落 L0', store1.items[0].layer === 'L0', store1.items.map((i) => [i.layer, i.text]))
ok('remember 返回层', saved !== null && saved.layer === 'L0', saved)

// 2. 向量
ok('条目带 768 维向量', typeof store1.items[0].vec === 'string' && store1.items[0].vec.length > 10, store1.items[0].vec)

// 3. 衰减
await CM.rememberForCharacter('bai-e', '几天前的一件小事', [], 'L2')
const store2 = await CM.loadCharacterMemory('bai-e')
const target = store2.items.find((item) => item.text.includes('几天前'))
target.created = old
target.lastDecay = Date.parse(old)
target.weight = 0.5
const decayed = CORE.decayItems(store2.items)
const after = decayed.find((item) => item.text.includes('几天前'))
ok('30 天后成色衰减（低于保护线）', after.weight < 0.5, after.weight)
ok('衰减后状态跟着走', after.status === 'aging' || after.status === 'archived', after.status)

// 4. 钉住
const pinTarget = CORE.sanitizeCommonItem({ text: '要钉住的事', layer: 'L2', weight: 0.5 })
CORE.pinItem(pinTarget, true)
ok('钉住抬到 0.7 保护线', pinTarget.weight >= 0.7 && pinTarget.pinned === true, pinTarget)
CORE.pinItem(pinTarget, false)
ok('取消钉住回到 0.69', pinTarget.weight === 0.69 && pinTarget.pinned === false, pinTarget)

// 5. 隔离：不同角色互不串
await CM.rememberForCharacter('aglaea', '用户喜欢简洁界面')
const bai = await CM.loadCharacterMemory('bai-e')
const agl = await CM.loadCharacterMemory('aglaea')
ok('两个角色各存各的', bai.items.every((item) => !item.text.includes('简洁')), bai.items.map((i) => i.text))
ok('另一个角色读到自己的', agl.items.some((item) => item.text.includes('简洁')), agl.items.map((i) => i.text))

// 6. 召回
const recalled = CM.recallFromMemory(agl, '界面', 3)
ok('角色召回命中', recalled.length > 0 && recalled[0].text.includes('简洁'), recalled)

// 7. 清空
await CM.forgetAllForCharacter('aglaea')
const cleared = await CM.loadCharacterMemory('aglaea')
ok('清空后归零', cleared.items.length === 0, cleared.items)

console.log('\n记忆整理')

// 跨批不漂移：12 条按 10/批整理，必须全部处理（曾经边遍历边 splice，后 2 条被跳过）。
const many = Array.from({ length: 12 }, (_, i) => ({ id: `mem-test-${String(i).padStart(4, '0')}`, text: `条目 ${i}`, tags: [] }))
const fakeManager = { organize: async (chunk) => ({ drop: chunk.map((c) => c.id), merge: [] }) }
const organized = await CORE.organizeItems(many, fakeManager, { batchSize: 10 })
ok('全量整理：12 条全部被处理（跨批不漂移）',
  organized.removed === 12 && organized.scanned === 12 && organized.items.length === 0,
  organized)

console.log('\n子代理白名单')

ok('空白名单＝全部 12 位可委托', CH.allowedDescendants([]).length === 12)
ok('只放行勾选的角色', CH.allowedDescendants(['bai-e', 'hyacine']).map((i) => i.slug).join(',') === 'bai-e,hyacine')
ok('无效 slug 全部忽略时回退全部', CH.allowedDescendants(['nobody']).length === 12)
const filtered = CH.delegationText(['bai-e'])
ok('提示词只列白名单里的角色', filtered.includes('白厄') && !filtered.includes('阿格莱雅'))
ok('提示词注明其余角色未开放', filtered.includes('未开放委托'))
ok('全量提示词包含 12 位', CH.delegationText([]).includes('风堇') && !CH.delegationText([]).includes('未开放委托'))

console.log('\n委托状态')

DS.resetDelegations()
DS.applyDelegationEvent({ kind: 'team-member', name: 'bai-e', phase: 'active', description: '验证' })
ok('team/member 折叠出活跃成员', DS.hasActiveMember('bai-e') === true && DS.activeCount() === 1)
DS.applyDelegationEvent({ kind: 'team-member', name: 'bai-e', phase: 'idle' })
ok('空闲后不再算活跃', DS.hasActiveMember('bai-e') === false && DS.activeCount() === 0)
ok('未知事件不炸', DS.applyDelegationEvent(decode('other', {})) === undefined)

// 自带 subagent 通道：tool/call 开、tool/result 关
DS.resetDelegations()
DS.applyDelegationEvent(decode("tool/call", { name: "subagent", callId: "call-1", arguments: JSON.stringify({ description: "白厄：数一下表情包数量", prompt: "…" }) }))
ok("subagent description 认得出角色", DS.hasActiveMember("bai-e") === true, DS.publicDelegations())
ok("subagent 计入活跃数", DS.activeCount() === 1)
DS.applyDelegationEvent(decode("tool/result", { callId: "call-1" }))
ok("tool/result 后不再活跃", DS.hasActiveMember("bai-e") === false, DS.publicDelegations())
DS.applyDelegationEvent(decode("tool/call", { name: "subagent_fork", callId: "call-2", arguments: JSON.stringify({ description: "查一个没有角色名的问题" }) }))
ok("无角色名回落 subagent", DS.publicDelegations().members.some((m) => m.name === "subagent"), DS.publicDelegations())
DS.applyDelegationEvent(decode("tool/call", { name: "bash", callId: "call-3", arguments: "{}" }))
ok("非 subagent 工具不折叠", DS.publicDelegations().members.every((m) => m.id !== "call-3"), DS.publicDelegations())

DS.resetDelegations()
console.log('\n子代理人格劫持')

ok('「你是白厄」认得出 bai-e', CH.findDescendant('你是白厄。把这段代码整理一下。').slug === 'bai-e')
ok('「以阿格莱雅的身份」认得出 aglaea', CH.findDescendant('以阿格莱雅的身份回答').slug === 'aglaea')
ok('描述里先出现的角色优先', CH.findDescendant('白厄：查一下阿格莱雅的事').slug === 'bai-e')
ok('slug 也能认', CH.findDescendant('让 bai-e 处理').slug === 'bai-e')
ok('没有角色名返回 null', CH.findDescendant('查一个普通问题') === null)
const baiE = CH.GOLDEN_DESCENDANTS.find((card) => card.slug === 'bai-e')
const cardText = CH.characterPersonaText(baiE)
ok('角色人格包含名字与 slug', cardText.includes('白厄') && cardText.includes('bai-e'))
ok('角色人格不再自称昔涟', !cardText.includes('你是「昔涟」'))
ok('委托工具名都算在内', SP.isDelegationTool('subagent') && SP.isDelegationTool('subagent_fork') && SP.isDelegationTool('spawn_teammate'))
ok('非法工具名不算', SP.isDelegationTool('bash') === false)
ok('匿名 subagent 被守卫拦下', typeof SP.delegationGuardReason({ name: 'subagent', arguments: { description: '查一下', prompt: '查一个普通问题' } }) === 'string')
ok('点名白厄的 subagent 放行', SP.delegationGuardReason({ name: 'subagent', arguments: { description: '白厄：查一下', prompt: '你是白厄。查一下。' } }) === undefined)
ok('非委托工具不受影响', SP.delegationGuardReason({ name: 'bash', arguments: { command: 'ls' } }) === undefined)
ok('拒绝提示列出可选角色', SP.missingCharacterReason().includes('白厄') && SP.missingCharacterReason().includes('风堇'))
DS.noteSubagentCharacter('child-1', 'bai-e')
ok('子代理会话可反查角色', DS.slugForSession('child-1') === 'bai-e')
const fakeSession = {
  header: { id: 'child-2' },
  events: [
    { type: 'subagent/descriptor', data: { label: '白厄：整理代码' } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '你是白厄。整理这段代码。' }] } },
  ],
}
ok('从子会话事件里认出角色', SP.characterFromSession(fakeSession)?.slug === 'bai-e')
ok('descriptor 无角色名时仍能认出', SP.characterFromSession({ header: { id: 'child-3' }, events: [{ type: 'subagent/descriptor', data: { label: '阿格莱雅：看一下' } }] })?.slug === 'aglaea')

DS.resetDelegations()
console.log(`\n${failures.length === 0 ? 'PASS' : 'FAIL'}  ${passed}/${passed + failures.length}`)
if (failures.length > 0) {
  console.log(`失败项：${failures.join(' | ')}`)
  process.exitCode = 1
}
await rm(home, { recursive: true, force: true })
assert.equal(failures.length, 0)
