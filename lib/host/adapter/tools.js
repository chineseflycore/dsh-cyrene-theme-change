// tools 服务的兼容适配：只做「取服务 / 注册 / 守卫」的翻译，不含业务。
//
// 三种形态都可能存在：老宿主没有 tools 服务；服务在但没有 guard（早期版本）；
// guard 在但不是函数。这里统一收敛成「拿到就用，拿不到返回 null」。

/** 取 tools 服务；不存在或形状不对返回 null（不抛）。 */
export function toolsOf(ctx) {
  if (ctx === null || typeof ctx !== 'object' || typeof ctx.get !== 'function') return null
  try {
    const tools = ctx.get('tools')
    if (tools === null || typeof tools !== 'object') return null
    if (typeof tools.register !== 'function') return null
    return tools
  } catch {
    return null
  }
}

/** 注册一个工具；没有 tools 服务时安静跳过。 */
export function registerTool(tools, definition) {
  if (tools === null || tools === undefined || typeof tools.register !== 'function') return null
  return tools.register(definition)
}

/** 注册一个同步守卫；早期宿主没有 guard 时返回 null。 */
export function guardTool(tools, check) {
  if (tools === null || tools === undefined || typeof tools.guard !== 'function') return null
  return tools.guard(check)
}
