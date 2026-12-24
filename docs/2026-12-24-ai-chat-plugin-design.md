# AI 聊天插件设计（`ai-chat`，首个插件）

> 状态：v0.1（2026-12-24 起，待评审后进入实现）
> 插件 ID：`ai-chat`，插件版本：`0.1.0`，兼容 SDK：`>=0.1.0 <1.0.0`
> 依据：[架构设计](2026-12-23-architecture-design.md) §5–§8 与 [Monorepo、主题与共享组件约定](2026-12-24-monorepo-conventions.md)（冲突时以架构设计为准）。本文只细化首个插件，不改变宿主契约本身；契约缺口单列在 §12。

## 1. 目标与范围

把架构设计 §8 的「AI 聊天插件」落成可实现的插件包设计。管家主体在宿主，`ai-chat` 只是其第一个插件：负责会话、流式回答、附件入口，并把**模型选择**与**思考深度**做成一等公民（用户明确要求）。

范围内（P0，首版实现）：

- 会话管理：新建 / 切换 / 删除会话，标题自动取首条用户消息，本地持久化，重启可恢复；
- 流式聊天：发送、增量渲染、停止生成、失败重试，流式状态落库（`streaming` 未完成消息重启后标记为 `aborted`）；
- **选模型**：网关配置（profile）+ 模型两级选择，列表来自 `ctx.ai.listModels(profileId)`，拉不到时支持手填模型名；
- **选思考深度**：`off | low | medium | high | max` 五档，逐会话保存、逐条消息快照，思考过程（reasoning）可折叠展示；
- 插件设置页：默认 profile / 默认模型 / 默认思考深度 / 清空全部会话。

范围外（后置，见 §11 分期）：附件实际发送、Markdown 渲染、分享接入、向提醒/购物插件发意图、首页卡片的智能摘要。

## 2. 定位与依赖规则

- 插件包位置：`plugins/ai-chat/`（pnpm workspace `plugins/*` 已覆盖）。
- 只依赖 `@family-ai/plugin-sdk`、`@family-ai/shared-ui`、`@family-ai/design-tokens` 与 React / React Native；不得 import 宿主实现（`apps/mobile` 的 `core`/`services`）或任何其他插件（约定 §2）。
- 一切 AI 能力只经 `PluginContext.ai`（`AIServiceContract`）：`getProfiles()`、`listModels(profileId?)`、`streamChat(input, callbacks)`、`testConnection(profileId?)`。插件永远拿不到 API Key，网关密钥只由宿主 `AIService` 从 SecureStore 读取（架构 §6.1）。
- 文件能力只经 `ctx.files`，持久化只经 `ctx.storage`（插件命名空间 KV，自动隔离）；不直接读写 SQLite——现有 SDK 只暴露 `NamespacedStorage`，插件表/SQL 的扩展见 §12。
- 主题只经 `shared-ui` 的 `useTheme()` 读语义 token，不自建 `ThemeProvider`，不硬编码颜色/字号/间距/圆角（约定 §3、§4）。当前 `shared-ui` 只导出主题，尚无 Button/Card 等组件，故插件界面组件全部留在插件内（约定 §5：有业务语义的组件不进共享包，待第二个插件实际复用再沉淀）；`ctx.ui` 的可选组件仅作将来注入，不作为存在性前提。
- 插件零新增三方依赖（P0）：列表用 RN `FlatList`（倒序）、图标用文本符号、Markdown 推迟（§11）。后续若引入 `@shopify/flash-list`、`react-native-markdown-display`、`lucide-react-native` 或状态库（zustand），须在实现变更里说明理由并统一全仓版本（约定 §8）；架构文档 §4 的选型是备选池，不意味着首版全量引入。

## 3. 插件清单（manifest）

