# AI 聊天插件设计（`ai-chat`，首个插件）

> 状态：v0.2（2026-12-24 修订：按当前代码逐条核查；待评审后进入实现）
> 插件 ID：`ai-chat`，插件版本：`0.1.0`，兼容 SDK：`>=0.1.0 <1.0.0`
> 依据：[架构设计](2026-12-23-architecture-design.md) §5–§8 与 [Monorepo、主题与共享组件约定](2026-12-24-monorepo-conventions.md)（冲突时以架构设计为准）。本文只细化首个插件，不改变宿主契约本身；契约缺口单列在 §12。
>
> v0.2 核查结论（与代码不一致处以代码为准修订正文）：插件包 `plugins/ai-chat/` **尚不存在**（`plugins/` 为空，§1–§15 仍是待实现设计）；但宿主侧已大部落地——`apps/mobile/src/host/bootstrap.ts` 已接线 `createHostCore` 并以真实适配器启动、自动授予 manifest 声明权限、从 `.env.*` 种子一个默认网关 profile；`App.tsx` 已有通用 `route` 装配器（按 `pluginId` 取插槽、传入 `ctx`、卸载时 `disposeContext()`）与插件列表。仍缺：插件注册（`host/plugins.ts` 空数组）、`settings`/`homeCard`/`quickAction` 装配、网关 profile 管理页、分享摄入。另发现一个宿主生命周期缺陷（route ctx 销毁会注销 `init` 注册的意图处理器，见 §12 第 6 项）。

## 1. 目标与范围

把架构设计 §8 的「AI 聊天插件」落成可实现的插件包设计。管家主体在宿主，`ai-chat` 只是其第一个插件：负责会话、流式回答、附件入口，并把**模型选择**与**思考深度**做成一等公民（用户明确要求）。

范围内（P0，首版实现）：

- 会话管理：新建 / 切换 / 删除会话，标题由 AI 在首轮回复后自动总结（失败回落首行截断），本地持久化，重启可恢复；
- 流式聊天：发送、增量渲染、停止生成、失败重试，流式状态落库（`streaming` 未完成消息重启后标记为 `aborted`）；
- **选模型**：网关配置（profile）+ 模型两级选择，列表来自 `ctx.ai.listModels(profileId)`/`refreshModels(profileId)` 的宿主持久缓存（stale-while-revalidate，无缓存时同步拉取）；
- **选思考深度**：`off | low | medium | high | max` 五档，逐会话保存、逐条消息快照，思考过程（reasoning）可折叠展示；
- 插件设置页：默认 profile / 默认模型 / 默认思考深度 / 清空全部会话。

范围外（后置，见 §11 分期）：附件实际发送、Markdown 渲染、分享接入、向提醒/购物插件发意图、首页卡片的智能摘要。

## 2. 定位与依赖规则

