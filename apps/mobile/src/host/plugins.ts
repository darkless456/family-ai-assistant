import type { FamilyPlugin } from '@family-ai/plugin-sdk';

/**
 * Built-in (compile-time) plugin assembly for phase 1.
 * The host only ever touches these `FamilyPlugin` objects, never plugin
 * internals (conventions §2).
 */
export const builtinPlugins: FamilyPlugin[] = [
  // The `ai-chat` plugin registers here once it lands in plugins/ai-chat
  // (see docs/2026-12-24-ai-chat-plugin-design.md).
];