```ts
// plugins/ai-chat/src/manifest.tsx
export const aiChatPlugin: FamilyPlugin = {
  manifest: {
    id: 'ai-chat',
    name: 'AI 聊天',
    version: '0.1.0',
    sdkRange: '>=0.1.0 <1.0.0',        // PLUGIN_SDK_VERSION 当前为 0.1.0
    icon: 'message-circle',
    permissions: ['ai.use'],          // P0 只声明这一项，见下
    slots: {
      route: ChatRoute,               // 聊天主页面
      settings: AiChatSettings,       // 插件设置页
      homeCard: AiChatHomeCard,       // 「继续上次对话」卡片，无会话时显示新建入口文案
      quickAction: { id: 'ask', label: '问问管家', icon: 'message-circle' },
      shareTarget: true,              // P2：声明接收分享，宿主接入前不生效
      // 无 backgroundJob
    },
  },
  init(ctx) { setRuntimeCtx(ctx); /* 订阅 ai.ask 意图（P1，见 §9） */ },
  dispose() { clearRuntimeCtx(); },
};
```

权限的阶段性：宿主 `assertManifestAuthorized` 要求 manifest 声明的权限全部已授予才可启用。因此 P0 只声明 `ai.use`，保证只授予 AI 权限即可启用纯文本聊天。P1 附件阶段再加 `files.read`、`files.write`（存量用户重新授权）；将来要发提醒/购物意图时再加 `notify.schedule` / `shopping.manage`。不为未来能力提前声明会挡住启用的权限。

## 4. 页面与交互

| 界面 | 位置 | 内容 |
|---|---|---|
| 聊天页 | `route` 插槽 | 顶栏（会话抽屉入口、标题、模型选择芯片）、消息列表、输入区（思考档位行 + 附件位 + 文本框 + 发送/停止） |
| 会话抽屉 | 聊天页内层（Sheet） | 会话列表（标题、更新时间、当前模型小字）、新建、删除（二次确认）、设置入口 |
| 模型选择 Sheet | 聊天页内层 | 网关配置选择 → 模型搜索/列表/手动输入 → 思考深度五档，草稿态，确认后生效 |
| 设置页 | `settings` 插槽 | 默认配置（profile/模型/思考深度/可选系统提示词）、清空全部会话 |
| 首页卡片 | `homeCard` 插槽 | 最近会话标题与更新时间，点击打开聊天页（`onPress` 由宿主装配器注入，见 §10） |

插槽 props 约定（P0，插件内自定类型，宿主未传时走 `init` 注入的 runtime，见 §10）：

```ts
type RouteSlotProps = { ctx?: PluginContext };
type HomeCardSlotProps = { ctx?: PluginContext; onPress?: () => void };
type SettingsSlotProps = { ctx?: PluginContext };
```

聊天页不做物理路由文件：宿主通用装配按 `pluginId` 取 `route` 组件渲染（架构 §4）。

## 5. 选模型（核心要求）

### 5.1 数据来源与两级选择

模型隶属于网关配置：用户自备 Key 的网关可有多个 profile（LiteLLM / One-API / OpenRouter 等），每个 profile 的模型列表不同。因此选择是两级：**profile → 该 profile 的模型**。

- profile 列表：`ctx.ai.getProfiles()`（只含 `{id, name, baseUrl, apiKeyRef, …}`，无密钥）。插件**不提供新建/编辑 profile 的入口**——`AIServiceContract` 无此能力，配置归宿主设置页；插件在无 profile 时只显示引导文案（「先在宿主设置里配置网关」），发送禁用。
- 模型列表：`ctx.ai.listModels(profileId)`。宿主侧有 5 分钟缓存，插件侧不自建第二份缓存；切换 profile 后以新 `profileId` 重新拉取。列表可能有数百个模型（OpenRouter 类），Sheet 内必须有搜索框，列表用 `FlatList` 虚拟化。
- **显式传 `profileId`**：宿主在未传时默认取第一个 profile。插件有明确选择时必须显式传选中的 `profileId`，避免用户配了多个网关时「默认第一个」与界面显示不一致。
- 拉取失败 / 返回空：Sheet 展示可重试的错误空状态，并开放**手动填写模型名**（文本输入确认，trim 非空校验）。手动值与列表值一视同仁地保存为 `modelId`。

### 5.2 保存粒度与生效时机

三层优先级（新会话创建时把最终值固化到会话上）：

```text
会话级 (ChatSession.profileId / modelId)  >  插件默认 (settings)  >  兜底：第一个 profile 的第一个模型
```