- 插件包位置：`plugins/ai-chat/`（pnpm workspace `plugins/*` 已覆盖）。
- 只依赖 `@family-ai/plugin-sdk`、`@family-ai/shared-ui`、`@family-ai/design-tokens` 与 React / React Native；不得 import 宿主实现（`apps/mobile` 的 `core`/`services`）或任何其他插件（约定 §2）。
- 一切 AI 能力只经 `PluginContext.ai`（`AIServiceContract`）：`getProfiles()`、`listModels(profileId?)`、`refreshModels(profileId?, options?)`、`streamChat(input, callbacks)`、`testConnection(profileId?)`。插件永远拿不到 API Key，网关密钥只由宿主 `AIService` 从 SecureStore 读取（架构 §6.1）。
- 文件能力只经 `ctx.files`，持久化只经 `ctx.storage`（插件命名空间 KV，自动隔离）；不直接读写 SQLite——现有 SDK 只暴露 `NamespacedStorage`，插件表/SQL 的扩展见 §12。
- 主题只经 `shared-ui` 的 `useTheme()` 读语义 token，不自建 `ThemeProvider`，不硬编码颜色/字号/间距/圆角（约定 §3、§4）。当前 `shared-ui` 只导出主题（`ThemeProvider`/`useTheme`，宿主 `App.tsx` 已在根部挂载，默认 `lightTheme`），尚无 Button/Card 等组件，故插件界面组件全部留在插件内（约定 §5：有业务语义的组件不进共享包，待第二个插件实际复用再沉淀）；`ctx.ui` 的可选组件仅作将来注入，不作为存在性前提——现宿主 `bootstrap` 未向 `createHostCore` 传 `sharedUI`，`ctx.ui` 恒为空对象。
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
  init(ctx) { setRuntimeCtx(ctx); /* P1 订阅 ai.ask 意图（见 §9；须先修 §12 第 6 项） */ },
  dispose() { clearRuntimeCtx(); },
};
```

权限的阶段性：宿主 `assertManifestAuthorized`（`apps/mobile/src/core/permissions.ts`）要求 manifest 声明的权限全部已授予才可启用。因此 P0 只声明 `ai.use`，保证只授予 AI 权限即可启用纯文本聊天。P1 附件阶段再加 `files.read`、`files.write`（存量用户重新授权）；将来要发提醒/购物意图时再加 `notify.schedule` / `shopping.manage`。不为未来能力提前声明会挡住启用的权限。现状注记：Phase 1 开发接线（`host/bootstrap.ts` 的 `registerBuiltinPlugins`）会把 manifest 声明的权限**全部自动授予**（无逐项授权 UX，待宿主设置落地），故「只声明 `ai.use`」在当前接线下主要保证最小权限与未来授权 UX 的一致性，而非当下的启用门槛。

## 4. 页面与交互

| 界面 | 位置 | 内容 |
|---|---|---|
| 聊天页 | `route` 插槽 | 顶栏（返回、居中标题 + 模型选择芯片、会话抽屉入口；整块点击开模型 Sheet）、消息列表、输入区（思考档位行 + 附件位 + 文本框 + 发送/停止） |
| 会话抽屉 | 聊天页内层（Sheet） | 会话列表（标题、更新时间、当前模型小字）、新建、删除（二次确认）；不放全局模型设置入口（与宿主 AI 网关入口重复，只保留一份） |
| 模型选择 Sheet | 聊天页内层 | 网关配置选择 → 模型搜索/列表 → 思考深度五档，草稿态，确认后生效 |
| 设置页 | `settings` 插槽 | 默认配置（profile/模型/思考深度/可选系统提示词）、清空全部会话 |
| 首页卡片 | `homeCard` 插槽 | 最近会话标题与更新时间，点击打开聊天页（`onPress` 由宿主装配器注入，见 §10） |

插槽 props 约定（P0，插件内自定类型）：`route` 的 `ctx` 已有宿主装配器传入（`App.tsx` 的 `PluginRouteHost`，见 §10）；`settings`/`homeCard` 的装配器尚未落地，其 props 形状先按同一约定声明，装配器补齐时照此传入，届时删除 runtime 兜底（见 §10「生命周期与 ctx 实例」段）。

```ts
type RouteSlotProps = { ctx?: PluginContext };
type HomeCardSlotProps = { ctx?: PluginContext; onPress?: () => void };
type SettingsSlotProps = { ctx?: PluginContext };
```

聊天页不做物理路由文件：宿主通用装配按 `pluginId` 取 `route` 组件渲染（架构 §4；现 `App.tsx` 以状态切换页面，无 Expo Router 物理路由）。注册表已有 `collectHomeCards()`/`collectQuickActions()` 与 `getSlotComponent(id, 'settings')`，但 `App.tsx` 尚未渲染这些插槽——P0 组件先行建成，宿主装配列入 §10 剩余接线。

## 5. 选模型（核心要求）

### 5.1 数据来源与两级选择

模型隶属于网关配置：用户自备 Key 的网关可有多个 profile（LiteLLM / One-API / OpenRouter 等），每个 profile 的模型列表不同。因此选择是两级：**profile → 该 profile 的模型**。

- profile 列表：`ctx.ai.getProfiles()`（只含 `{id, name, baseUrl, apiKeyRef, …}`，无密钥）。插件**不提供新建/编辑 profile 的入口**——`AIServiceContract` 无此能力（宿主内部 `AIService.createProfile/deleteProfile` 存在但未进契约、也无 UI）。现状：宿主设置页尚不存在，默认 profile 由 `host/bootstrap.ts` 从环境变量种子创建——`EXPO_PUBLIC_AI_API_BASE_URL` / `EXPO_PUBLIC_AI_API_KEY`（`apps/mobile/.env.dev` 等，见 `.env.example`，按 `baseUrl` 去重，key 拷入 SecureStore；属 BYOK 开发便利，正式发布应走宿主设置页录入）。插件在无 profile 时只显示与现状一致的引导文案（「尚未配置 AI 网关：在 `apps/mobile/.env.dev` 填入 `EXPO_PUBLIC_AI_API_BASE_URL` 与 `EXPO_PUBLIC_AI_API_KEY` 后重新打包」，与 `App.tsx` 首页提示同口径），发送禁用；设置页落地后文案再改为指向设置页。另注：`getProfiles()` 按 `name ASC` 排序（`HostRepository.listProfiles`），「第一个 profile」指名称序第一，非创建时间序——插件兜底选择不依赖创建顺序（见 §5.2）。
- 模型列表：`ctx.ai.listModels(profileId)` 读取宿主侧按 profile 持久化的缓存（SQLite，跨重启保留；新鲜期默认 5 分钟）。过期走 stale-while-revalidate：Sheet 先展示旧列表（插件侧不自建第二份缓存，仅保留展示态），同时经 `refreshModels(profileId)` 等待宿主后台刷新结果并替换列表；刷新失败保留旧列表，宿主在 60 秒退避窗口内不重复请求。模型 Sheet 内不提供手动刷新入口；手动刷新只在插件设置页的「默认网关与模型」区（全局默认配置页，家庭页与「我的」页的 AI 网关入口都通向该页，见 §4）。错误态重试以 `refreshModels(profileId, {force:true})` 绕过新鲜期/退避强制拉取。切换 profile 后以新 `profileId` 走同一流程（该 profile 无缓存时才在 Sheet 内等待拉取）。列表可能有数百个模型（OpenRouter 类），Sheet 内必须有搜索框，列表用 `FlatList` 虚拟化。
- **显式传 `profileId`**：宿主在未传时默认取第一个 profile。插件有明确选择时必须显式传选中的 `profileId`，避免用户配了多个网关时「默认第一个」与界面显示不一致。
- 拉取失败 / 返回空：无缓存时 Sheet 展示可重试的错误空状态，点重试以强制刷新重新拉取；已有缓存列表时刷新失败不清空列表，仅提示「刷新失败」并保留重试入口。不提供手动填写模型名（2026-12-25 按用户要求移除），模型只能来自网关列表。

### 5.2 保存粒度与生效时机

三层优先级（新会话创建时把最终值固化到会话上）：

```text
会话级 (ChatSession.profileId / modelId)  >  插件默认 (settings)  >  兜底：名称序第一个 profile 的第一个模型
```

（兜底中的「第一个 profile」即宿主未传 `profileId` 时 `resolveProfile` 取的列表首项，列表按 `name ASC` 排序，见 §5.1；插件显式传 `profileId` 后不依赖此兜底。）

- 插件默认：仅在设置页显式维护的 `{ profileId?, modelId?, thinkingLevel }`（即时保存），聊天内选模型不回写默认。无任何已选模型时，首次打开 Sheet 拉到列表后默认选中列表第一项，仅作草稿；已有会话时确认即落盘到该会话，无会话时仅存内存草稿、首次发送时冻结进新会话。
- 会话级：在已有会话里切换模型只写会话（`ChatSession`），不回写插件默认；只影响**之后发送的消息**，不回溯改历史消息；每条助手消息记录实际使用的 `modelId` 快照（`StreamChatResult.model` 若网关回填则覆盖请求值展示）。
- 流式生成期间切换：允许打开 Sheet 并修改，但提示「下条消息生效」；当前在途请求用发送时快照（宿主请求体在 `buildChatRequest` 时已定型，不受影响）。

### 5.3 失效模型处理

- 会话/默认里存的模型若不在当前 profile 模型列表中（网关下架等）：不静默替换，Sheet 里标记「已不在列表」，发送时仍按存储值尝试，被网关拒绝则走 §7 的错误路径并提示重选。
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
appendUserMessage({ text })                    // 状态 done（P0 纯文本，见 §9）
appendAssistantMessage({ status: 'streaming', modelSnapshot, thinkingSnapshot })
history = buildHistory(session)                // §8：系统提示 + 最近 N 条，排除 reasoning 与失败/停止消息
result = await ctx.ai.streamChat(
  { profileId, model, thinkingLevel, messages: history, signal },
  { onContent: (d) => appendDelta(d), onReasoning: (d) => appendReasoningDelta(d) },
)
// 宿主已按 ~75ms 节流合并 delta 回调；插件只追加到在途消息并触发渲染
```

