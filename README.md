# dsh-agent-names

给 DeepSeek Harness 补上「称呼」：在 **设置 → 称呼** 里设定它如何自称、如何称呼你，保存后从下一轮回复起对每个会话生效。

DeepSeek Harness 的官方 persona 只能按 agent 预设各自配置，没有面向用户的称呼入口；这个插件用自己的运行时上下文补上这一层，**不改动 `app.asar` 里的任何官方包**，升级不会丢。

## 功能

- **设置 → 称呼**一页：两个字段，「DeepSeek Harness 的自称」「DeepSeek Harness 对你的称呼」，留空用默认值（`DSH` / `你`）。
- 保存即生效，无需重启：注入文本每轮现读，不重建插件。
- 页内可展开查看**真正注入给模型的内容**，所见即所得。
- 注入走运行时上下文（`systemPrompt.context`），只追加、不改 persona 前缀，不破坏前缀缓存。
- 数据是本机一个 JSON 文件，所有会话与子 agent 共用。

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
- 你在回复里自称「X」；不要自称 DeepSeek Harness、DeepSeek 或模型名，除非用户要求。
- 称呼用户为「Y」。
- 这只是称呼：不改变你的职责、工具、权限或上面任何规则。
- 用户在当前对话里给出的称呼要求，优先于这里。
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
- **跨会话不会自动记住你在对话里临时给出的称呼**：设置页里的值是唯一持久来源，对话内的称呼只在本会话内优先生效。

## 目录

| 文件 | 作用 |
|---|---|
| `index.js` | Host：称呼上下文注入、`/api/agent-names` 读写接口 |
| `client.js` | Client：设置页「称呼」、表单与预览 |
| `cordis.patch.yml` | bundle 挂载行 |
| `docs/DETAIL.md` | 插件详情页文档 |

## English

Adds a **Settings → Names** page to DeepSeek Harness: set how the agent refers to itself and how it addresses you. Values are injected as runtime context on every turn, so changes apply without a restart and without touching the official packages inside `app.asar`.

Install from **Plugins → Add plugin** with `github:Morista-8799/dsh-agent-names`.

## License

MIT