- 插件默认：设置页维护的 `{ profileId?, modelId?, thinkingLevel }`。无任何已选模型时，首次打开 Sheet 拉到列表后默认选中列表第一项，仅作草稿，确认才落盘。
- 会话级：在已有会话里切换模型，只影响**之后发送的消息**，不回溯改历史消息；每条助手消息记录实际使用的 `modelId` 快照（`StreamChatResult.model` 若网关回填则覆盖请求值展示）。
- 流式生成期间切换：允许打开 Sheet 并修改，但提示「下条消息生效」；当前在途请求用发送时快照（宿主请求体在 `buildChatRequest` 时已定型，不受影响）。

### 5.3 失效模型处理

- 会话/默认里存的模型若不在当前 profile 模型列表中（网关下架等）：不静默替换，Sheet 里标记「已不在列表」，发送时仍按存储值尝试（手填模型网关可能接受），被网关拒绝则走 §8 的错误路径并提示重选。
- profile 被删（列表中找不到存的 `profileId`）：Picker 选中态回到第一个可用 profile，模型草稿置空要求重选；已打开的旧会话同样在下一次打开 Sheet 时纠正，发送前做一次存在性校验，校验失败则阻止发送并打开 Sheet。

### 5.4 当前模型展示

聊天页顶栏芯片常驻：`{模型短名} · {思考档位}`，点击开 Sheet。模型名过长只截断展示，不改存值。

## 6. 选思考深度（核心要求）

插件只认 SDK 的统一枚举 `ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max'`，只把它放进 `StreamChatInput.thinkingLevel`；翻译为厂商参数（OpenAI 兼容的 `reasoning_effort`，其中 `max → xhigh`，`off` 不带参数；将来 Anthropic 原生适配器的 thinking budget）是宿主适配层的事（架构 §6.1、代码 `apps/mobile/src/services/ai/thinking.ts`），插件不拼任何厂商字段。

| 档位 | 界面文案 | 说明（Sheet 内展示） | 请求参数（宿主完成） |
|---|---|---|---|
| `off` | 关闭 | 不用推理，响应最快 | 不下发参数 |
| `low` | 低 | 轻量推理 | `reasoning_effort: low` |
| `medium` | 中 | 均衡（**新会话默认档**，见下） | `reasoning_effort: medium` |
| `high` | 高 | 深度推理 | `reasoning_effort: high` |
| `max` | 最高 | 最深推理，耗时和用量最高 | `reasoning_effort: xhigh` |

- 默认值：插件默认 `medium`；新会话从插件默认继承。三层优先级同模型（会话级 > 插件默认 > `medium`）。
- UI 两处入口、一个状态源：① 模型 Sheet 的思考区（五档横排 chips，点选草稿）；② 输入区上方的快捷档位行（单行五档小 chips，直接写会话值、立即生效于下一条）。两者读写同一份会话状态 `session.thinkingLevel`，不存在草稿/生效双份。
- 不支持推理的模型：`ModelInfo` 当前没有能力字段，插件无法预知某模型是否吃 `reasoning_effort`。按架构既定策略「网关不支持时静默忽略」：照常发送，`off` 以外若网关没回 reasoning 流，气泡只显正常回答，元信息行照常显示所选档位；Sheet 文案提示「实际是否推理以模型与网关为准」。是否给 `ModelInfo` 加可选能力字段见 §12，属增量提议，不是 P0 前置。
- 思考过程展示：`reasoning` 增量经 `onReasoning` 回调与 `content` 分开渲染为气泡内可折叠区（文案「思考过程」）。生成中默认展开，完成后默认收起（本地记录用户展开状态，不落库）；`off` 或网关未回 reasoning 时不渲染该区。
- 每条助手消息的气泡元信息显示**快照**：实际模型、思考档位、状态（生成中/失败/已停止）。事后改会话档位不改变历史气泡。

## 7. 发送与流式流程

```ts
// useAiChat.send(text) 伪代码（实现见 src/useAiChat.ts）
session = ensureSession()                      // 无当前会话则按 §5.2 合成已有，标题暂为「新对话」
appendUserMessage({ parts: text })             // 状态 done
appendAssistantMessage({ status: 'streaming', modelSnapshot, thinkingSnapshot })
history = buildHistory(session)                // §8：系统提示 + 最近 N 条，排除 reasoning 与失败/停止消息
result = await ctx.ai.streamChat(
  { profileId, model, thinkingLevel, messages: history, signal },
  { onContent: (d) => appendDelta(d), onReasoning: (d) => appendReasoningDelta(d) },
)
// 宿主已按 ~75ms 节流合并 delta 回调；插件只追加到在途消息并触发渲染
```

