// TTS 引擎层：与上游 Cyrene-Agent 的 src/main/tts 对齐。
//
// 统一出口 synthesizeTts(tts, text)：按 state.tts.engine 调对应服务，
// 返回音频字节。密钥只在宿主进程使用，客户端永远拿不到。
// 支持：Mossland / MiniMax / MiMo / GPT-SoVITS / 自定义云端。
// （上游的 WebSocket 流式 MiniMax 用 HTTP 非流式等价能力替代。）

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'

const TIMEOUT_MS = 120_000
const MOSSLAND_URL = 'https://api.mosi.cn/v1/audio/speech'
const MOSSLAND_MODEL = 'moss-tts-1.5-flash'
const MINIMAX_URL = 'https://api.minimaxi.com/v1/t2a_v2'
const MINIMAX_MODEL = 'speech-02-hd'
const MIMO_URL = 'https://api.xiaomimimo.com/v1/chat/completions'
const MIMO_MODEL = 'mimo-v2.5-tts-voiceclone'

/** 音频格式 → Content-Type。 */
export function contentTypeFor(format) {
  return format === 'wav' ? 'audio/wav' : 'audio/mpeg'
}

/** 缓存键：引擎配置与文本一起哈希；密钥不会以明文出现在键里。 */
export function ttsCacheKey(tts, text) {
  const digest = createHash('sha1')
    .update(String(tts?.engine ?? ''))
    .update('\0')
    .update(JSON.stringify(tts ?? {}))
    .update('\0')
    .update(text)
    .digest('hex')
  return digest
}

function requireText(value, message) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(message)
  return value.trim()
}