- `ctx.ai` 的权限断言在宿主 `PluginContext` 层完成（`plugin-context.ts` 每次 `ai.*` 调用先 `assert('ai.use')`）；插件先判 `ctx.hasPermission('ai.use')` 给友好空状态，真正调用仍由宿主兜底拒绝。
- 宿主 `streamChat` 的收尾顺序（`ai-service.ts`）：成功时先调 `onDone(result)` 再 resolve Promise；出错时先调 `onError` 再抛异常。插件以 Promise 的成功/失败为准收尾状态（成功 → `done` 并用 `StreamChatResult` 回填模型/`finishReason`；抛错 → `error`），不要在 `onDone`/`onError` 里再重复置态。
- 停止：发送时创建 `AbortController` 存 ref，输入区按钮在生成中切换为「停止」；`abort()` 后宿主停止读取并以 `code: 'aborted'` 的异常抛错（该错误类型在宿主内部、插件不可见，**不要靠解析错误消息/类型区分**）。插件凭自己持有的 `controller.signal.aborted` 判定：已中止 → 在途消息置 `aborted`，未中止的抛错 → `error`。部分回答只存在于插件经 `onContent`/`onReasoning` 累积的缓冲里（抛错不带回 partial result），须持续累积到在途消息，才能「保留已生成部分」（可读、可重试）。
- 重试：失败/已停止的助手气泡带「重试」，复用其上一条用户消息内容重新流式填充同一条气泡（不新增用户消息）；重试用会话当前所选模型/档位，气泡快照随之更新。
- 标题：新会话先本地取首条用户消息首行前 24 字占位；首轮助手回复完成后异步用同一会话模型（`thinkingLevel: off`、温度 0、15 秒超时）总结 10 字内标题，清洗后替换并落盘（Codex 式后台生成）；失败、超时或会话已被删/改名则保留本地标题，不阻塞聊天。重试首条消息成功时同样触发。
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

