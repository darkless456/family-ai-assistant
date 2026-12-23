import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

import { HOST_SDK_VERSION, PluginRegistry } from '@family-ai/host-core';

// Minimal host shell placeholder: the contract/core layer is wired and
// type-checked here; the full host UI (dashboard, plugin manager) and
// Expo Router assembly land in the next stage.
const registry = new PluginRegistry({ hostSdkVersion: HOST_SDK_VERSION });

export default function App() {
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: '600',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#555',
    textAlign: 'center',
  },
});
