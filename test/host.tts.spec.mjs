// TTS 引擎层自检：配置清洗 + 各引擎请求/响应（fetch 用 mock，不联网）。
import assert from 'node:assert/strict'

const { sanitizeTts, resetState } = await import('../lib/host/state.js')
const { synthesizeTts, ttsCacheKey } = await import('../lib/host/tts.js')

let passed = 0
const failures = []
function ok(name, fn) {
  try {
    fn()
    passed += 1
    console.log('  ok   ' + name)
  } catch (error) {
    failures.push({ name, error })
    console.log('  FAIL ' + name + ': ' + (error?.message ?? error))
  }
}
async function okAsync(name, fn) {
  try {
    await fn()
    passed += 1
    console.log('  ok   ' + name)
  } catch (error) {
    failures.push({ name, error })
    console.log('  FAIL ' + name + ': ' + (error?.message ?? error))
  }
}

console.log('\nTTS 配置清洗')
resetState()
ok('默认关闭', () => assert.equal(sanitizeTts({}).engine, 'off'))
ok('引擎白名单拒绝未知值', () => assert.equal(sanitizeTts({ engine: 'browser' }).engine, 'off'))
ok('语速夹在 0.5–2', () => assert.equal(sanitizeTts({ speed: 9 }).speed, 2))
ok('旧版 rate 迁移为 speed', () => assert.equal(sanitizeTts({ rate: 0.7 }).speed, 0.7))
ok('格式只认 mp3 / wav', () => assert.equal(sanitizeTts({ format: 'ogg' }).format, 'mp3'))
ok('密钥去首尾空格', () => assert.equal(
  sanitizeTts({ engine: 'mossland', mossland: { apiKey: '  k  ' } }).mossland.apiKey,
  'k',
))
ok('缺失分组沿用旧值', () => {
  const next = sanitizeTts({ engine: 'mossland' }, sanitizeTts({ mossland: { voiceId: 'v1' } }))
  assert.equal(next.mossland.voiceId, 'v1')
})
ok('超长字段截断', () => {
  const next = sanitizeTts({ customCloud: { endpointUrl: 'x'.repeat(900) } })
  assert.equal(next.customCloud.endpointUrl.length, 600)
})

console.log('\nTTS 引擎请求')

const mossCfg = sanitizeTts({
  engine: 'mossland',
  format: 'wav',
  mossland: { apiKey: 'mk', voiceId: 'v1', model: 'moss-tts-1.5-flash' },
})
let seen = null
const mossFetch = async (url, init) => {
  seen = { url, init }
  return new Response(Buffer.from('RIFF'), { status: 200, headers: { 'Content-Type': 'audio/wav' } })
}

await okAsync('Mossland 请求与二进制返回', async () => {
  const result = await synthesizeTts(mossCfg, '你好', { fetchImpl: mossFetch })
  assert.equal(seen.url, 'https://api.mosi.cn/v1/audio/speech')
  assert.equal(seen.init.headers.Authorization, 'Bearer mk')
  const body = JSON.parse(seen.init.body)
  assert.equal(body.input, '你好')
  assert.equal(body.voice_id, 'v1')
  assert.equal(body.delivery_method, 'audio')
  assert.equal(result.format, 'wav')
  assert.equal(result.contentType, 'audio/wav')
  assert.equal(result.audio.toString(), 'RIFF')
})

const gptCfg = sanitizeTts({
  engine: 'gptsovits',
  gptsovits: { baseUrl: 'http://127.0.0.1:9880/', refAudioPath: import.meta.filename, promptText: '参考' },
})
await okAsync('GPT-SoVITS 走 /tts 并带参考音频', async () => {
  let request = null
  const impl = async (url, init) => {
    request = { url, init }
    return new Response(Buffer.from('wav'), { status: 200 })
  }
  const result = await synthesizeTts(gptCfg, '正文', { fetchImpl: impl })
  assert.equal(request.url, 'http://127.0.0.1:9880/tts')
  const body = JSON.parse(request.init.body)
  assert.equal(body.ref_audio_path, import.meta.filename)
  assert.equal(body.prompt_text, '参考')
  assert.equal(body.text, '正文')
  assert.equal(result.audio.toString(), 'wav')
})

await okAsync('GPT-SoVITS 缺参考文件时给中文错误', async () => {
  const bad = sanitizeTts({ engine: 'gptsovits', gptsovits: { baseUrl: 'http://x', refAudioPath: 'Z:/nope.wav', promptText: 'p' } })
  await assert.rejects(() => synthesizeTts(bad, '正文'), /参考音频不存在/)
})

const mimoCfg = sanitizeTts({
  engine: 'mimo',
  mimo: { apiKey: 'xk', voiceAudioPath: import.meta.filename, stylePrompt: '温柔' },
})
await okAsync('MiMo 返回 JSON base64 音频', async () => {
  let request = null
  const impl = async (url, init) => {
    request = { url, init }
    return new Response(JSON.stringify({
      choices: [{ message: { audio: { data: Buffer.from('wavdata').toString('base64') } } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const result = await synthesizeTts(mimoCfg, '正文', { fetchImpl: impl })
  assert.equal(request.url, 'https://api.xiaomimimo.com/v1/chat/completions')
  assert.equal(request.init.headers['api-key'], 'xk')
  const body = JSON.parse(request.init.body)
  assert.equal(body.messages[0].content, '温柔')
  assert.equal(body.messages[1].content, '正文')
  assert.match(body.audio.voice, /^data:audio\/mpeg;base64,/)
  assert.equal(result.audio.toString(), 'wavdata')
})

const customCfg = sanitizeTts({
  engine: 'custom-cloud',
  customCloud: { endpointUrl: 'https://tts.example/v1', apiKey: 'ck' },
})
await okAsync('自定义云端支持 JSON base64', async () => {
  const impl = async () => new Response(JSON.stringify({
    audioBase64: Buffer.from('mp3data').toString('base64'),
    format: 'mp3',
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  const result = await synthesizeTts(customCfg, '正文', { fetchImpl: impl })
  assert.equal(result.audio.toString(), 'mp3data')
  assert.equal(result.contentType, 'audio/mpeg')
})

await okAsync('未开启引擎时给中文错误', async () => {
  await assert.rejects(() => synthesizeTts(sanitizeTts({ engine: 'off' }), '正文'), /还没有开启/)
})

ok('缓存键随配置变化', () => {
  const a = ttsCacheKey(mossCfg, '你好')
  const b = ttsCacheKey(sanitizeTts({ engine: 'mossland', mossland: { apiKey: 'other' } }), '你好')
  assert.notEqual(a, b)
  assert.equal(a, ttsCacheKey(mossCfg, '你好'))
})

resetState()
console.log(`\n${failures.length === 0 ? 'PASS' : 'FAIL'}  ${passed}/${passed + failures.length}`)
if (failures.length > 0) process.exitCode = 1
