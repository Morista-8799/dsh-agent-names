/**
 * agent-names — 让模型用你设定的名字自称，并这样称呼你。
 *
 * 四条线，各自独立可降级：
 *   1. 模型侧：ctx.systemPrompt.context() 注入一段「称呼约定」运行时上下文。
 *      required 注册 + 内存镜像：写盘即更新文本并通知宿主重算，下一轮请求即带新称呼，
 *      不受 runtime-context 抑制影响；不改 persona 前缀，不破坏前缀缓存。
 *   2. 设置页：connection.fetch.register() 暴露同源 JSON 接口（仅 Web/Desktop 形态）。
 *   3. 数据：<DSH home>/agent-names/names.json，两个字段，原子写。
 *   4. 会话学习：注册 set_agent_names 工具，由模型识别定名意图后调用；
 *      execute() 写回同一个 names.json，当轮更新注入文本，之后全局沿用。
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
const TOOL_NAME = 'set_agent_names'
/** 单个称呼的字符上限：够用，也能挡住把整段提示塞进来的用法。 */
const MAX_NAME_CHARS = 24

const DEFAULTS = { self: 'DSH', user: '你' }

/**
 * 当前注入文本的内存镜像。
 *
 * DSH 的 loop 在每步装配后调用 systemPrompt.refreshContext()，但它只重读
 * **accepted assembly 里仍然存在**的 context：可选 context 一旦被抑制或移除，
 * 就再也不会被重读，表现为「改了 names.json 却没重新注入」。把文本放在这里，
 * 配合 required 注册与写入后的显式通知，保证值一变就被下一轮装配读到。
 */
let currentText = ''
let hostCtx = null

function syncText() {
  const settings = readNames()
  currentText = settings.self === '' && settings.user === '' ? '' : addressText(settings)
  return currentText
}

/** 称呼落盘后通知宿主重算 prompt；通知失败也不影响写盘本身。 */
function notifyChanged() {
  try {
    hostCtx?.emit('system-prompt/change')
  } catch (error) {
    console.warn(`[agent-names] 上下文刷新通知失败: ${error?.message ?? error}`)
  }
}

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
  // 先更新内存镜像再通知，避免通知触发的重读拿到旧值。
  syncText()
  notifyChanged()
}

/** 落盘值 + 默认值，供工具回执使用。 */
function effectiveNames() {
  const settings = readNames()
  return {
    self: settings.self === '' ? DEFAULTS.self : settings.self,
    user: settings.user === '' ? DEFAULTS.user : settings.user,
  }
}

/** 注入文本：只讲称呼，并明确「不改变职责规则」「会话改名走工具」，避免越权暗示。 */
function addressText(settings) {
  const self = settings.self === '' ? DEFAULTS.self : settings.self
  const user = settings.user === '' ? DEFAULTS.user : settings.user
  return [
    '称呼约定（用户在 设置 → 称呼 中设定，可随时修改）：',
    `- 指代自己用「${self}」，不要自称 DeepSeek Harness、DeepSeek 或模型名（除非用户要求）；指代用户用「${user}」。`,
    '- 只在需要指代时才用，不必每轮都叫名字，自然表达即可。',
    '- 这只是称呼：不改变职责、工具、权限或其他规则。',
    `- 对话里临时给出的称呼优先。用户要求改名时调用 ${TOOL_NAME} 工具写入设置：self 是 AI 的自称，user 是 AI 对用户的称呼；未指定的那一项传空字符串。`,
  ].join('\n')
}

/**
 * 会话改名工具：模型判断定名意图后调用，writeNames() 负责落盘与刷新。
 *
 * 直接注册原始定义对象而非 defineTool，以保持零 import；参数校验在这里自己做，
 * 对非字符串、超长、控制字符都按「这一项未指定」处理，不写坏文件。
 */
const toolDefinition = {
  name: TOOL_NAME,
  description:
    '更新称呼设置。当用户明确要求改名或定称呼（如「叫我X」「你叫X」「我是X」「call me X」）时调用。只填用户明确给出的那一项，另一项传空字符串表示保持不变。',
  parameters: {
    type: 'object',
    properties: {
      self: { type: 'string', description: 'AI 以后指代自己时使用的名字；用户未指定就传空字符串' },
      user: { type: 'string', description: 'AI 以后称呼用户时使用的名字；用户未指定就传空字符串' },
    },
    additionalProperties: false,
  },
  output: {
    schema: {
      type: 'object',
      properties: { self: { type: 'string' }, user: { type: 'string' } },
      additionalProperties: false,
    },
    render: (_args, value) => [
      { type: 'text', text: `称呼已更新：自称「${value.self}」，称呼用户「${value.user}」。` },
    ],
  },
  async execute(args) {
    const self = sanitize(args?.self)
    const user = sanitize(args?.user)
    if (self === '' && user === '') return effectiveNames()
    const current = effectiveNames()
    const next = {
      self: self === '' ? current.self : self,
      user: user === '' ? current.user : user,
    }
    writeNames(next)
    console.log(`[agent-names] 工具写入称呼：自称=「${next.self}」 称呼用户=「${next.user}」`)
    return next
  },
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
  hostCtx = ctx
  try {
    syncText()
  } catch (error) {
    console.warn(`[agent-names] 装配称呼上下文失败，已降级为空: ${error?.message ?? error}`)
    currentText = ''
  }

  ctx.effect(
    () =>
      ctx.systemPrompt.context({
        name: CONTEXT_NAME,
        order: CONTEXT_ORDER,
        /**
         * required 有两个作用：
         *   1. 不受 includeRuntimeContext:false / suppressRuntimeContext() 影响；
         *   2. refreshContext() 会重新插入并调用 text，即使它不在 accepted assembly 里
         *      —— 这正是「改了设置却没重新注入」的修复点。
         */
        required: true,
        text: () => currentText,
      }),
    'agent-names.context()',
  )

  // 会话改名走工具调用。tools 是可选服务：软注入，缺它时只保留上下文注入，
  // 不让 CLI / TUI / headless 形态整体不激活。
  ctx.inject(['tools'], (toolsCtx) => {
    const tools = (typeof toolsCtx.get === 'function' ? toolsCtx.get('tools') : undefined) ?? toolsCtx.tools
    if (tools === undefined || typeof tools?.register !== 'function') {
      console.warn('[agent-names] tools 服务缺少 register，会话改名工具不可用')
      return
    }
    toolsCtx.effect(() => tools.register(toolDefinition), 'agent-names.tool()')
  })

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

export { apply, inject, name, addressText }
