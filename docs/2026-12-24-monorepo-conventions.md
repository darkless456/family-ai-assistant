# Monorepo、主题与共享组件约定

> 状态：v0.1，2026-12-23 起生效
> 适用范围：本仓库全部代码；本文是架构设计的落地细则，与 `2026-12-23-architecture-design.md` 冲突时以架构设计为准，并同步修订本文。
> 原则：约定先于实现。新增包、跨包依赖、主题/组件变更均须遵守本文；确需例外时先改本文并说明理由，再改代码。

## 1. 仓库结构

采用 pnpm workspace monorepo，应用按平台命名（`mobile`/`desktop`/`web`），宿主是应用内角色而非目录名；一期只有移动端一个可部署应用，插件一期随 App 打包、二期再远程加载：

```text
apps/mobile/                   # 移动端 Expo 应用（宿主外壳、设置、插件注册表装配）
  src/core/                    # 宿主内部实现：注册表、生命周期、权限、事件总线、意图路由
  src/services/                # 宿主内部实现：AI 网关、文件、通知、存储
packages/plugin-sdk/           # 对插件公开的契约：FamilyPlugin、PluginContext、服务接口、意图类型；无实现
packages/design-tokens/        # 设计规范单一来源：颜色、字体、间距、圆角、阴影、动效
packages/shared-ui/            # 通用组件：Button、Card、Input、Sheet、EmptyState 等无业务组件
plugins/<plugin-id>/           # ai-chat、reminders、shopping 等自包含插件包
docs/                          # 架构设计与本约定
```

- 每个 `apps/<platform>` 是可独立发版的产物（一期只有 `mobile`）；`packages/*`、`plugins/*` 不单独发版、不单独起 App。
- 插件不放在应用内部，宿主内部实现不伪装成公共包对外暴露。新增桌面/Web 端时在 `apps/` 下新增应用，各端共用 `packages/*` 与 `plugins/*`；宿主核心实现按各端原生能力分别落地于本应用的 `src/core`、`src/services`，平台专属实现不得塞进共享包。
- 本文中出现的宿主/`host` 指应用内承担外壳与核心服务的角色，不再对应目录名。
- 文档命名：`docs/` 下文档文件名必须以创建日期为前缀，格式为 `YYYY-MM-DD-<name>.md`（如 `2026-12-24-monorepo-conventions.md`），便于按文件名排序看出文档新旧；本规则不含仓库根目录的 `README.md`。
- 日期口径与重命名：创建日期以文档首次提交到 Git 的日期为准（可用 `git log --diff-filter=A --date=short -- docs/` 查新增提交日），后续修订不更新该前缀；确需重命名时须用 `git mv` 并同步更新 `README.md` 等处引用。

## 2. 依赖方向（强制）

依赖只能沿以下方向流动，违反者由 ESLint boundaries / TypeScript 工程引用拦截：

| 使用方 | 允许依赖 | 禁止依赖 |
|---|---|---|
| `plugins/*` | `plugin-sdk`、`shared-ui`、`design-tokens`，以及手势/动效基础库 `react-native-reanimated`、`react-native-gesture-handler`（仅限插件内组件的交互动效，如抽屉滑动；主题根与共享组件仍只能来自宿主/shared-ui） | `apps/mobile`（含其 `core`/`services` 实现）、其他插件包 |
| `packages/shared-ui` | `design-tokens`、React Native 基础库，以及仅在包内封装使用的 `lucide-react-native`（`Icon`）、`react-native-svg`（`Screen` 的渐变 `PageGround`）、`react-native-safe-area-context`（`Screen`/`Sheet` 读原生安全区，另经 `useSafeInsets` 供 Modal 抽屉等覆盖层使用，宿主在根部挂 `SafeAreaProvider`，插件不直接引用该包）、`react-native-reanimated` 与 `react-native-gesture-handler`（`motion` 按压反馈、`FadeRise` 入场、`Sheet` 拖拽关闭等共享动效/手势；手势根 `GestureHandlerRootView` 由宿主在应用根部挂载） | 任何插件包、`apps/mobile`、接口请求、业务 store |
| `packages/plugin-sdk` | 仅类型与纯契约定义（可引 `design-tokens` 的类型） | 具体实现、原生模块、组件实现 |
| `packages/design-tokens` | 无（纯 TS/JSON 数据） | 一切其他包 |
| `apps/mobile` | 上述全部包 + 本地 `core`/`services` 实现 | 插件内部实现文件（只能经注册表引用插件导出的 `FamilyPlugin` 对象） |

