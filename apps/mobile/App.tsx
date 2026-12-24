import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

import { ThemeProvider, useTheme } from '@family-ai/shared-ui';

import { HOST_SDK_VERSION, PluginRegistry } from './src/core';

// Minimal host shell placeholder: the contract/core layer is wired and
// type-checked here; the full host UI (dashboard, plugin manager) and
// Expo Router assembly land in the next stage.
const registry = new PluginRegistry({ hostSdkVersion: HOST_SDK_VERSION });

function HostPlaceholder() {
  const theme = useTheme();
  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.color.background,
      alignItems: 'center',
      justifyContent: 'center',
      padding: theme.spacing.lg,
    },
    title: {
      color: theme.color.text.primary,
      fontSize: theme.fontSize.lg,
      fontWeight: '600',
      marginBottom: theme.spacing.sm,
    },
    subtitle: {
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.sm,
      textAlign: 'center',
    },
  });

  return (
    <View style={styles.container}>
      <Text style={styles.title}>家庭AI管家</Text>
      <Text style={styles.subtitle}>
        宿主契约与 Core 服务已就绪，当前已注册插件：{registry.listPlugins().length}
      </Text>
      <StatusBar style="auto" />
    </View>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <HostPlaceholder />
    </ThemeProvider>
  );
}