现实现注记：`ctx.storage` 由 `NamespacedStorageImpl` 支撑，底层是 MMKV（`createKeyValueAdapter`），键为 `<pluginId>.<key>`、值为 JSON 字符串，`keys()` 按前缀列举。`get` 对损坏的 JSON 会抛 `StorageError`（宿主内部类型）——插件加载会话/设置时对 `get` 包 `try/catch`，失败按空数据降级（并可清掉坏键），不要让单条损坏数据白屏。

`init` 可选订阅跨插件意图 `ai.ask`（`{ prompt, sessionId? }`，需 `ai.use`）：收到后把 prompt 暂存为待消费项，聊天页打开时若无进行中生成则自动建会话/发问并清除。该项列 P1；P0 先只注册空处理也不强求——意图通路本身已在 SDK 与宿主 `IntentRouter` 就绪。**P1 前置（宿主缺陷）**：`IntentRouter` 每意图单处理器，且 `PluginContext.disposeContext()` 按 `pluginId` 注销该插件**全部**意图处理器——route 的 per-mount ctx 卸载时会误杀 `init` ctx 注册的 `ai.ask` 处理器（见 §12 第 6 项）。宿主须修为按 ctx 实例追踪订阅（参照 `NamespacedEvents` 的做法）后，P1 再在 `init` 注册处理器。