- `ctx.ai` 的权限断言在宿主 `PluginContext` 层完成；插件先判 `ctx.hasPermission('ai.use')` 给友好空状态，真正调用仍由宿主兜底拒绝。
- 宿主 `streamChat` 出错时会先调 `onError` 再抛异常：插件以 Promise 的成功/失败为准收尾状态（成功 → `done` 并用 `StreamChatResult` 回填模型/`finishReason`；抛错 → `error`），不要在 `onError` 里再重复置态。
- 停止：发送时创建 `AbortController` 存 ref，输入区按钮在生成中切换为「停止」，`abort()` 后宿主以 `aborted` 抛错，插件把在途消息置 `aborted` 并保留已生成部分（可读、可重试）。
- 重试：失败/已停止的助手气泡带「重试」，复用其上一条用户消息内容重新流式填充同一条气泡（不新增用户消息）；重试用会话当前所选模型/档位，气泡快照随之更新。
- 标题：新会话第一条用户消息落库时，取其首行前 24 字为标题（纯本地规则，不额外调模型）。
- 不可达状态：无 profile / 无模型 / 生成中，发送按钮禁用并给对应文案，不发空请求。

## 8. 上下文拼装

`buildHistory(session)`（纯函数，放 `domain.ts`，可单测）：

```ts
const HISTORY_MAX_MESSAGES = 20;   // 仅计入：设置里的系统提示 + 用户消息 + 状态 done 的助手消息
const HISTORY_MAX_CHARS = 24_000;  // 按文本部分字符计数，从尾部往前取，保尾不保头
```

- 系统提示：设置页可填（默认一句管家语气提示，最终文案实现时定稿），非空才插入首条 `system`；不做会话级系统提示。
- 助手消息只带 `content` 文本入史，`reasoning` 不入史；`error`/`aborted` 的助手消息不入史（其对应的用户消息仍入史，避免重复发问）；`streaming` 中消息自然不在史内。
- 附件入史规则随 P1 定（§11）：无附件时历史是纯文本 `string` content；有附件的轮次改为 `ContentPart[]`。

## 9. 数据模型与存储

插件只经 `ctx.storage`（命名空间 KV，已按插件 ID 隔离）持久化，键名加 `v1:` 前缀便于将来迁移：

```ts
// key: 'v1:settings'
interface AiChatSettings {
  profileId?: string;
  modelId?: string;
  thinkingLevel: ThinkingLevel;   // 默认 'medium'
  systemPrompt?: string;
}

// key: 'v1:sessions:index' —— 会话索引（不含消息体），按 updatedAt 倒序维护顺序
interface ChatSession {
  id: string;
  title: string;
  profileId: string;              // 固化到会话，见 §5.2
  modelId: string;
  thinkingLevel: ThinkingLevel;
  createdAt: number;
  updatedAt: number;
}

// key: `v1:sessions:${sessionId}:messages` —— 整会话消息数组
type MessageStatus = 'streaming' | 'done' | 'error' | 'aborted';
interface ChatStoredMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  text: string;                        // P0 只存文本；P1 的附件另加 parts/attachments 字段（见 §11）
  reasoning?: string;                  // 仅助手消息
  status: MessageStatus;
  modelId?: string;                    // 助手消息快照
  thinkingLevel?: ThinkingLevel;       // 助手消息快照
  finishReason?: string;
  error?: string;                      // status=error 时的错误摘要（不存密钥、不存完整网关体以外的敏感信息）
  createdAt: number;
}
```

写入策略：索引与设置在变更时直接写；消息在流式期间只写内存状态，在助手消息收尾（`done`/`error`/`aborted`）、发送、删除会话、切换会话时整段落库，避免每个 delta 写存储。重启恢复时若发现 `streaming` 消息，置 `aborted` 后落库。P0 数据量小（单会话整存），可接受；存储上限与分页是迁移 SQLite 的触发条件（§12）。

