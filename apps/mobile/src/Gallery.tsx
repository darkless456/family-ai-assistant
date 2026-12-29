import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  AppBar,
  AppIcon,
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  FadeRise,
  IconButton,
  IconWell,
  ListRow,
  LoadingState,
  PageGround,
  Screen,
  Section,
  Sheet,
  TextField,
  useTheme,
} from '@family-ai/shared-ui';

/**
 * Component gallery (conventions §6): every shared-ui component/state in one
 * place for design review. Development-only entry from the host home.
 */
export function Gallery({ onBack }: { onBack: () => void }) {
  const theme = useTheme();
  const [chipSelected, setChipSelected] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [text, setText] = useState('');

  const styles = StyleSheet.create({
    content: {
      padding: theme.spacing.lg,
      gap: theme.spacing.lg,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.spacing.sm,
      alignItems: 'center',
    },
    fixedHeight: { height: 180 },
    swatchRow: {
      flexDirection: 'row',
      gap: theme.spacing.sm,
    },
    swatchCol: { flex: 1 },
    swatch: {
      height: 56,
      borderRadius: theme.radius.panel,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
    },
    swatchLabel: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
      textAlign: 'center',
    },
    gradientDemo: {
      height: 72,
      borderRadius: theme.radius.panel,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      overflow: 'hidden',
      marginTop: theme.spacing.sm,
    },
    listStack: { gap: theme.spacing.xs },
    demoText: {
      ...theme.typography.body,
      color: theme.color.text.secondary,
    },
  });

  return (
    <Screen
      header={
        <AppBar
          title="组件展厅"
          leading={
            <IconButton
              variant="well"
              accessibilityLabel="返回"
              onPress={onBack}
              icon={<AppIcon name="chevron-left" />}
            />
          }
        />
      }
    >
      <ScrollView contentContainerStyle={styles.content}>
        <Section title="页面底色 Screen ground">
          <View style={styles.swatchRow}>
            <View style={styles.swatchCol}>
              <View
                style={[styles.swatch, { backgroundColor: theme.color.canvas }]}
              />
              <Text style={styles.swatchLabel}>画布地 canvas</Text>
            </View>
            <View style={styles.swatchCol}>
              <View
                style={[
                  styles.swatch,
                  { backgroundColor: theme.color.surface.primary },
                ]}
              />
              <Text style={styles.swatchLabel}>卡片 primary</Text>
            </View>
            <View style={styles.swatchCol}>
              <View
                style={[
                  styles.swatch,
                  { backgroundColor: theme.color.surface.sheet },
                ]}
              />
              <Text style={styles.swatchLabel}>覆盖层 sheet</Text>
            </View>
          </View>
          <View style={styles.gradientDemo}>
            <PageGround />
          </View>
          <Text style={styles.swatchLabel}>渐变地 gradient（首页 / 聊天会话）</Text>
          <Text style={styles.demoText}>
            内容页是平面画布地，卡片与覆盖层逐级抬升；渐变用于首页与聊天会话面，白色卡片浮于其上。
            嵌入宿主底部 Tab 外壳的页面传 bottomInset={false}，底部安全区由外壳统一处理。
          </Text>
        </Section>

        <Section title="Button">
          <View style={styles.row}>
            <Button title="主要" onPress={() => undefined} />
            <Button title="次要" variant="secondary" onPress={() => undefined} />
            <Button title="幽灵" variant="ghost" onPress={() => undefined} />
            <Button title="危险" variant="danger" onPress={() => undefined} />
            <Button title="禁用" disabled onPress={() => undefined} />
            <Button title="加载" loading onPress={() => undefined} />
          </View>
        </Section>

        <Section title="IconButton / Chip">
          <View style={styles.row}>
            <IconButton
              accessibilityLabel="菜单"
              onPress={() => undefined}
              icon={<AppIcon name="menu" />}
            />
            <IconButton
              accessibilityLabel="添加"
              onPress={() => undefined}
              icon={<AppIcon name="plus" />}
            />
            <IconButton
              variant="well"
              accessibilityLabel="顶栏菜单（井样式）"
              onPress={() => undefined}
              icon={<AppIcon name="menu" />}
            />
            <IconButton
              variant="well"
              accessibilityLabel="刷新（井样式）"
              onPress={() => undefined}
              icon={<AppIcon name="refresh-cw" />}
            />
            <Chip
              label="可选中"
              selected={chipSelected}
              onPress={() => setChipSelected((v) => !v)}
            />
            <Chip label="未选中" onPress={() => undefined} />
          </View>
        </Section>

        <Section title="TextField">
          <TextField
            value={text}
            onChangeText={setText}
            placeholder="输入些什么…"
          />
          <TextField
            value=""
            onChangeText={() => undefined}
            placeholder="多行输入（禁用）"
            multiline
            editable={false}
          />
        </Section>

        {/* Rows sit in a card: secondary cells need the raised surface
            beneath them — directly on the canvas ground they vanish. */}
        <Section card title="ListRow / Section">
          <View style={styles.listStack}>
            <ListRow
              title="可点按行"
              subtitle="点按进入下一页"
              onPress={() => undefined}
            />
            <ListRow title="已选中行" selected onPress={() => undefined} />
            <ListRow title="危险行" destructive onPress={() => undefined} />
            <ListRow title="无操作行" />
          </View>
        </Section>

        <Section title="Card / IconWell">
          <Card onPress={() => undefined} accessibilityLabel="示例卡片">
            <View style={styles.row}>
              <IconWell backgroundColor={theme.color.accent.wash}>
                <AppIcon
                  name="sparkles"
                  size={20}
                  color={theme.color.accent.ink}
                />
              </IconWell>
              <IconWell backgroundColor={theme.color.voice.wash}>
                <AppIcon
                  name="message-circle"
                  size={20}
                  color={theme.color.voice.primary}
                />
              </IconWell>
              <IconWell backgroundColor={theme.color.surface.inset}>
                <AppIcon
                  name="house"
                  size={20}
                  color={theme.color.text.secondary}
                />
              </IconWell>
              <IconWell backgroundColor={theme.color.accent.wash}>
                <AppIcon
                  name="circle-user-round"
                  size={20}
                  color={theme.color.accent.ink}
                />
              </IconWell>
              <IconWell backgroundColor={theme.color.accent.wash}>
                <AppIcon
                  name="sliders-horizontal"
                  size={20}
                  color={theme.color.accent.ink}
                />
              </IconWell>
              <IconWell backgroundColor={theme.color.surface.inset}>
                <AppIcon
                  name="users-round"
                  size={20}
                  color={theme.color.text.secondary}
                />
              </IconWell>
              <Text style={styles.demoText}>可点按卡片，图标井用语义色。</Text>
            </View>
          </Card>
        </Section>

        <Section title="Banner">
          <Banner message="普通提示，可点按关闭。" onPress={() => undefined} />
          <Banner tone="danger" message="出错提示：请检查网关配置。" />
          <Banner tone="success" message="保存成功。" />
        </Section>

        <Section title="Sheet">
          <Button
            title="打开 Sheet"
            variant="secondary"
            onPress={() => setSheetOpen(true)}
          />
          <Sheet
            visible={sheetOpen}
            title="示例 Sheet"
            onClose={() => setSheetOpen(false)}
          >
            <Text style={styles.demoText}>Sheet 内容区，点遮罩或关闭按钮退出。</Text>
          </Sheet>
        </Section>

        <Section title="FadeRise（入场动效）">
          <View style={styles.listStack}>
            <FadeRise index={0}>
              <Text style={styles.demoText}>首项（无延迟）：淡入 + 上浮 6dp</Text>
            </FadeRise>
            <FadeRise index={1}>
              <Text style={styles.demoText}>次项（延迟 40ms）</Text>
            </FadeRise>
            <FadeRise index={2}>
              <Text style={styles.demoText}>
                再次进入页面不重播；开启系统减少动态效果时仅淡化。共享控件按压缩放 0.96。
              </Text>
            </FadeRise>
          </View>
        </Section>

        <Section title="EmptyState / LoadingState">
          <View style={styles.fixedHeight}>
            <EmptyState title="暂无内容" message="这里会显示空状态说明。" />
          </View>
          <View style={styles.fixedHeight}>
            <LoadingState />
          </View>
        </Section>
      </ScrollView>
    </Screen>
  );
}
