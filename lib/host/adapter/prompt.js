// systemPrompt 的兼容适配：只做「DSH 版本差异 → 稳定接口」的翻译，不含业务。
//
// 已知差异：人格 section 的键名在不同版本里叫法不同
// （新版 DEPLOYMENT_PERSONA_PREFIX，旧版 DEPLOYMENT_PERSONA）。

/** 按顺序尝试多个 section 键，返回第一个能取到的 order；都取不到返回 null。 */
export function firstSectionOrder(prompt, keys) {
  if (prompt === null || typeof prompt !== 'object') return null
  const list = Array.isArray(keys) ? keys : [keys]
  for (const key of list) {
    try {
      const order = prompt.getSectionOrder(key)
      if (Number.isFinite(order)) return order
    } catch {
      // 键名不存在就换下一个
    }
  }
  return null
}

/** 挂载一段 section；宿主没有 section API 时返回 null（调用方按「没挂上」处理）。 */
export function mountSection(prompt, options) {
  if (prompt === null || typeof prompt !== 'object' || typeof prompt.section !== 'function') return null
  return prompt.section(options)
}