`init` 可选订阅跨插件意图 `ai.ask`（`{ prompt, sessionId? }`，需 `ai.use`）：收到后把 prompt 暂存为待消费项，聊天页打开时若无进行中生成则自动建会话/发问并清除。该项列 P1；P0 先只注册空处理也不强求——意图通路本身已在 SDK 与宿主 `IntentRouter` 就绪。

## 10. 与宿主装配的关系

现状（代码核查结论，实现前须补的宿主侧接线，不属插件包内）：

1. 插槽组件的 props 未在 SDK 定义（`SlotComponent = ComponentType<any>`），宿主注册表也不向下传 `ctx`。P0 的解法是插件内部 runtime：`init(ctx)` 时把 ctx 存入模块级 holder（单实例插件恰好一个），`dispose` 清除；槽组件用插件内 `usePluginCtx(props.ctx)` 优先取 prop、兜底取 holder，取不到则渲染「插件未启用」空状态（不是白屏报错）。这不改 SDK 即可工作；将来 SDK 增加正式的 slot props 时，插件只改这一层适配。
2. 宿主 `App.tsx` 仍是占位外壳，没有 `createHostCore` 接线、没有插件页装配、没有网关 profile 设置页。插件的宿主侧最小接线（独立变更，排在插件包之后或同步）：
   - 以真实平台适配（SecureStore / KV / SQLite / 文件适配器）调用 `createHostCore`；
   - 注册表登记 `aiChatPlugin`、授予 `ai.use`、 `enablePlugin('ai-chat')`（内部会建 ctx 并调 `init`）；
   - 通用插件页：按 id 取 `route` 组件并传入其 `ctx`（由 `hostCore.createContext(manifest)` 创建）后渲染；
   - 设置里的网关配置页（profile 增删与连通测试）——这是模型选择的前置，没有它插件只能显示空状态。
3. 生命周期顺序假设：宿主先 `enable`（`init` 注入 runtime）再挂载槽组件，禁用时先卸载槽组件再 `dispose`。插件代码按此假设写，但兜底空状态覆盖乱序情形。

## 11. 分期

| 期 | 内容 | 备注 |
|---|---|---|
| P0（本设计首版） | manifest（仅 `ai.use`）、聊天页、会话 CRUD 与持久化、选模型（profile+手动）、选思考深度五档、流式/停止/重试、reasoning 折叠、插件设置页、首页卡片（继续上次会话） | 无新三方依赖；目标：`pnpm typecheck` 全绿 + 假 ctx 手工走查发送链路 |
| P1 | 附件：图/文件选取与预览（`ctx.files`）、发送时组 `ContentPart[]`；`ai.ask` 意图消费 | 依赖 §12 的附件数据转换缺口先补宿主能力；manifest 届时加 `files.read`/`files.write` |
| P2 | Markdown 渲染（评估依赖）、长会话虚拟列表优化、分享接入（`shareTarget` 宿主摄入）、气泡上的「设为提醒/加入购物清单」（发意图，届时加相应权限）、首页卡片摘要 | 每项新依赖/新权限单独评审 |

附件（P1）预研结论写在这里避免届时返工：`ctx.files.prepareAttachment` 回的是本地路径/URI 的 `StoredAttachment`，而多数网关的 `image_url.url` 需要 data URL 或可达 URL，`ContentPart` 的 file 分支也需 `file_data`。现有契约没有「读为 data URL」的能力且插件不应绕过 `FileService` 直接读文件系统，因此 P1 第一步是给宿主文件服务加增量能力（例如契约新增 `readAsDataUrl(attachment)`，仍由宿主读私有目录），插件只组消息体；视频类附件无对应 content part 类型，P1 只支持图片与文件。

## 12. 已知缺口与待决（不阻塞 P0）