补充规则：

- 插件之间不直接 import，跨插件协作只走 `PluginContext.intents` / `events`（见架构设计 5.6）。
- 插件不得直接读写其他插件的 store、表或命名空间；不得读取 SecureStore、不得拿到 API Key 原文。
- 宿主只依赖插件注册表导出的 `FamilyPlugin` 对象，不感知插件内部实现。

## 3. Design Tokens（设计规范的单一来源）

主题不在各插件里各写一份，规范代码化存放在 `packages/design-tokens`，分三层：

1. **基础层（primitive）**：原始色板、间距刻度、字阶、圆角、阴影原始值，如 `blue.500`、`space.4`。仅供语义层引用，业务代码不得直接使用。
2. **语义层（semantic）**：按用途命名并含浅色/深色映射，如 `color.surface.primary`、`color.text.secondary`、`color.border.subtle`。这是插件与组件唯一允许使用的层。
3. **组件层（component）**：按钮、输入框等组件的专用值，定义在 `shared-ui` 内部，基于语义层派生，不外泄给业务代码。

规则：

- 业务代码（宿主与插件）禁止硬编码颜色值、字号、间距、圆角、阴影；确需新值，先在 tokens 新增语义项再引用。
- 命名用语义而非外观：优先 `surface/text/border/accent/danger` 这类用途名，不在业务代码出现 `gray100`、某个品牌色名等基础层名称。
- 深色模式、儿童模式等变体在语义层扩展映射，不新增一套基础色板。
- 插件最多声明一个受限的 accent 色（仍须从语义层取值），不得覆盖全局背景、字体与间距体系，保证首页看板视觉一致。

