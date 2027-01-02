# 家庭 AI 管家（Family AI Assistant）

[![Checks](https://github.com/darkless456/family-ai-assistant/actions/workflows/checks.yml/badge.svg)](https://github.com/darkless456/family-ai-assistant/actions/workflows/checks.yml) [![Android Release](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdarkless456%2Ffamily-ai-assistant%2Fmaster%2F.github%2Fbadges%2Fandroid-release.json)](https://github.com/darkless456/family-ai-assistant/actions/workflows/android-release.yml)

面向家庭的 AI 管家宿主 App（Android 优先，React Native / Expo）：管家是主体，AI 聊天只是其中的一个插件能力，与提醒、购物等插件平级；用户自备 API Key（BYOK）连接 OpenAI 兼容网关。

## 开工前必读

- [架构设计](docs/2026-12-23-architecture-design.md) — 定位、宿主/插件架构、核心服务、数据模型与路线图
- [Monorepo、主题与共享组件约定](docs/2026-12-24-monorepo-conventions.md) — 依赖方向、设计 token、共享组件准入、版本与提交自检（唯一权威全文，本文仅作摘要）
- [AI 聊天插件设计](docs/2026-12-24-ai-chat-plugin-design.md) — 首个插件 `ai-chat`：会话与流式聊天、选模型（profile 两级选择）、选思考深度五档、分期与验收清单
- [Android 转场灰色矩形框问题记录](docs/2027-01-01-android-elevation-shadow-grey-rect.md) — 页面切换时 elevation 阴影实心化成灰块的根因、修复约定（opacity 动画期间开硬件纹理）与验收方法，遇到相同症状先查此文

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

## Android 发布构建（打 tag 自动出 APK）

推送 `v*` tag 后，GitHub Actions（`.github/workflows/android-release.yml`）自动构建**仅 arm64-v8a** 的 release APK 并挂到该 tag 对应的 GitHub Release 上，附件名为 `family-ai-assistant-v<版本>-arm64-v8a.apk`。`versionName` 取 tag 去掉前缀 `v`（如 `v1.2.3` → `1.2.3`），`versionCode` 取 workflow 的 run number（递增）。

```bash
git tag v1.2.3          # 或 annotated tag：git tag -a v1.2.3 -m "release 1.2.3"
git push origin v1.2.3
```

然后在仓库 **Releases** 页下载 APK。也可以在 Actions 页手动运行该 workflow 空跑验证构建（只产生 workflow artifact，不创建 Release）。注意该 APK 只包含 arm64-v8a 原生库，x86 模拟器装不了；本地模拟器调试请用默认多架构构建（`pnpm android`）。

### 可选配置：Repository secrets

以下均为**可选**，不配置也能构建出可安装的 APK，只是行为不同：

| Secret | 作用 | 不设置时 |
|---|---|---|
| `EXPO_PUBLIC_AI_API_BASE_URL` | 打进 APK 的生产 AI 网关根地址 | APK 启动时不预置网关，用户自行配置 |
| `EXPO_PUBLIC_AI_API_KEY` | 打进 APK 的生产 AI 网关 API Key | 同上 |
| `ANDROID_KEYSTORE_BASE64` | 发布签名 keystore 文件的 Base64 内容 | release 用仓库内 `debug.keystore` 签名 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 的 store password | 同上 |
| `ANDROID_KEY_ALIAS` | keystore 里的 alias | 同上 |
| `ANDROID_KEY_PASSWORD` | alias 的 key password | 同上 |

#### `EXPO_PUBLIC_AI_API_BASE_URL` / `EXPO_PUBLIC_AI_API_KEY` 怎么拿

去你的 OpenAI 兼容网关服务商控制台创建 API Key（OpenAI、DeepSeek、通义千问等任意一家），Base URL 填服务根地址即可，代码会自动补 `/v1/models`、`/v1/chat/completions`：

```text
EXPO_PUBLIC_AI_API_BASE_URL=https://api.openai.com     # 或 https://api.deepseek.com 等
EXPO_PUBLIC_AI_API_KEY=sk-xxxx
```

这两个值与本地 `apps/mobile/.env.prod`（复制自 `.env.example`）里的同名键对应。安全提醒：`EXPO_PUBLIC_*` 会被编译期**内联进 APK**，拿到 APK 的人理论上能提取出 Key；正式分发建议使用专用的低额度 Key，或干脆不设、让用户在 App 内填自己的 Key（BYOK）。

#### 发布签名 keystore 怎么生成

keystore 就是给 APK 签名的证书文件，用 JDK 自带的 `keytool` 生成，无需任何账号：

```bash
keytool -genkeypair -v \
  -keystore release.keystore \
  -alias family-ai \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Family AI Assistant, O=Family, C=CN"
```

交互过程会提示输入 store password（、alias 的 key password，可设成与 store password 相同，生成时记牢这两个值备用）以及姓名/单位/城市等信息（填什么不重要，正式用建议填真实信息）。字段对应关系：

- `release.keystore` 文件内容（Base64 后） → `ANDROID_KEYSTORE_BASE64`
- `family-ai`（`-alias` 的值） → `ANDROID_KEY_ALIAS`
- 上面输入的两个密码 → `ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_PASSWORD`

⚠️ keystore 丢失或换了新证书，已安装用户将**无法覆盖升级**（签名不一致会被 Android 拒绝），只能卸载重装。生成后请存进密码管理器并离线备份一份；**切勿提交进 git**（仓库 `.gitignore` 已忽略 `*.keystore`/`*.jks`，仅豁免预置的 `debug.keystore`）。

#### 配置到 GitHub

网页方式：仓库 **Settings → Secrets and variables → Actions → New repository secret**，逐个新建上表 6 个 secret。

命令行方式（需先安装并登录 [GitHub CLI](https://cli.github.com)）：

```bash
base64 -i release.keystore | gh secret set ANDROID_KEYSTORE_BASE64   # Linux 把 base64 -i 换成 base64 -w0
gh secret set ANDROID_KEYSTORE_PASSWORD    # 随后按提示输入密码（不回显）
gh secret set ANDROID_KEY_ALIAS --body "family-ai"
gh secret set ANDROID_KEY_PASSWORD
gh secret set EXPO_PUBLIC_AI_API_BASE_URL --body "https://api.openai.com"
gh secret set EXPO_PUBLIC_AI_API_KEY
gh secret list                              # 核对已配置的名字都在
```

本地等价构建（打 arm64-v8a release APK，默认与 CI 相同的无签名回退行为）：

```bash
cd apps/mobile/android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```
