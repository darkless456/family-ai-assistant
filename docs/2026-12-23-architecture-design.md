# 家庭 AI 管家 — 初版架构设计

> 状态：初版（v0.1），待评审后迭代
> 平台：Android 优先（React Native），后续可扩展 iOS
> 定位：面向家庭的 AI 管家 App。AI 聊天只是管家的一项技能插件，App 采用可插拔架构。

## 1. 背景与定位

本 App 不是一个单纯的 AI 聊天客户端，而是一个**家庭 AI 管家宿主应用**：

- 管家是主体，负责全家共用的一组日常事务：问答、提醒、待办、文件与照片、购物清单等；
- AI 聊天是管家的一个插件功能，与未来的提醒、相册、作业辅导等插件平级；
- 用户通过自己的 API Key 连接任意 AI 代理网关，可选模型、思考深度，并能上传文件与图片参与对话。

### 1.1 关键假设（初版）

- 网关遵循 OpenAI 兼容协议（`/v1/models`、`/v1/chat/completions`、SSE 流式），以 LiteLLM / One-API / OpenRouter 类网关为典型；
- 初版为单台设备、本地优先：无自建账号系统、无多设备同步；
- API Key 由用户自备（BYOK），仅存本机安全区，不上传、不进插件。

## 2. 设计原则

1. **宿主与插件分离**：宿主只提供家庭、插槽、权限、共享服务；插件自带页面、卡片、数据与逻辑。
2. **插件零互依赖**：插件只能依赖宿主契约（Plugin SDK 与共享服务），禁止插件直接 import 另一个插件；插件互通走意图/事件总线。
3. **能力下沉、UI 上浮**：AI 网关能力是宿主的 Core 服务，所有插件均可复用；聊天界面只是该能力的一个消费者。
4. **本地优先**：会话、家庭数据默认存本机 SQLite；无网络时已装插件的核心功能仍可用。
5. **密钥不出宿主**：API Key 只由宿主 AI 服务使用，插件通过 `ctx.ai` 调用，永远拿不到密钥原文。
6. **先编译期可插拔，后运行时动态加载**：一期插件随 App 打包、由注册表装配；动态远程加载放二期。

## 3. 总体架构

```
┌──────────────────────────────────────────────────────────────┐
│  Host App（家庭AI管家宿主）                                     │
│                                                              │
│  宿主外壳 Host Shell                                          │
│   ├─ 首页看板（聚合各插件 homeCard）                            │
│   ├─ 插件管理器（启停、授权、排序）                              │
│   ├─ 家庭成员与权限                                           │
│   └─ 设置（网关配置、模型默认、外观）                            │
│                                                              │
│  Core 核心服务                                                │
│   ├─ AIService   网关配置 / 模型列表 / 流式对话 / 文件理解        │
│   ├─ FileService 文件与图片选取、压缩、附件存储                   │
│   ├─ NotifyService / Scheduler 提醒与后台任务                    │
│   ├─ Storage     SQLite（宿主表）· MMKV（配置）· SecureStore（密钥）│
│   └─ EventBus / IntentRouter 插件间通信与意图路由                 │
│                                                              │
│  Plugin SDK                                                   │
│   └─ Registry + 生命周期 + 权限网关 + UI 插槽装配                │
└───────────────┬──────────────────────────────────────────────┘
                │ 只通过 Plugin SDK 契约调用
┌───────────────▼──────────────────────────────────────────────┐
│  Plugins（自包含模块，互不依赖）                                 │
│   ├─ ai-chat      AI 聊天：会话、模型/思考深度、附件              │
│   ├─ reminders    全家提醒与待办                                 │
│   ├─ shopping     购物清单                                     │
│   └─ photos       照片整理与 AI 看图（规划）                      │
└──────────────────────────────────────────────────────────────┘
                │
                ▼
        AI 代理网关（OpenAI 兼容）──► 各模型厂商
```

## 4. 技术栈

