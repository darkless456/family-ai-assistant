import type { FamilyPlugin } from '@family-ai/plugin-sdk';

import { ChatScreen } from './components/ChatScreen';
import { HomeCard } from './components/HomeCard';
import { SettingsScreen } from './components/SettingsScreen';
import { clearRuntimeCtx, setRuntimeCtx } from './runtime';

/**
 * `ai-chat` plugin manifest (design §3). P0 declares only `ai.use`; the
 * host route assembler passes `ctx` as a prop, and `init` keeps a fallback
 * holder for slots whose assemblers have not landed yet (design §10).
 */
export const aiChatPlugin: FamilyPlugin = {
  manifest: {
    id: 'ai-chat',
    name: 'AI 聊天',
    version: '0.1.0',
    sdkRange: '>=0.1.0 <1.0.0',
    icon: 'message-circle',
    permissions: ['ai.use'],
    slots: {
      route: ChatScreen,
      settings: SettingsScreen,
      homeCard: HomeCard,
      quickAction: { id: 'ask', label: '问问管家', icon: 'message-circle' },
      shareTarget: true,
    },
  },
  init(ctx) {
    setRuntimeCtx(ctx);
    // P1: subscribe to `ai.ask` here (design §9) once the host intent
    // disposal defect (design §12 item 6) is fixed.
  },
  dispose() {
    clearRuntimeCtx();
  },
};