## 10. 与宿主装配的关系

现状（v0.2 代码核查结论，`apps/mobile/src/host/`、`App.tsx`、`src/core/`）：

**已落地（无需插件包做任何事）**：

1. `host/bootstrap.ts` 已以真实平台适配（`platform/adapters.ts`：SecureStore / MMKV / SQLite / 文件适配器）调用 `createHostCore`，启动时种子 env 默认 profile（见 §5.1），并对注册插件走「登记 → 自动授予 manifest 全部声明权限 → `enablePlugin`（建 ctx 并调 `init`）」。
2. `App.tsx` 已有通用插件页装配器 `PluginRouteHost`：按 `pluginId` 取 `route` 组件，`host.createContext(manifest)` 创建 ctx 作为 prop 传入，卸载时 `ctx.disposeContext()`；首页插件列表里点插件即进入该页。`route` 的 `ctx` 传递**已就绪**，插件组件以 prop 为准即可。
3. 插槽 props 仍未在 SDK 定义类型（`SlotComponent = ComponentType<any>`，`plugin-types.ts`），运行时靠宿主装配器传 `{ ctx }`、插件内自定 `RouteSlotProps` 等类型（§4）。

**剩余宿主接线（插件落地时同步或紧随，不属插件包内）**：

1. **注册插件**：`host/plugins.ts` 的 `builtinPlugins` 目前为空数组（注释已预告 `ai-chat` 在此登记）。登记动作包含两步：给 `apps/mobile/package.json` 加依赖 `@family-ai/ai-chat: workspace:*`（ESLint 依赖方向规则要求宿主只能按包名 entrypoint 引入插件，禁止相对路径直引插件内部文件），`plugins.ts` 里 `import { aiChatPlugin } from '@family-ai/ai-chat'` 后填入数组。Metro 已 `watchFolders` 覆盖仓库根目录，插件源码（`main: ./src/index.ts` 模式同其他 workspace 包）可直接打包，无需额外配置。
2. **`settings`/`homeCard`/`quickAction` 装配**：注册表已有 `collectHomeCards()`/`collectQuickActions()`/`getSlotComponent(id, 'settings')`，但 `App.tsx` 未渲染。在插件设置页/首页卡片真正可见前，须在宿主补：首页渲染 `collectHomeCards()`（并按插件列表现有模式给 `homeCard` 传 `{ ctx, onPress }`）、设置入口装配 `settings` 插槽（照 `PluginRouteHost` 模式传 ctx）。在此之前 P0 的 `settings`/`homeCard` 组件只编译、不可达，验收口径按 §14（不要求首页可见）。
3. **网关 profile 管理页**：宿主设置里尚无 profile 增删/连通测试 UI（`AIService.createProfile/deleteProfile` 宿主内部已有，未进插件契约）。在此之前 profile 只能由 `.env.*` 种子创建（§5.1），这也是模型选择的数据前置——无 env 配置时插件按 §5.1 引导文案禁用发送。权限逐项授权 UX（插件管理页）同属此页簇，落地前维持 bootstrap 自动授予宣言权限（§3 注记）。
4. **分享摄入**：宿主无任何 `shareTarget` 摄入（`AndroidManifest.xml` 无分享 intent-filter）——P2，见 §11。