| 层 | 选择 | 说明 |
|---|---|---|
| 框架 | Expo（React Native）+ Expo Router + TypeScript | Android 优先，EAS Build 出包；需要动态插件时再评估 Bare / Re.Pack |
| 状态 | Zustand（宿主与各插件各自的 store）+ TanStack Query（模型列表、连通测试） | 插件不得直接读写其他插件的 store |
| 导航 | Expo Router；插件页面由宿主通用路由按 `pluginId` 装配 | 避免每个插件新增物理路由文件 |
| 本地存储 | `expo-sqlite`（会话与业务数据）、`react-native-mmkv`（非敏感配置）、`expo-secure-store`（API Key） | 三类数据严格分开 |
| 聊天列表 | `@shopify/flash-list`（倒序） | 长会话流式渲染性能 |
| Markdown | `react-native-markdown-display` 或同类 + 代码高亮，消息组件 `memo` | 流式输出需节流合并后再渲染 |
| 文件/图片 | `expo-document-picker`、`expo-image-picker`、`expo-image-manipulator`（压缩） | 图片长边压到 2048px、JPEG 质量约 80% |
| 流式传输 | SSE 客户端（`react-native-sse` 或基于 `expo/fetch` 流式响应自研解析） | 支持 `AbortController` 中断 |
| UI 图标 | Lucide（`lucide-react-native`） | 与插件 manifest 的 icon 字段统一 |

## 5. 插件系统

### 5.1 插件契约（Plugin SDK）

每个插件是一个自包含模块，默认导出 manifest 与可选的初始化函数：

```ts
interface FamilyPlugin {
  manifest: {
    id: string;                    // 建议用点分命名，如 'ai-chat'
    name: string;                  // 展示名，如 'AI 聊天'
    version: string;
    sdkRange: string;              // 兼容的宿主 SDK 版本区间
    permissions: Permission[];     // 如 'ai.use' | 'files.read' | 'notify.schedule'
    slots: {
      route?: ComponentType;       // 插件主页（独立页面）
      homeCard?: ComponentType;    // 首页看板卡片
      quickAction?: QuickAction;   // 首页/悬浮快捷入口
      shareTarget?: boolean;       // 是否接收系统分享进来的图片/文件
    };
  };
  init?(ctx: PluginContext): void; // 注册事件、后台任务、意图处理器
  dispose?(ctx: PluginContext): void;
}

interface PluginContext {
  ai: AIServiceContract;           // 调用网关能力，插件拿不到 API Key
  files: FileServiceContract;
  notify: NotifyContract;
  storage: NamespacedStorage;      // 自动隔离到本插件命名空间
  events: EventBusContract;        // emit / on，按 pluginId 自动加前缀
  intents: IntentRouterContract;   // 跨插件发放意图
  ui: SharedUIComponents;          // 宿主设计系统组件（按钮、卡片、空状态等）
}
```

### 5.2 UI 插槽（扩展点）

| 插槽 | 用途 | 示例 |
|---|---|---|
| `route` | 插件独立页面 | AI 聊天页、购物清单页 |
| `homeCard` | 首页看板卡片（宿主按启用状态与排序聚合） | 今日提醒、AI 管家建议、待买清单 |
| `quickAction` | 快捷入口 | 首页「问问管家」、拍图提问 |
| `shareTarget` | 接收系统分享 | 把相册照片分享进来让 AI 看 |
| `settings` | 插件自己的设置页 | 聊天的默认模型 |
| `backgroundJob` | 后台任务描述 | 定时生成家庭日报 |

### 5.3 生命周期

```
发现（静态注册表 / 二期远程清单）
  → 已安装 → 用户启用 → 授权检查（manifest 声明的权限）
  → init(ctx)（注册事件、任务、意图处理）
  → 挂载（route / homeCard / quickAction）
  → 禁用时 dispose(ctx)：注销订阅、取消后台任务、卸载组件
```

### 5.4 依赖规则

- 允许：`plugins/<id>` → `src/core/contracts`、`src/services` 的服务接口、`src/shared/ui`；
- 禁止：`plugins/a` → `plugins/b` 的任何 import；
- 宿主只依赖插件注册表导出的 `FamilyPlugin` 对象，不感知插件内部实现；
- 插件 store 工厂化创建，挂载时实例化，卸载时释放。

### 5.5 数据与权限隔离

- **存储隔离**：每个插件拥有独立的 SQLite 表前缀与 MMKV 命名空间（如 `ai_chat.*`）以及独立的迁移脚本；宿主表见第 7 节。
- **权限隔离**：manifest 声明所需权限，用户在插件管理页逐个授权；无权限的服务调用由宿主直接拒绝。敏感权限（读文件、发通知）默认关闭。
- **成员可见性**：家庭成员可设置各自启用的插件集（如儿童模式隐藏部分插件），由宿主外壳按当前成员装配插槽。
- **密钥隔离**：SecureStore 中的 API Key 仅宿主 `AIService` 可读；插件经 `ctx.ai` 调用，接口只暴露流式会话、模型列表等能力。

