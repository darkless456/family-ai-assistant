/**
 * @family-ai/plugin-sdk — host/plugin contract leaf package.
 * Plugins depend only on this package; it has no runtime dependencies
 * on host implementations (react is a peer for component types only).
 */

/** Plugin SDK version. Hosts expose it as their supported SDK version. */
export const PLUGIN_SDK_VERSION = '0.1.0';

export * from './contracts/storage-contract';
export * from './contracts/ai-contract';
export * from './contracts/files-contract';
export * from './contracts/notify-contract';
export * from './plugin-types';
export * from './intents';