**生命周期与 ctx 实例（修正 v0.1 的假设）**：宿主存在**两个 ctx 实例**——`enablePlugin` 时创建的长驻 ctx（传 `init`/`dispose`、后台任务，注册表持有，禁用时才 `disposeContext()`）；`PluginRouteHost` 每次挂载新建的 route ctx（prop 传入，卸载即 `disposeContext()`）。两者包裹同一组服务与命名空间存储，`ai`/`storage`/`hasPermission` 行为一致。插件内 `usePluginCtx` 因此简化为：**route 取 prop `ctx` 为准**（装配器已传且保证存在）；holder 仅作 `settings`/`homeCard` 装配器落地前的兜底（`init` 存、 `dispose` 清，取不到渲染「插件未启用」空状态而非白屏），装配器按 `PluginRouteHost` 模式传 ctx 后删除 holder。顺序假设不变：宿主先 `enable`（`init`）再挂载槽组件，禁用时经注册表 `dispose` 长驻 ctx。注意 route ctx 卸载即销毁，**不要在 route 组件里 `intents.on` 注册长驻处理器**——会随卸载被注销（且现销毁按 `pluginId` 全量注销有误杀 `init` 处理器的问题，§12 第 6 项）。

## 11. 分期

| 期 | 内容 | 备注 |
|---|---|---|
| P0（本设计首版） | manifest（仅 `ai.use`）、聊天页、会话 CRUD 与持久化、选模型（profile+模型列表）、选思考深度五档、流式/停止/重试、reasoning 折叠、插件设置页、首页卡片（继续上次会话） | 无新三方依赖；目标：根目录 `pnpm typecheck`/`lint`/`test`（CI 三件套）全绿，`domain` 纯逻辑单测（vitest 已就绪，见 §13/§14），注册插件后经宿主 route 装配手工走查端到端发送链路（`settings`/`homeCard` 装配未落地前仅编译验证，见 §10） |
| P1 | 附件：图/文件选取与预览（`ctx.files`）、发送时组 `ContentPart[]`；`ai.ask` 意图消费 | 附件依赖 §12 的数据转换缺口先补宿主能力；`ai.ask` 依赖 §12 第 6 项意图销毁修复；manifest 届时加 `files.read`/`files.write` |
| P2 | Markdown 渲染（评估依赖）、长会话虚拟列表优化、分享接入（`shareTarget` 宿主摄入）、气泡上的「设为提醒/加入购物清单」（发意图，届时加相应权限）、首页卡片摘要 | 每项新依赖/新权限单独评审 |

附件（P1）预研结论写在这里避免届时返工（v0.2 已对代码复核）：`FileServiceContract` 只有 `pickImages`/`pickDocument`/`prepareAttachment` 三个方法，`prepareAttachment` 回的是本地路径/URI 的 `StoredAttachment`（host 平台适配里 `uri` 即私有目录文件 URI，`localPath` 同值），而多数网关的 `image_url.url` 需要 data URL 或可达 URL，`ContentPart` 的 file 分支也需 `file_data`。现有契约没有「读为 data URL」的能力且插件不应绕过 `FileService` 直接读文件系统，因此 P1 第一步是给宿主文件服务加增量能力（例如契约新增 `readAsDataUrl(attachment)`，仍由宿主读私有目录），插件只组消息体。宿主侧现已具备：图片压缩（长边 ≤2048、JPEG 0.8，`services/files/preprocess.ts`）、20MB 默认上限、按 SHA-256 去重、原文件落私有目录、SQLite 存元数据（`platform/adapters.ts` 的 `SqlAttachmentStore`）；`AttachmentKind` 含 `video` 且预处理可识别，但无对应 content part 类型，P1 只支持图片与文件。manifest 加 `files.read`/`files.write` 两项权限与契约一一对应（`plugin-context.ts` 对 `pick*` 断言 `files.read`、`prepareAttachment` 断言 `files.write`）。