设计取值来源（2026-12-24 起）：充分参考 [NovaPersonalAgent](https://github.com/deepnovacore/NovaPersonalAgent)（NearSide）的设计系统，仅取 token 数据、不引入其代码依赖——移动端色板 / 六个 accent 家族（`NovaTint`）/ `NovaText` 字阶 / 按层圆角（control 8、panel 12、bubble 18、sheet 24）与 settled/resting/lifted 表面层级取自其 `clients/flutter/lib/ui/theme.dart`，4px 间距刻度、控件高度、统一 focus ring 与动效时长/缓动取自桌面端 `design-tokens.css` 与 `react/theme.css`。适配：桌面紧凑字阶（13px 基准）与三档 hover/press accent 不搬入移动包，触控最小 44pt 优先；accent 家族由宿主经 `createTheme({ scheme, tint })` 选定并经 `ThemeProvider` 下发，插件不自选（见第 4 节）。现有字段名（`color.background`、`spacing.lg`、`fontSize.lg` 等）保留，仅 `fontSize.sm` 由 14 改为 13（Nova caption），其余为新增语义项。

## 4. 主题运行时

- 宿主在应用根部提供唯一的 `ThemeProvider`（基于 `design-tokens` 生成原生主题对象），主题偏好（深/浅色、成员模式）由宿主存入 MMKV 并下发。
- 插件通过 `shared-ui` 导出的 `useTheme()` 读取语义 token，不自建 `ThemeProvider`，不在插件内监听系统主题或自行持久化主题偏好。
- 样式实现（如 React Native StyleSheet）封在 `shared-ui` 与 tokens 生成层内；插件面向 token 与公共组件 API 编程，将来更换样式方案时插件不改。

## 5. 共享组件（shared-ui）

只收“跨插件、与业务无关”的组件，分层准入：

| 层 | 内容 | 示例 |
|---|---|---|
| 基础控件 | 通用原子组件 | Button、Input、Badge、Avatar |
| 通用布局/反馈 | 容器与状态呈现 | Card、Sheet、EmptyState、Loading、Toast 入口 |

准入与限制：

- 有业务语义（如聊天消息气泡、购物项行）只留在所属插件内，不进 `shared-ui`；被第二个插件实际复用后，才申请沉淀为共享组件。
- 共享组件接口只收 props 与事件回调：禁止在组件内发请求、读业务 store、引用插件或宿主代码。
- 组件必须类型完备、使用语义 token、覆盖空/加载/禁用等基础状态；新增组件须同时登记到组件展厅（见第 6 节）。
- 宿主外壳组件（首页看板装配、插件管理页等）留在 `apps/mobile`，不进 `shared-ui`。

## 6. 设计规范的维护方式

- `design-tokens` 即规范正文：新增/改名/删除 token 必须在同一变更内更新引用方，禁止留弃用值。
- 宿主提供一页隐藏的组件展厅（Gallery，仅开发与自测可见），集中展示全部 `shared-ui` 组件及各状态，作为设计评审与回归对照面；新增或修改共享组件必须同步更新展厅。
- 评审标准：视觉走查以展厅和语义 token 为准，不以单个插件页面截图为准。

## 7. 版本与兼容

- 包间依赖一期统一用 pnpm `workspace:*`，不发布到私有源。
- `plugin-sdk`、`shared-ui`、`design-tokens` 对内按 SemVer 自我要求：破坏性变更升 major 并在变更说明中列迁移点；插件 `manifest.sdkRange` 同时约束 SDK 与所用共享 UI 的兼容区间，二期远程加载时由宿主据此校验。
- 禁止为赶进度绕过版本约束：不兼容的插件在管理页应明确提示不可用，而非静默降级。

## 8. 工具链（克制引入）

- 包管理与脚本统一用 pnpm workspace；全仓只允许一套 React Native / Expo 版本，禁止各包私自钉不同版本。
- Metro 须配置 `watchFolders` 覆盖 `packages/*` 与 `plugins/*`，保证源码改动热更新；TypeScript 用工程引用分包校验。
- 任务编排统一使用 Turborepo（`turbo run …`，配置见根目录 `turbo.json`）：各包只声明自身脚本，依赖顺序与缓存由 Turbo 按工作区依赖图调度；根目录脚本不得绕过 Turbo 直接串行调用各包脚本。引入 Nx 等其他编排工具须另行评审。
- 依赖规则（第 2 节）与硬编码禁令（第 3 节）必须落成 lint，而不是靠口头约定；lint 例外须在代码处注明原因并在评审中说明。

## 9. 提交前自检清单

- [ ] 依赖方向符合第 2 节，未新增跨层/跨插件直接 import
- [ ] 无硬编码颜色/字体/间距，新视觉值已走语义 token
- [ ] 新增共享组件已登记展厅，且组件内无请求与业务 store
- [ ] 插件未接触 API Key、SecureStore 与其他插件数据
- [ ] 破坏性变更已升版本并标注插件兼容影响
- [ ] 新增/重命名 `docs/` 文档已按 `YYYY-MM-DD-<name>.md` 命名（日期为首次提交日），引用已同步更新

## 10. 例外与修订

- 例外须先修订本文（说明理由、范围与回退条件），评审通过后再改代码；临时例外应注明到期条件，避免口头豁免长期化。
- 本文随架构设计迭代同步升版；与 `2026-12-23-architecture-design.md` 不一致时，先判定是实现偏离还是设计变更，再决定改代码还是改文档。
