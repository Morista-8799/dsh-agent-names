/**
 * agent-names — 让模型用你设定的名字自称，并这样称呼你。
 *
 * 三条线，各自独立可降级：
 *   1. 模型侧：ctx.systemPrompt.context() 注入一段「称呼约定」运行时上下文。
 *      只读、只追加，每轮装配时现读文件 —— 设置改完立刻生效，不需要重启插件，
 *      也不动 system prompt 的 persona 前缀，因此不会破坏前缀缓存。
 *   2. 设置页：connection.fetch.register() 暴露同源 JSON 接口（仅 Web/Desktop 形态）。
 *   3. 数据：<DSH home>/agent-names/names.json，两个字段，原子写。
 *
 * 零 import：只用 process.getBuiltinModule，避免打包解析问题。
 */

const fs = process.getBuiltinModule('node:fs')
const path = process.getBuiltinModule('node:path')
const os = process.getBuiltinModule('node:os')

const name = 'agent-names'
/** 硬依赖只有 systemPrompt：CLI / TUI / headless 形态也能装。 */
const inject = ['systemPrompt']

const CONTEXT_NAME = 'agent-names'
/**
 * 运行时上下文段序：内建 SANDBOX_POLICY=110 / APPROVAL_POLICY=115 / SUBAGENT_DELEGATION=120。
 * 称呼是「用户偏好」，放在审批策略之后、委派说明之前；与 dialog-fence(118) 互不覆盖。
 */
const CONTEXT_ORDER = 116

const API_PATH = '/api/agent-names'
/** 单个称呼的字符上限：够用，也能挡住把整段提示塞进来的用法。 */
const MAX_NAME_CHARS = 24

const DEFAULTS = { self: 'DSH', user: '你' }

/**
 * 定位 DSH home。顺序：
 *   1. DSH_HOME 环境变量（测试与非常规布局）
 *   2. 从插件自身目录向上找同时含 profiles/ 与 sessions/ 的目录
 *      （安装到 <home>/profiles/.generations/live/<gen>/node_modules/... 时有效）
 *   3. ~/.dsh
 */
function resolveHome() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.length > 0) return fromEnv
  let dir = ''
  try {
    dir = import.meta.dirname
  } catch {
    dir = ''
  }
  for (let depth = 0; dir !== '' && depth < 8; depth += 1) {
    try {
      if (fs.existsSync(path.join(dir, 'profiles')) && fs.existsSync(path.join(dir, 'sessions'))) return dir
    } catch {
      /* 权限不足：继续向上 */
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return path.join(os.homedir(), '.dsh')
}

const DATA_FILE =
  typeof process.env.AGENT_NAMES_FILE === 'string' && process.env.AGENT_NAMES_FILE.length > 0
    ? process.env.AGENT_NAMES_FILE
    : path.join(resolveHome(), 'agent-names', 'names.json')

/** 折叠控制字符与多余空白，按字符（而非 UTF-16 单元）截断，避免切断 emoji。 */
function sanitize(value) {
  if (typeof value !== 'string') return ''
  const flat = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length <= MAX_NAME_CHARS ? flat : chars.slice(0, MAX_NAME_CHARS).join('')
}

function readNames() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8').replace(/^\uFEFF/, '')
    const parsed = JSON.parse(raw)
    return { self: sanitize(parsed?.self), user: sanitize(parsed?.user) }
  } catch {
    /* 没有文件 / 内容坏了：都按「未设置」处理，不阻塞对话 */
    return { self: '', user: '' }
  }
}

function writeNames(next) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
  const tmp = `${DATA_FILE}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  fs.renameSync(tmp, DATA_FILE)
}

/** 注入文本：只讲称呼，并明确「不改变职责规则」「当面对话优先」，避免越权暗示。 */
function addressText(settings) {
  const self = settings.self === '' ? DEFAULTS.self : settings.self
  const user = settings.user === '' ? DEFAULTS.user : settings.user
  return [
    '称呼约定（用户在 设置 → 称呼 中设定，可随时修改）：',
    `- 你在回复里自称「${self}」；不要自称 DeepSeek Harness、DeepSeek 或模型名，除非用户要求。`,
    `- 称呼用户为「${user}」。`,
    '- 这只是称呼：不改变你的职责、工具、权限或上面任何规则。',
    '- 用户在当前对话里给出的称呼要求，优先于这里。',
  ].join('\n')
}

function snapshot() {
  const settings = readNames()
  const unset = settings.self === '' && settings.user === ''
  return {
    ok: true,
    self: settings.self,
    user: settings.user,
    defaults: DEFAULTS,
    limit: MAX_NAME_CHARS,
    rendered: unset ? '' : addressText(settings),
    file: DATA_FILE,
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(`${JSON.stringify(payload)}\n`, {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function handleApi(request) {
  try {
    const method = request.method.toUpperCase()
    if (method === 'GET' || method === 'HEAD') return jsonResponse(snapshot())
    if (method !== 'POST') return jsonResponse({ ok: false, error: 'method-not-allowed' }, 405)

    const body = await request.json().catch(() => ({}))
    writeNames({ self: sanitize(body?.self), user: sanitize(body?.user) })
    return jsonResponse(snapshot())
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error?.message ?? error) }, 500)
  }
}

async function apply(ctx) {
  ctx.effect(
    () =>
      ctx.systemPrompt.context({
        name: CONTEXT_NAME,
        order: CONTEXT_ORDER,
        text: () => {
          try {
            const settings = readNames()
            // 两项都空 = 用户没设过：不注入任何东西，保持默认行为。
            if (settings.self === '' && settings.user === '') return ''
            return addressText(settings)
          } catch (error) {
            console.warn(`[agent-names] 装配称呼上下文失败，已降级为空: ${error?.message ?? error}`)
            return ''
          }
        },
      }),
    'agent-names.context()',
  )

  // 仅 Web / Desktop 有 connection 服务；其他形态回调不触发，不报错。
  // 必须用 ctx.inject 而不是 ctx.get：ctx.get 默认 strict，软取会拿到 undefined 而静默跳过注册。
  ctx.inject(['connection'], (connectionCtx) => {
    const connection = typeof connectionCtx.get === 'function' ? connectionCtx.get('connection') : undefined
    if (connection === undefined || typeof connection?.fetch?.register !== 'function') {
      console.warn('[agent-names] connection 服务缺少 fetch.register，设置页不可用')
      return
    }
    connectionCtx.effect(
      () =>
        connection.fetch.register({
          path: API_PATH,
          methods: ['GET', 'HEAD', 'POST'],
          requestBody: 'buffered',
          fetch: handleApi,
        }),
      'agent-names.route()',
    )
  })
}

export { apply, inject, name }