## 12. 已知缺口与待决（不阻塞 P0）

1. **插槽 props 未进 SDK**：`SlotComponent = ComponentType<any>`，SDK 无类型化 slot props；但宿主 `route` 装配已实际传 `{ ctx }`（§10），缺口收窄为「SDK 类型缺失 + `settings`/`homeCard` 装配未落地」。插件内自定 props 类型（§4）+ holder 兜底（§10）可先行；长期建议在 `plugin-sdk` 增补类型化 slot props（给组件传 `ctx` 与导航回调），属增量变更。待评审确认排期。
2. **`ModelInfo` 无能力字段**：只有 `id/ownedBy/created`（`ai-contract.ts` 与 `AIService.listModels` 均如此）。是否需要 `supportsVision`/`supportsReasoning`/`contextLength` 等可选字段、由宿主适配层在网关数据可用时回填，留待 P1 附件与模型上限判断时再定；P0 一律按「未知」处理（§6）。
3. **插件无 SQL 契约**：架构 §5.5 设想插件自有表与迁移（`host-repository.ts` 注释同此设想），但当前 SDK 只有 `NamespacedStorage` KV（现由 MMKV 支撑，见 §9）。P0 用 KV + `v1:` 键；当单会话数据量触顶（实现时以消息数组序列化大小为界）再评估让 SDK 暴露插件级 SQL 契约。
4. **宿主剩余接线**：`createHostCore` 装配、通用插件页、env 种子 profile、自动授予权限已落地（§10）。剩余：插件注册（`plugins.ts` + mobile 依赖）、`settings`/`homeCard`/`quickAction` 装配、网关 profile 管理页与逐项授权 UX、分享摄入（P2）。其中注册插件是 `route` 端到端可用的最后一步，管理页是正式发布（非 env 种子）的前置，应在插件 P0 后立即排期。
5. **系统提示词默认文案、思考深度默认档（`medium`）** 是否符合家庭场景预期，请评审时确认（§6、§8）。
6. **意图处理器按 owner 全量注销（宿主缺陷）**：`PluginContext.disposeContext()` 调用 `intentRouter.unregisterByOwner(pluginId)`（`plugin-context.ts` / `intent-router.ts`），而 `PluginRouteHost` 为每次挂载新建 route ctx 并在卸载时 `disposeContext()`——会连带注销 `init` 时经长驻 ctx 注册的处理器（如 P1 的 `ai.ask`）。`events` 侧 `NamespacedEvents` 是按 ctx 实例追踪订阅的，`intents` 侧未做同样隔离。修复方向：`ScopedIntents.on` 按 ctx 实例记录并只注销自身订阅（或 route ctx 不调用 `unregisterByOwner` 全量清理）。不阻塞 P0（P0 不注册长驻意图处理器、不依赖 `ctx.ui`/`backgroundJob`），是 P1 `ai.ask` 的前置。

## 13. 目录结构（`plugins/ai-chat/`）