### 5.6 插件互通（意图总线）

插件间通过宿主的 IntentRouter 发起意图，不直接调用彼此：

```ts
// ai-chat 总结出一个计划后，发出意图（宿主校验权限后路由）
ctx.intents.emit('reminder.create', { title: '周六买菜', at: '2026-12-26T09:00' });
// shopping 插件订阅 'shopping.addItems'，把清单项加入购物清单
```

意图名定义在核心契约中（含 payload 的 TypeScript 类型），新意图=契约新增，不改既有插件。

## 6. 核心服务设计

### 6.1 AIService（网关能力下沉为宿主服务）

职责：对上层（聊天插件及其他插件）提供统一 AI 能力，与具体模型厂商解耦。

- **网关配置（Profiles）**：支持多个 `{ name, baseUrl, apiKeyRef, customHeaders }`；密钥本体只存 SecureStore，配置表只存引用。
- **模型发现**：`GET /v1/models` 拉取模型列表并按 profile 持久缓存（宿主 SQLite `gateway_model_cache` 表存 `{profileId, fetchedAt, models}`，内存作一级缓存）。列表读取走 stale-while-revalidate：新鲜期（默认 5 分钟）内直接返回缓存，过期后先返回旧列表、后台静默刷新，刷新失败保留旧列表并在退避窗口（默认 60 秒）内不重复重试；完全无缓存时才同步拉取（15 秒超时）。模型只能来自网关列表（不提供手填模型名）。
- **思考深度统一映射**：UI 只暴露 `off | low | medium | high | max` 五档；适配层按厂商翻译为 `reasoning_effort`、thinking budget 等参数，网关不支持时静默忽略。
- **适配器模式**：默认实现 `OpenAICompatibleAdapter`（请求构造 + 流增量解析，分离 `content` 与 `reasoning_content`）；将来接 Anthropic 原生协议时新增适配器，不影响插件层。
- **流式与中断**：SSE 分片解析（`data:` 行聚合、 `[DONE]` 收尾），支持 Abort 与重试；增量先节流合并（50–100ms）再通知 UI。
- **多模态消息**：统一 content parts 结构 `[{type:'text'}, {type:'image_url'}, {type:'file'}]`；优先走网关文件接口，失败降级 base64，附件由 FileService 预处理后传入。

对外契约（供插件调用）只包含：`listModels(profileId?)`（有缓存立即返回、过期后台刷新）、`refreshModels(profileId?, options?)`（等待新鲜结果，`options.force` 绕过新鲜期与退避，供手动刷新与连通测试）、`streamChat(input, callbacks)`、`testConnection()`（内部强制刷新，不吃缓存）、`getProfiles()`（不含密钥）。

### 6.2 FileService

- 选取：文档选择器、系统照片选择器（Android 13+ 无需相册权限）；
- 预处理：图片压缩（`expo-image-manipulator`）、类型与大小白名单、内容哈希去重、缩略图生成；
- 存储：原文件落 App 私有目录，SQLite 只存元数据（类型、大小、路径、哈希）。

### 6.3 NotifyService / Scheduler

- 提醒调度与权限申请归宿主，插件通过 `ctx.notify.schedule()` 使用；
- 后台任务（家庭日报等）由插件注册 job 描述，宿主统一调度执行。

### 6.4 Storage

- `expo-sqlite`：宿主表与各插件表（带表前缀与独立迁移）；
- `react-native-mmkv`：主题、默认模型、成员当前选择等非敏感配置；
- `expo-secure-store`：网关 API Key（多配置各一份，按 profile id 命名）。

## 7. 数据模型（初版概要）

宿主表（`src/services/storage` 管理）：

