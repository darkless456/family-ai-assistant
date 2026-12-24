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
  IconButton,
  IconWell,
  ListRow,
  LoadingState,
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
              accessibilityLabel="返回"
              onPress={onBack}
              icon={<AppIcon name="chevron-left" />}
            />
          }
        />
      }
    >
      <ScrollView contentContainerStyle={styles.content}>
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

        <Section title="ListRow / Section">
          <ListRow
            title="可点按行"
            subtitle="点按进入下一页"
            onPress={() => undefined}
          />
          <ListRow title="已选中行" selected onPress={() => undefined} />
          <ListRow title="危险行" destructive onPress={() => undefined} />
          <ListRow title="无操作行" />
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
