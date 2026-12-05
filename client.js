/**
 * agent-names — 浏览器半边：在设置左栏新增「称呼」页。
 *
 * 只做三件事：
 *   1. 注册 settings.section 一个自己的页签（id 独占，不碰官方页）。
 *   2. 读/写 Host 的同源 JSON 接口 /api/agent-names。
 *   3. 展示真正注入给模型的那段文本，所见即所得。
 *
 * 样式只用 --dsw-alias-* 主题变量，宿主主题切换时跟着变。
 */

window.__ModuleLoader__.load({
  id: 'dsh-agent-names',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const API = '/api/agent-names'
    const SLOT = 'settings.section'
    /** 设置左栏位置：介于「插件」(15) 与 openwiki(30) 之间。 */
    const ORDER = 25

    const ZH = {
      label: '称呼',
      title: '称呼',
      intro: '设定DeepSeek Harness如何自称以及对你的称呼。在任意会话里说一句「叫我X」或「你叫X」会自动写进这里，之后所有会话沿用；也可以直接改下面的字段。',
      selfLabel: 'DeepSeek Harness 的自称',
      selfHint: '它提到自己时用这个名字',
      selfPlaceholder: '例如：小鲸鱼',
      userLabel: 'DeepSeek Harness 对你的称呼',
      userHint: '它跟你说话时用这个称呼',
      userPlaceholder: '例如：你的名字',
      save: '保存',
      saving: '保存中…',
      saved: '已保存，下一轮回复即生效。',
      reset: '恢复默认',
      previewTitle: '注入给模型的内容',
      previewEmpty: '两项都为空时不注入任何内容。',
      loading: '加载中…',
      loadFailed: '读取当前设置失败：',
      saveFailed: '保存失败：',
      limitNote: '每个称呼最多 {limit} 个字。',
      resetHint: '默认：{self} / {user}',
      scopeNote: '只影响模型的称呼方式，其他设置页与界面不变。',
    }

    const EN = {
      label: 'Names',
      title: 'Agent names',
      intro: 'Set how DeepSeek Harness refers to itself and how it addresses you. Say "call me X" or "call yourself X" in any conversation and it is saved here for every later session; you can also edit the fields directly.',
      selfLabel: 'DeepSeek Harness calls itself',
      selfHint: 'The name it uses when it talks about itself',
      selfPlaceholder: 'e.g. Little Whale',
      userLabel: 'DeepSeek Harness calls you',
      userHint: 'The name it uses when it speaks to you',
      userPlaceholder: 'e.g. your name',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved. The next turn already uses these names.',
      reset: 'Reset to defaults',
      previewTitle: 'What the model receives',
      previewEmpty: 'Nothing is injected while both fields are empty.',
      loading: 'Loading…',
      loadFailed: 'Could not load the current names:',
      saveFailed: 'Could not save:',
      limitNote: 'Each name allows at most {limit} characters.',
      resetHint: 'Defaults: {self} / {user}',
      scopeNote: 'Only the model-facing address changes; no other settings page is modified.',
    }

    const CSS = `
.an-page { display:flex; flex-direction:column; gap:14px; padding:20px 24px 32px; max-width:640px; color:var(--dsw-alias-label-primary); }
.an-title { margin:0; font-size:18px; font-weight:600; }
.an-intro { margin:0; font-size:13px; line-height:1.65; color:var(--dsw-alias-label-secondary); }
.an-field { display:flex; flex-direction:column; gap:6px; }
.an-label { font-size:13px; font-weight:500; }
.an-input { width:100%; box-sizing:border-box; padding:8px 10px; font:inherit; font-size:13px; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; outline:none; }
.an-input:focus { border-color:var(--dsw-alias-brand-primary); }
.an-hint { margin:0; font-size:12px; color:var(--dsw-alias-label-secondary); }
.an-muted { margin:0; font-size:12px; color:var(--dsw-alias-label-secondary); }
.an-actions { display:flex; align-items:center; gap:8px; margin-top:2px; }
.an-button { font:inherit; font-size:13px; padding:7px 14px; border-radius:8px; border:1px solid var(--dsw-alias-border-l1); background:transparent; color:var(--dsw-alias-label-primary); cursor:pointer; }
.an-button:disabled { opacity:.5; cursor:default; }
.an-primary { background:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); }
.an-notice { margin:0; font-size:12px; }
.an-ok { color:var(--dsw-alias-state-success-primary); }
.an-error { color:var(--dsw-alias-state-error-primary); }
.an-preview { font-size:12px; }
.an-preview summary { cursor:pointer; color:var(--dsw-alias-label-secondary); }
.an-pre { margin:8px 0 0; padding:10px 12px; white-space:pre-wrap; word-break:break-word; font-family:inherit; font-size:12px; line-height:1.6; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; color:var(--dsw-alias-label-primary); }
`

    function sniffLocale() {
      try {
        return /^zh/i.test(navigator.language || '') ? 'zh' : 'en'
      } catch {
        return 'en'
      }
    }

    /**
     * 优先走宿主 locale 服务（可随语言切换），失败就退回内置词典按浏览器语言选。
     * t 在调用时解析当前语言，所以组件重渲染一次即可换语言。
     */
    function makeTranslate(ctx) {
      const dicts = { zh: ZH, en: EN }
      let current = sniffLocale
      let bound

      try {
        const locale = ctx.locale
        if (locale && typeof locale.register === 'function' && typeof locale.bind === 'function') {
          locale.register('agent-names', { zh: ZH, en: EN })
          bound = locale.bind('agent-names')
          current = () => {
            try {
              const snapshot = typeof locale.getSnapshot === 'function' ? locale.getSnapshot() : undefined
              const id = snapshot && typeof snapshot.id === 'string' ? snapshot.id : ''
              if (id !== '') return /^zh/i.test(id) ? 'zh' : 'en'
            } catch {
              /* 快照不可用：退回浏览器语言 */
            }
            return sniffLocale()
          }
        }
      } catch (error) {
        console.warn(`[agent-names] locale 服务不可用，退回内置词典: ${error?.message ?? error}`)
      }

      return (key) => {
        let value
        if (typeof bound === 'function') {
          try {
            value = bound(key)
          } catch {
            value = undefined
          }
        }
        if (typeof value !== 'string' || value === '' || value === key) value = dicts[current()][key]
        return typeof value === 'string' && value !== '' ? value : key
      }
    }

    async function requestJson(init) {
      const response = await fetch(API, init)
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`)
      }
      return payload
    }

    function NamesPage(props) {
      const t = props.t
      const [ready, setReady] = React.useState(false)
      const [nameOfSelf, setNameOfSelf] = React.useState('')
      const [nameOfUser, setNameOfUser] = React.useState('')
      const [rendered, setRendered] = React.useState('')
      const [limit, setLimit] = React.useState(24)
      const [defaults, setDefaults] = React.useState({ self: 'DSH', user: '你' })
      const [saving, setSaving] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [, forceRender] = React.useState(0)

      // 语言切换时重渲染：t 在调用时解析，重渲染即可换文案。
      React.useEffect(() => {
        const locale = props.locale
        if (!locale || typeof locale.subscribe !== 'function') return undefined
        let off
        try {
          off = locale.subscribe(() => forceRender((value) => value + 1))
        } catch {
          off = undefined
        }
        return () => {
          try {
            if (typeof off === 'function') off()
          } catch {
            /* 卸载期订阅释放失败不影响界面 */
          }
        }
      }, [])

      React.useEffect(() => {
        let alive = true
        requestJson({ headers: { accept: 'application/json' } })
          .then((payload) => {
            if (!alive) return
            setNameOfSelf(payload.self || '')
            setNameOfUser(payload.user || '')
            setRendered(payload.rendered || '')
            if (typeof payload.limit === 'number') setLimit(payload.limit)
            if (payload.defaults) setDefaults(payload.defaults)
          })
          .catch((error) => {
            if (alive) setNotice({ kind: 'error', text: `${t('loadFailed')} ${error.message}` })
          })
          .finally(() => {
            if (alive) setReady(true)
          })
        return () => {
          alive = false
        }
      }, [])

      const save = React.useCallback(
        async (nextSelf, nextUser) => {
          setSaving(true)
          setNotice(null)
          try {
            const payload = await requestJson({
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({ self: nextSelf, user: nextUser }),
            })
            setNameOfSelf(payload.self || '')
            setNameOfUser(payload.user || '')
            setRendered(payload.rendered || '')
            setNotice({ kind: 'ok', text: t('saved') })
          } catch (error) {
            setNotice({ kind: 'error', text: `${t('saveFailed')} ${error.message}` })
          } finally {
            setSaving(false)
          }
        },
        [t],
      )

      const disabled = !ready || saving
      const field = (id, label, hint, value, placeholder, onChange) =>
        h(
          'div',
          { className: 'an-field', key: id },
          h('label', { className: 'an-label', htmlFor: id }, label),
          h('input', {
            id,
            className: 'an-input',
            type: 'text',
            maxLength: limit,
            value,
            placeholder,
            disabled,
            onChange: (event) => onChange(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter') save(nameOfSelf, nameOfUser)
            },
          }),
          h('p', { className: 'an-hint' }, hint),
        )

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, CSS),
        h(
          'section',
          { className: 'an-page', 'aria-label': t('label') },
          h('h2', { className: 'an-title' }, t('title')),
          h('p', { className: 'an-intro' }, t('intro')),
          ready
            ? null
            : h('p', { className: 'an-muted' }, t('loading')),
          field('an-self', t('selfLabel'), t('selfHint'), nameOfSelf, t('selfPlaceholder'), setNameOfSelf),
          field('an-user', t('userLabel'), t('userHint'), nameOfUser, t('userPlaceholder'), setNameOfUser),
          h(
            'p',
            { className: 'an-muted' },
            `${t('limitNote').replace('{limit}', String(limit))} ${t('resetHint')
              .replace('{self}', defaults.self || '')
              .replace('{user}', defaults.user || '')}`,
          ),
          h(
            'div',
            { className: 'an-actions' },
            h(
              'button',
              {
                className: 'an-button an-primary',
                type: 'button',
                disabled,
                onClick: () => save(nameOfSelf, nameOfUser),
              },
              saving ? t('saving') : t('save'),
            ),
            h(
              'button',
              {
                className: 'an-button',
                type: 'button',
                disabled,
                onClick: () => save(defaults.self, defaults.user),
              },
              t('reset'),
            ),
          ),
          notice === null
            ? null
            : h(
                'p',
                { className: notice.kind === 'error' ? 'an-notice an-error' : 'an-notice an-ok', role: 'status' },
                notice.text,
              ),
          h('p', { className: 'an-muted' }, t('scopeNote')),
          h(
            'details',
            { className: 'an-preview' },
            h('summary', null, t('previewTitle')),
            h('pre', { className: 'an-pre' }, rendered === '' ? t('previewEmpty') : rendered),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = makeTranslate(ctx)
        const locale = ctx.locale
        const Page = () => h(NamesPage, { t, locale })

        ctx.effect(
          () =>
            ctx.slots.inject(SLOT, () =>
              ctx.slots.register(
                {
                  name: SLOT,
                  id: 'agent-names',
                  order: ORDER,
                  // thunk 每次投影重读：切语言后左栏标签跟着变。
                  label: () => t('label'),
                },
                Page,
              ),
            ),
          'agent-names: settings section',
        )
      },
    }
  },
})
