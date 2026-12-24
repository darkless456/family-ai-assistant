import type { PluginContext } from '@family-ai/plugin-sdk';

/**
 * Fallback ctx holder (design §10). The host route assembler passes `ctx`
 * as a prop, which always wins; the holder only covers slots whose host
 * assemblers have not landed yet (`settings`/`homeCard`). Remove once
 * those assemblers pass ctx like `PluginRouteHost` does.
 */
let runtimeCtx: PluginContext | null = null;

export function setRuntimeCtx(ctx: PluginContext): void {
  runtimeCtx = ctx;
}

export function clearRuntimeCtx(): void {
  runtimeCtx = null;
}

export function getRuntimeCtx(): PluginContext | null {
  return runtimeCtx;
}

/** Prefer the assembler-provided ctx, fall back to the `init` holder. */
export function usePluginCtx(
  propCtx?: PluginContext | null,
): PluginContext | null {
  return propCtx ?? runtimeCtx;
}
