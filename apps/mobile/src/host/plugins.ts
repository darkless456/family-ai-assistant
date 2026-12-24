import { aiChatPlugin } from '@family-ai/ai-chat';
import type { FamilyPlugin } from '@family-ai/plugin-sdk';

/**
 * Built-in (compile-time) plugin assembly for phase 1.
 * The host only ever touches these `FamilyPlugin` objects, never plugin
 * internals (conventions §2).
 */
export const builtinPlugins: FamilyPlugin[] = [aiChatPlugin];