```text
plugins/ai-chat/
  package.json            # @family-ai/ai-chat 0.1.0（private），main/types/exports 指向 ./src/index.ts（同 plugin-sdk 模式）；
                          #   dependencies 三包 workspace:*；peerDependencies 对齐宿主 react ^19 与 react-native（宿主提供，
                          #   不在插件内钉第二套版本，约定 §8）；devDependencies @types/react + typescript（版本同全仓）；
                          #   scripts: typecheck / lint / test，写法照抄 plugin-sdk（test 走根 vitest.config.mts 并限定本包 src）
  tsconfig.json           # extends ../../tsconfig.base.json（仅需 include: ["src"]，同 packages/* 现有写法）
  src/
    index.ts              # 导出 aiChatPlugin 与公共类型
    manifest.tsx          # FamilyPlugin 对象与 init/dispose（含 runtime 注入）
    runtime.ts            # ctx holder + usePluginCtx（route 以 prop ctx 为准，holder 仅兜底，见 §10）
    types.ts              # AiChatSettings / ChatSession / ChatStoredMessage / slot props
    domain.ts             # 纯逻辑：buildHistory、标题生成、设置合并、模型失效判断（无 RN 依赖，可单测）
    domain.test.ts        # 上述纯逻辑单测（根 vitest.config 的 include 已覆盖 plugins/*/src/**/*.test.ts，node 环境运行）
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

- [ ] 依赖方向：插件只 import 三个 workspace 包与 RN/React，无宿主、无其他插件 import——根 ESLint 的 `family/dependency-direction` 规则已落成强制检查（约定 §2/§8），`pnpm lint` 须绿；硬编码色值同由 lint 拦截，硬编码间距/字号数值靠评审自检。
- [ ] 选模型：无 profile 时发送禁用并有引导；切换 profile 后列表刷新；列表失败可重试且可手填；选择写入会话并持久化，重启恢复；已下架模型有提示不静默替换。
- [ ] 选思考深度：五档可视可选、界面文案与 §6 表一致；新会话默认 `medium`；改档位只影响下一条消息且气泡快照不变；`off` 时无思考区。
- [ ] 发送链路：流式增量可见，停止保留部分回答，失败可重试，reasoning 与正文分区且可折叠；生成中不可重复发送。
- [ ] 持久化：会话/设置/消息重启可恢复；中断未收尾消息恢复为 `aborted`。
- [ ] 安全：代码中无 API Key / SecureStore 访问；权限仅 `ai.use`（P0）；`ctx.hasPermission` 兜底文案齐全。宿主侧自动授予的是 manifest 声明集，插件不得在运行时自行扩权。
- [ ] 视觉：只使用语义 token 与 `useTheme()`，无硬编码数值；触控目标 ≥44pt（`theme.control.minTouchTarget`）。
- [ ] `pnpm typecheck`、`pnpm lint`、`pnpm test`（根目录经 Turbo + CI）全绿；纯逻辑（`domain.ts`）有 colocated 单测（`domain.test.ts`，仓库已有 vitest 基建：根 `vitest.config.mts` 已 include `plugins/*/src/**/*.test.ts`，现有 5 个测试文件在跑，插件包须声明 `test` 脚本照 plugin-sdk 模式，否则 Turbo 跳过本包）。
- [ ] 端到端：`host/plugins.ts` 登记 `aiChatPlugin` 且 `apps/mobile` 已加 `@family-ai/ai-chat: workspace:*` 依赖后，经宿主通用插件页装配（`PluginRouteHost` 传 ctx）可打开聊天页并走通一次真实发送（`settings`/`homeCard` 因宿主装配未落地只要求编译通过，见 §10）。

## 15. 实现顺序建议

1. `types.ts` + `domain.ts`（+ `domain.test.ts`）+ `storage.ts`（纯逻辑层，先行可测）；
2. `runtime.ts` + `useAiChat.ts`（状态机，假 `ctx` 可在单测里驱动）；
3. `manifest.tsx` 与各组件（界面层，route 以 prop `ctx` 为准，见 §10）；
4. 插件包 `package.json`（scripts 照 plugin-sdk：typecheck/lint/test）/`tsconfig.json` 落盘，`pnpm install` 后跑全仓 `typecheck`/`lint`/`test`；
5. 宿主侧最小接线（§10「剩余」第 1 点：`apps/mobile` 加依赖 + `host/plugins.ts` 登记）随插件同变更或紧随其后，端到端走查后再宣布 P0 完成；`settings`/`homeCard` 装配与 profile 管理页按 §10 第 2–3 点另行排期。
