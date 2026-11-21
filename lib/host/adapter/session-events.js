// DSH 事件 → 内部委托事件的解码层。
//
// 核心（delegation-state）只认这里定义的内部形状；
// DSH 的事件字段（team/member v2、tool/call 的 arguments 字符串等）只在这里出现。
// 以后 DSH 改事件形状，只改这个文件。

/** 内部事件：team-member / subagent-start / subagent-end / null（不关心）。 */
export function decodeDelegationEvent(event) {
  if (event === null || typeof event !== 'object') return null
  const type = event.type
  const data = event.data
  if (data === null || typeof data !== 'object') return null

  if (type === 'team/member') {
    const member = data.member
    if (member === null || typeof member !== 'object') return null
    const name = typeof member.name === 'string' ? member.name.trim() : ''
    if (name === '') return null
    return {
      kind: 'team-member',
      name,
      id: typeof member.id === 'string' ? member.id : '',
      description: typeof member.description === 'string' ? member.description : '',
      phase: typeof member.phase === 'string' ? member.phase : 'unknown',
      provider: typeof member.provider === 'string' ? member.provider : '',
    }
  }

  if (type === 'tool/call') {
    const toolName = typeof data.name === 'string' ? data.name : ''
    if (toolName !== 'subagent' && toolName !== 'subagent_fork') return null
    const callId = typeof data.callId === 'string' ? data.callId : ''
    if (callId === '') return null
    let args = null
    try {
      args = JSON.parse(typeof data.arguments === 'string' ? data.arguments : '{}')
    } catch {
      args = null
    }
    return {
      kind: 'subagent-start',
      callId,
      description: typeof args?.description === 'string' ? args.description.slice(0, 120) : '',
      prompt: typeof args?.prompt === 'string' ? args.prompt.slice(0, 2000) : '',
    }
  }

  if (type === 'tool/result') {
    const callId = typeof data.callId === 'string' ? data.callId : ''
    if (callId === '') return null
    return { kind: 'subagent-end', callId }
  }

  return null
}
