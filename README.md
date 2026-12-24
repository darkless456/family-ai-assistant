# 家庭 AI 管家（Family AI Assistant）

面向家庭的 AI 管家宿主 App（Android 优先，React Native / Expo）：管家是主体，AI 聊天只是其中的一个插件能力，与提醒、购物等插件平级；用户自备 API Key（BYOK）连接 OpenAI 兼容网关。

## 开工前必读

- [架构设计](docs/2026-12-23-architecture-design.md) — 定位、宿主/插件架构、核心服务、数据模型与路线图
- [Monorepo、主题与共享组件约定](docs/2026-12-24-monorepo-conventions.md) — 依赖方向、设计 token、共享组件准入、版本与提交自检（唯一权威全文，本文仅作摘要）
- [AI 聊天插件设计](docs/2026-12-24-ai-chat-plugin-design.md) — 首个插件 `ai-chat`：会话与流式聊天、选模型（profile 两级选择）、选思考深度五档、分期与验收清单

## 仓库结构（目标形态）

```text
apps/mobile/                   # 移动端 Expo 应用：宿主外壳、设置、插件注册表装配（应用按平台命名，以后可加 desktop/web 共用共享包）
  src/core/                    # 宿主内部：注册表、生命周期、权限、事件总线、意图路由
  src/services/                # 宿主内部：AI 网关、文件、通知、存储
packages/plugin-sdk/           # 对插件公开的契约（类型），无实现
packages/design-tokens/        # 设计规范单一来源：基础层 → 语义层 → 组件层
packages/shared-ui/            # 跨插件、无业务的通用组件
plugins/<plugin-id>/           # ai-chat、reminders、shopping 等自包含插件包
docs/                          # 架构设计与约定文档
```

## 核心约定摘要

- **依赖方向单向**：插件只依赖 `plugin-sdk`、`shared-ui`、`design-tokens`；禁止插件依赖宿主实现（`apps/mobile` 的 `core`/`services`）或彼此 import，跨插件协作走意图/事件总线；宿主只经插件注册表引用 `FamilyPlugin` 对象。
- **主题只用语义 token**：禁止业务代码硬编码颜色、字号、间距、圆角、阴影，新值先加语义 token 再引用；宿主提供唯一的 `ThemeProvider`，插件经 `shared-ui` 的 `useTheme()` 读取，不自建主题根。
- **共享组件只收无业务组件**：`shared-ui` 不发请求、不读业务 store，只收 props 与回调；有业务语义的组件留在插件内，被第二个插件实际复用后才沉淀共享；新增组件须同步登记组件展厅。
- **密钥与数据隔离**：API Key 仅存 SecureStore、仅宿主 `AIService` 可读，插件经 `ctx.ai` 调用；各插件存储独立命名空间，禁止读写他方数据。
- **提交前自检**：见约定文档第 9 节；确需例外，先修订约定再改代码。