```ts
type FamilyMember = { id: string; name: string; role: 'adult' | 'child'; createdAt: number };
type GatewayProfile = {                            // 密钥本体不在此表
  id: string; name: string; baseUrl: string;
  apiKeyRef: string;                               // 对应 SecureStore 的 key 名
  customHeaders?: Record<string, string>;
};
type GatewayModelCache = {                         // 按 profile 的模型列表持久缓存（SWR，见 §6.1）；密钥本体不在此表
  profileId: string; fetchedAt: number;
  models: { id: string; ownedBy?: string; created?: number }[];
};
type PluginState = {                               // 插件启停与排序、授权
  pluginId: string; enabled: boolean; order: number;
  grantedPermissions: string[];
};
```

插件自有表以插件 id 为前缀，由插件自己定义与迁移。以 ai-chat 插件为例：

```ts
type ChatSession = { id, memberId, title, modelId, thinkingLevel, updatedAt };
type ChatMessage = { id, sessionId, role, parts: ContentPart[], reasoning?, status, createdAt };
// status: 'streaming' | 'done' | 'error' | 'aborted'
type Attachment = { id, messageId, kind: 'image' | 'file' | 'video', mime, size, localPath, hash };
```

## 8. AI 聊天插件设计（首个插件）

定位：管家最常用的技能——面向全家人的问答与「看图、看文件」入口，并可被其他插件借力（见 5.6）。

- **页面**：会话列表（抽屉）、聊天页、设置（默认模型、默认思考深度）；
- **输入区**：文本、图片、文件附件（经 FileService 预处理），发送后附件在消息中以卡片形式预览（图片缩略图、文件类型徽标）；
- **模型与深度选择器**：模型由 `ctx.ai.listModels()`/`refreshModels()` 的宿主持久缓存提供（缓存优先、后台刷新），思考深度五档经适配层翻译；当前会话的模型与深度随会话保存；
- **思考过程展示**：`reasoning_content` 渲染为可折叠区域，与正式回答分开展示；
- **会话管理**：流式状态落库，支持中断、失败重试、删除；发送前做简单上下文裁剪（最近 N 条 + 字符上限）；
- **插槽贡献**：注册 `route`（聊天页）、`homeCard`（如「AI 管家今日建议」或最近会话摘要）、`quickAction`（首页悬浮「问问管家」）、`shareTarget`（接收分享的图片/文件）；
- **对外意图**：总结出的待办/购物项经 IntentRouter 发给提醒/购物插件。

## 9. 目录结构（建议）

```
src/
  app/                    # Expo Router：宿主外壳路由（home / plugins / settings）
    plugin/[id].tsx       # 通用插件页面装配器（按 id 渲染插件 route）
  core/                   # 宿主核心：插件注册表、生命周期、权限网关、事件总线、意图路由
    plugin-types.ts       # FamilyPlugin / PluginContext 契约
    registry.ts           # 内置插件静态注册表（一期）
    event-bus.ts
    intent-router.ts
  services/               # 共享核心服务
    ai/                   # 网关客户端、适配器、SSE 解析
    files/                # 文件选取、压缩、存储
    notify/               # 通知与调度
    storage/              # SQLite/MMKV/SecureStore 封装与宿主表
  host/                   # 外壳组件：首页看板、插件管理器、家庭成员、设置
  shared/ui/              # 设计系统（供宿主与插件共用，非业务组件）
  plugins/
    ai-chat/              # manifest.ts、ChatScreen.tsx、store.ts、db.ts（自有表与迁移）
    reminders/
    shopping/
```

## 10. 路线图

| 阶段 | 内容 |
|---|---|
| 一期：宿主 + 编译期插件 | 宿主外壳、插件注册表与权限、AI 服务层；内置三个插件验证契约：AI 聊天、提醒待办、购物清单；插件管理页可启停 |
| 二期：运行时动态插件 | 引入 Re.Pack 加载远程 JS 插件 bundle；宿主校验签名、版本（`sdkRange`）与权限后加载；插件仍只含 JS UI 与逻辑，原生能力一律经 SDK |
| 三期：能力扩展 | 照片整理插件（AI 看图归档）、家庭日历、儿童作业插件、智能家居联动、多设备同步（加密同步层） |

## 11. 待决问题

- 一期是否只做单成员模式，多成员与儿童模式放到二期？（建议一期预留成员模型，UI 先做单成员）
- 提醒类插件用系统通知即可，还是需要更可靠的后台调度方案（Android 后台限制需实测）？
- 二期动态插件的分发渠道：自建配置接口下发清单，还是应用内扫码安装？
- 备份与恢复：是否一期就提供「不含密钥」的聊天记录与家庭数据导出？