1. **插槽 props 未进 SDK**：§10 的 runtime 方案可用；长期建议在 `plugin-sdk` 增补类型化的 slot props（给组件传 `ctx` 与导航回调），属增量变更。待评审确认是走 runtime 长期化还是排 SDK 增补。
2. **`ModelInfo` 无能力字段**：只有 `id/ownedBy/created`。是否需要 `supportsVision`/`supportsReasoning`/`contextLength` 等可选字段、由宿主适配层在网关数据可用时回填，留待 P1 附件与模型上限判断时再定；P0 一律按「未知」处理（§6）。
3. **插件无 SQL 契约**：架构 §5.5 设想插件自有表与迁移，但当前 SDK 只有 `NamespacedStorage` KV。P0 用 KV + `v1:` 键；当单会话数据量触顶（实现时以消息数组序列化大小为界）再评估让 SDK 暴露插件级 SQL 契约。
4. **宿主外壳未接线**：§10 所列 `createHostCore` 装配、插件页、profile 设置页是端到端可用的前置，工作量在宿主侧，应在插件 P0 完成后立即排期。
5. **系统提示词默认文案、思考深度默认档（`medium`）** 是否符合家庭场景预期，请评审时确认（§6、§8）。

## 13. 目录结构（`plugins/ai-chat/`）

```text
plugins/ai-chat/
  package.json            # @family-ai/ai-chat 0.1.0，workspace:* 依赖三包，typecheck 脚本对齐其他包
  tsconfig.json           # extends ../../tsconfig.base.json（路径别名已在 base 配置）
  src/
    index.ts              # 导出 aiChatPlugin 与公共类型
    manifest.tsx          # FamilyPlugin 对象与 init/dispose（含 runtime 注入）
    runtime.ts            # ctx holder + usePluginCtx 钩子
    types.ts              # AiChatSettings / ChatSession / ChatStoredMessage / slot props
    domain.ts             # 纯逻辑：buildHistory、标题生成、设置合并、模型失效判断（无 RN 依赖，可单测）
    storage.ts            # 经 ctx.storage 的读写封装（索引/消息/设置）
    useAiChat.ts          # 会话与发送状态机（streamChat、abort、retry）
    components/
      ChatScreen.tsx      # route：顶栏 + 列表 + 输入组合
      SessionDrawer.tsx   # 会话抽屉
      ModelPickerSheet.tsx# profile/模型/思考深度选择（草稿+确认）
      ThinkingPicker.tsx  # 输入区快捷五档行
      Composer.tsx        # 文本输入、发送/停止（附件位 P1 预留）
      MessageBubble.tsx   # 消息气泡（含 reasoning 折叠、状态与快照元信息、重试）
      HomeCard.tsx        # homeCard 插槽
      SettingsScreen.tsx  # settings 插槽
```

## 14. 验收清单（P0）

- [ ] 依赖方向：插件只 import 三个 workspace 包与 RN/React，无宿主、无其他插件 import（约定 §2 自检）。
- [ ] 选模型：无 profile 时发送禁用并有引导；切换 profile 后列表刷新；列表失败可重试且可手填；选择写入会话并持久化，重启恢复；已下架模型有提示不静默替换。
- [ ] 选思考深度：五档可视可选、界面文案与 §6 表一致；新会话默认 `medium`；改档位只影响下一条消息且气泡快照不变；`off` 时无思考区。
- [ ] 发送链路：流式增量可见，停止保留部分回答，失败可重试，reasoning 与正文分区且可折叠；生成中不可重复发送。
- [ ] 持久化：会话/设置/消息重启可恢复；中断未收尾消息恢复为 `aborted`。
- [ ] 安全：代码中无 API Key / SecureStore 访问；权限仅 `ai.use`（P0）；`ctx.hasPermission` 兜底文案齐全。
- [ ] 视觉：只使用语义 token 与 `useTheme()`，无硬编码数值；触控目标 ≥44pt。
- [ ] `pnpm typecheck` 通过（插件包与宿主包）；纯逻辑（`domain.ts`）有可运行的单测或手工用例记录（仓库暂无测试基建，引入与否在实现变更中说明）。

## 15. 实现顺序建议

1. `types.ts` + `domain.ts` + `storage.ts`（纯逻辑层，先行可测）；
2. `runtime.ts` + `useAiChat.ts`（状态机，假 `ctx` 可在单测/展厅里驱动）；
3. `manifest.tsx` 与各组件（界面层）；
4. 插件包 `package.json`/`tsconfig.json` 落盘，`pnpm install` 后跑全仓 `typecheck`；
5. 宿主侧接线（§10 第 2 点）作为紧随其后的独立变更，端到端验证后再宣布 P0 完成。
