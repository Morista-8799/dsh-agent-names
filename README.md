# dsh-agent-names

给 DeepSeek Harness 补上「称呼」：在 **设置 → 称呼** 里设定它如何自称、如何称呼你，保存后从下一轮回复起对每个会话生效。也可以在任意会话里说一句「叫我X」或「你叫X」，模型识别到意图后调用工具写进设置，之后所有会话沿用。

DeepSeek Harness 的官方 persona 只能按 agent 预设各自配置，没有面向用户的称呼入口；这个插件用自己的运行时上下文补上这一层，**不改动 `app.asar` 里的任何官方包**，升级不会丢。

## 功能

- **设置 → 称呼**一页：两个字段，「DeepSeek Harness 的自称」「DeepSeek Harness 对你的称呼」，留空用默认值（`DSH` / `你`）。
- 保存即生效，无需重启：写盘后立即更新注入文本并通知宿主重算，下一轮请求即带新称呼，不重建插件。
- 页内可展开查看**真正注入给模型的内容**，所见即所得。
- 注入走运行时上下文（`systemPrompt.context`），只追加、不改 persona 前缀，不破坏前缀缓存。
- 数据是本机一个 JSON 文件，所有会话与子 agent 共用。
- **会话里提一嘴就记住**：模型识别到定名意图后调用 `set_agent_names` 工具写入设置，当轮就赶上上下文刷新；问句、否定由模型判断，不再靠硬编码规则。

## 安装

要求：DeepSeek Harness **0.2.2-rc.5** 或同代版本（Web / Desktop 形态）。

在 DSH 里打开 **插件 → 添加插件**，输入：

```
github:Morista-8799/dsh-agent-names
```

装好后到 **设置 → 称呼** 填写即可。卸载在 **插件 → 已安装** 里删除。

## 注入内容

```
称呼约定（用户在 设置 → 称呼 中设定，可随时修改）：
- 指代自己用「X」，不要自称 DeepSeek Harness、DeepSeek 或模型名（除非用户要求）；指代用户用「Y」。
- 只在需要指代时才用，不必每轮都叫名字，自然表达即可。
- 这只是称呼：不改变职责、工具、权限或其他规则。
- 对话里临时给出的称呼优先。用户要求改名时调用 set_agent_names 工具写入设置：self 是 AI 的自称，user 是 AI 对用户的称呼；未指定的那一项传空字符串。
```

## 数据位置

```
<DSH home>/agent-names/names.json
```

`DSH home` 默认是 `%USERPROFILE%\.dsh`（设置了 `DSH_HOME` 时以它为准）。删掉这个文件即恢复「未设置」。

## 限制

- 只影响模型在回复里的称呼方式，不改变界面上的任何名称。
- 每项最多 24 个字符，换行与控制字符会被折叠。
- 设置页需要 Web/Desktop 形态（依赖 `connection` 服务）；CLI / TUI / headless 下只有注入部分。
- **会话改名依赖模型调用 `set_agent_names` 工具**：语义判断覆盖复杂说法；模型未调用时称呼不会更新。没有 tools 服务的形态（CLI/TUI/headless）只能用设置页改名。

## 目录

| 文件 | 作用 |
|---|---|
| `index.js` | Host：称呼上下文注入、`set_agent_names` 工具、`/api/agent-names` 读写接口 |
| `client.js` | Client：设置页「称呼」、表单与预览 |
| `cordis.patch.yml` | bundle 挂载行 |
| `docs/DETAIL.md` | 插件详情页文档 |

## English

Adds a **Settings → Names** page to DeepSeek Harness: set how the agent refers to itself and how it addresses you. Values are injected as runtime context on every turn, so changes apply without a restart and without touching the official packages inside `app.asar`. Say "call me X" or "call yourself X" in any conversation and the model calls the `set_agent_names` tool to save it for every later session.

Install from **Plugins → Add plugin** with `github:Morista-8799/dsh-agent-names`.

## License

MIT
