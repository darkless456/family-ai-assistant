# Android 页面转场时出现灰色矩形框（elevation 阴影实心化）

> 状态：已修复并在雷电模拟器（Android 9、60fps）验收，2027-01-01
> 关键词：灰色矩形、灰色块、灰框、转场闪灰、阴影变灰、grey rect、elevation shadow、renderToHardwareTextureAndroid

## 症状

页面切换（Tab 交叉淡入淡出、内容入场淡入）过程中，带 elevation 的卡片背后出现一块**实心灰色圆角矩形**，比卡片本身大一圈并偏移，像卡片多了一层灰色底板；动画结束、页面定格后消失。最明显的场景是进出聊天页：大白气泡和输入框的灰块完全没过气泡边缘。家庭/我的页的分组卡片、底栏以外的 elevation 卡片同理。只在 Android 上出现（iOS 的 `shadowColor/Offset/Opacity/Radius` 不受此问题影响）。

复现要点（修复前）：在雷电模拟器中于家庭页与管家页之间切换，在转场中间帧（约开始后 40~180ms）截图，气泡外围会出现一圈均匀灰色边框；离开聊天页时整块灰色矩形最为突出。

## 根因

- 设计约定里卡片用 `theme.elevation.*` token 渲染阴影（`packages/design-tokens` 的 `shadow()`，同时包含 iOS `shadow*` 属性和 Android `elevation`）。
- Android 上 elevation 阴影由 RenderNode 按视图轮廓绘制并逐级模糊扩张。**当祖先 View 的 opacity 正在动画（< 1）时，阴影被画进带 alpha 的层，模糊丢失**，结果是按轮廓扩张的实心灰色形状，`shadowOpacity` 越低灰块越淡、但层级越高（floating/floatingRaised）扩张越大。
- 纯位移（无 opacity 动画）的动画不受影响：二级页全宽滑动、抽屉/Sheet 的 translateY 动画期间阴影正常。只有 opacity 参与的动画会触发：Tab 交叉淡入淡出、`FadeRise` 内容入场、减少动态模式下二级页的淡入、底栏淡入淡出。

## 修复约定

**凡是 opacity animated 的容器，在动画期间开启 `renderToHardwareTextureAndroid`，动画结束立即关闭。** 硬件纹理把已定格的页面（含柔和阴影）烘成一张位图再整体淡入淡出，阴影不再被实时重绘成实心块。已落地的三处：

1. Tab 页面（`apps/mobile/App.tsx` 的 `TabPageView`）：`renderToHardwareTextureAndroid={tabPageUsesHardwareTexture(transition)}`，仅 `transition !== null` 时开启；谓词在 `apps/mobile/src/host/tab-transition.ts`，有单测锁定。
2. 内容入场（`packages/shared-ui/src/FadeRise.tsx`）：入场动画运行期间（状态机见 `packages/shared-ui/src/fade-rise.ts`，有单测）开启，播完自动关闭。
3. 二级页层（`App.tsx` 的 `secondaryLayer`）：仅减少动态模式使用淡入（`reduceMotion` 时 opacity 由 progress 驱动），故该模式下开启。

新增任何一处 opacity 动画时同步自查：动画容器内是否含 elevation 卡片/气泡/浮层；有则套用同一模式。位移动画（translateY/scale 且 opacity 恒为 1）不需要，也不要滥用——常开纹理会让滚动列表等内容每次变化都重栅格化。

## 不适用的替代方案

- 给容器加 `overflow: 'hidden'`、圆角裁剪：裁不掉阴影本身（阴影在轮廓之外），只会裁出更明显的直边。
- 增大/减小 `elevation` 或 `shadowOpacity`：只能改变灰块大小和深浅，不能恢复模糊；且会改变定格画面的设计阴影。
- 彻底去掉 elevation（仅保留边框）：定格画面会变平，且书签式覆盖所有卡片成本高；纹理方案只影响动画瞬间，定格画面不变。

## 验收方法

1. 雷电模拟器重载后，在家庭 ↔ 管家、管家 ↔ 家庭之间切换，于转场开始后约 80ms、120ms 抓帧（`adb exec-out screencap -p`），检查气泡、输入框外围不再有均匀灰边，旧帧中该灰边在气泡四周宽约数十像素。
2. 重载后首次进入“我的”页（FadeRise 首次播放），中间帧检查“家庭管理”等分组卡片无灰框。
3. 底栏在进出管家页淡入淡出时无灰色矩形（底栏 pill 的 elevation 本身在该动画中未复现实心化，但回归时顺带检查）。

## 相关文件

- `apps/mobile/App.tsx`：`TabPageView`、二级页层的纹理开关。
- `apps/mobile/src/host/tab-transition.ts`：Tab 纹理谓词与位移/方向逻辑（含单测 `tab-transition.test.ts`）。
- `packages/shared-ui/src/FadeRise.tsx`、`packages/shared-ui/src/fade-rise.ts`：入场状态机与纹理开关（含单测 `fade-rise.test.ts`）。
- `packages/design-tokens/src/index.ts`：`shadow()` token 定义（elevation 级别来源）。