async function fetchWithTimeout(fetchImpl, url, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`合成超时（${Math.round(TIMEOUT_MS / 1000)} 秒），检查服务是否在运行`)
    }
    throw new Error(`请求失败：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    clearTimeout(timer)
  }
}

async function failureText(response) {
  try {
    const raw = await response.text()
    return raw.slice(0, 240)
  } catch {
    return ''
  }
}

function audioMimeByPath(filePath) {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.m4a' || ext === '.mp4') return 'audio/mp4'
  if (ext === '.ogg') return 'audio/ogg'
  if (ext === '.flac') return 'audio/flac'
  return 'audio/mpeg'
}

function requireFile(filePath, label) {
  const value = typeof filePath === 'string' ? filePath.trim() : ''
  if (value === '') throw new Error(`还缺${label}的路径`)
  if (!existsSync(value)) throw new Error(`${label}不存在：${value}`)
  return value
}

async function synthesizeMossland(tts, text, fetchImpl) {
  const group = tts.mossland ?? {}
  if (typeof group.apiKey !== 'string' || group.apiKey.trim() === '') throw new Error('先在设置里填 Mossland API Key')
  if (typeof group.voiceId !== 'string' || group.voiceId.trim() === '') throw new Error('先在设置里填 Mossland 的 voice_id')
  const format = tts.format === 'wav' ? 'wav' : 'mp3'
  const response = await fetchWithTimeout(fetchImpl, MOSSLAND_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${group.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: group.model?.trim() || MOSSLAND_MODEL,
      input: text,
      voice_id: group.voiceId.trim(),
      response_format: format,
      delivery_method: 'audio',
    }),
  })
  if (!response.ok) throw new Error(`Mossland 合成失败：${response.status} ${await failureText(response)}`.trim())
  const audio = Buffer.from(await response.arrayBuffer())
  if (audio.length === 0) throw new Error('Mossland 返回了空音频')
  return { audio, format, contentType: contentTypeFor(format) }
}

async function synthesizeMinimax(tts, text, fetchImpl) {
  const group = tts.minimax ?? {}
  if (typeof group.apiKey !== 'string' || group.apiKey.trim() === '') throw new Error('先在设置里填 MiniMax API Key')
  const format = tts.format === 'wav' ? 'wav' : 'mp3'
  const response = await fetchWithTimeout(fetchImpl, MINIMAX_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${group.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: group.model?.trim() || MINIMAX_MODEL,
      text,
      stream: false,
      voice_setting: {
        voice_id: group.voiceId?.trim() || 'female-shaonv',
        speed: tts.speed ?? 1,
      },
      audio_setting: {
        format,
        sample_rate: 32000,
        bitrate: 128000,
        channel: 1,
      },
    }),
  })
  if (!response.ok) throw new Error(`MiniMax 合成失败：${response.status} ${await failureText(response)}`.trim())
  const data = await response.json().catch(() => null)
  const audioHex = data?.data?.audio
  if (typeof audioHex !== 'string' || audioHex.trim() === '') throw new Error('MiniMax 响应缺少音频数据')
  const audio = Buffer.from(audioHex, 'hex')
  if (audio.length === 0) throw new Error('MiniMax 返回了空音频')
  return { audio, format, contentType: contentTypeFor(format) }
}

async function synthesizeMimo(tts, text, fetchImpl) {
  const group = tts.mimo ?? {}
  if (typeof group.apiKey !== 'string' || group.apiKey.trim() === '') throw new Error('先在设置里填 MiMo API Key')
  const voicePath = requireFile(group.voiceAudioPath, 'MiMo 克隆音频')
  const voice = `data:${audioMimeByPath(voicePath)};base64,${readFileSync(voicePath).toString('base64')}`
  const messages = []
  if (typeof group.stylePrompt === 'string' && group.stylePrompt.trim() !== '') {
    messages.push({ role: 'user', content: group.stylePrompt.trim() })
  }
  messages.push({ role: 'assistant', content: text })
  const response = await fetchWithTimeout(fetchImpl, MIMO_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': group.apiKey.trim(),
    },
    body: JSON.stringify({
      model: MIMO_MODEL,
      messages,
      audio: { format: 'wav', voice },
    }),
  })
  if (!response.ok) throw new Error(`MiMo 合成失败：${response.status} ${await failureText(response)}`.trim())
  const data = await response.json().catch(() => null)
  const base64 = data?.choices?.[0]?.message?.audio?.data
  if (typeof base64 !== 'string' || base64.trim() === '') throw new Error('MiMo 响应缺少音频数据')
  const audio = Buffer.from(base64, 'base64')
  if (audio.length === 0) throw new Error('MiMo 返回了空音频')
  return { audio, format: 'wav', contentType: 'audio/wav' }
}

async function synthesizeGptsovits(tts, text, fetchImpl) {
  const group = tts.gptsovits ?? {}
  const baseUrl = typeof group.baseUrl === 'string' ? group.baseUrl.trim() : ''
  if (baseUrl === '') throw new Error('先填 GPT-SoVITS 服务地址')
  const refAudioPath = requireFile(group.refAudioPath, '参考音频')
  const promptText = requireText(group.promptText, '还缺参考音频对应的文本')
  const format = tts.format === 'wav' ? 'wav' : 'mp3'
  const response = await fetchWithTimeout(fetchImpl, baseUrl.replace(/\/+$/, '') + '/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      text_lang: 'zh',
      ref_audio_path: refAudioPath,
      prompt_text: promptText,
      prompt_lang: 'zh',
      speed_factor: tts.speed ?? 1,
      streaming_mode: false,
      media_type: format,
    }),
  })
  if (!response.ok) throw new Error(`GPT-SoVITS 合成失败：${response.status} ${await failureText(response)}`.trim())
  const audio = Buffer.from(await response.arrayBuffer())
  if (audio.length === 0) throw new Error('GPT-SoVITS 返回了空音频')
  return { audio, format, contentType: contentTypeFor(format) }
}

async function synthesizeCustomCloud(tts, text, fetchImpl) {
  const group = tts.customCloud ?? {}
  const endpointUrl = typeof group.endpointUrl === 'string' ? group.endpointUrl.trim() : ''
  if (endpointUrl === '') throw new Error('先填自定义云端 TTS 地址')
  const format = tts.format === 'wav' ? 'wav' : 'mp3'
  const headers = { 'Content-Type': 'application/json' }
  if (typeof group.apiKey === 'string' && group.apiKey.trim() !== '') {
    headers.Authorization = `Bearer ${group.apiKey.trim()}`
  }
  const response = await fetchWithTimeout(fetchImpl, endpointUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text,
      voiceId: group.voiceId?.trim() || undefined,
      speed: tts.speed ?? 1,
      volume: 1,
      format,
    }),
  })
  if (!response.ok) throw new Error(`自定义云端 TTS 失败：${response.status} ${await failureText(response)}`.trim())
  const contentType = response.headers.get('Content-Type') ?? ''
  if (contentType.toLowerCase().includes('application/json')) {
    const data = await response.json().catch(() => null)
    if (typeof data?.audioBase64 !== 'string' || data.audioBase64.trim() === '') {
      throw new Error('自定义云端 TTS 响应缺少 audioBase64')
    }
    const audio = Buffer.from(data.audioBase64, 'base64')
    const resultFormat = data.format === 'wav' ? 'wav' : (data.format === 'mp3' ? 'mp3' : format)
    return { audio, format: resultFormat, contentType: contentTypeFor(resultFormat) }
  }
  const audio = Buffer.from(await response.arrayBuffer())
  if (audio.length === 0) throw new Error('自定义云端 TTS 返回了空音频')
  return { audio, format, contentType: contentTypeFor(format) }
}

/**
 * 按当前设定合成一段语音。
 * @param tts - sanitize 过的 state.tts
 * @param text - 待合成文本
 * @param deps.fetchImpl - 测试注入用
 * @returns {{ audio: Buffer, format: string, contentType: string }}
 */
export async function synthesizeTts(tts, text, deps = {}) {
  const engine = tts?.engine
  if (engine === 'off' || engine === undefined) throw new Error('TTS 还没有开启：先在外观/语音设置里选一个引擎')
  const value = requireText(text, '待合成的文本是空的')
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : globalThis.fetch
  switch (engine) {
    case 'mossland': return synthesizeMossland(tts, value, fetchImpl)
    case 'minimax': return synthesizeMinimax(tts, value, fetchImpl)
    case 'mimo': return synthesizeMimo(tts, value, fetchImpl)
    case 'gptsovits': return synthesizeGptsovits(tts, value, fetchImpl)
    case 'custom-cloud': return synthesizeCustomCloud(tts, value, fetchImpl)
    default: throw new Error(`不认识的 TTS 引擎：${String(engine)}`)
  }
}
