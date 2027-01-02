import type { KeyValueStoreAdapter } from '../storage/types';
import {
  decideUpdate,
  parseUpdateManifest,
  type CurrentVersion,
  type UpdateManifest,
} from './update-manifest';

/** Silent (startup) checks run at most once per this interval. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * How long closing the weak hint (or tapping 稍后 in the update sheet)
 * snoozes the *banner* for that version. The passive badge (我的 tab /
 * 关于 row) is not snoozed: it stays until the user upgrades, so a
 * dismissed hint is quiet but never invisible.
 */
export const UPDATE_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

const LAST_CHECK_KEY = 'appUpdate.lastCheckAt';
const DISMISSED_KEY = 'appUpdate.dismissedVersionCode';
const PENDING_MANIFEST_KEY = 'appUpdate.pendingManifest';

/** A cached, still-applicable update found without hitting the network. */
export interface PendingUpdate {
  manifest: UpdateManifest;
  forced: boolean;
  /** User closed the hint for this version within `UPDATE_SNOOZE_MS`. */
  snoozed: boolean;
}

export type UpdateCheckOutcome =
  | { status: 'latest'; current: CurrentVersion }
  | { status: 'available' | 'forced'; current: CurrentVersion; manifest: UpdateManifest }
  | { status: 'dismissed'; current: CurrentVersion; manifest: UpdateManifest }
  | { status: 'throttled'; current: CurrentVersion }
  | { status: 'error'; current: CurrentVersion; message: string };

export interface UpdateServiceDeps {
  storage: KeyValueStoreAdapter;
  getCurrentVersion: () => CurrentVersion;
  /** Fetches and JSON-parses the remote manifest; throws on failure. */
  fetchManifest: () => Promise<unknown>;
  now?: () => number;
}

export interface UpdateService {
  check(options?: { manual?: boolean }): Promise<UpdateCheckOutcome>;
  /**
   * The last fetched update that still applies to this build, or null.
   * Lets the shell show its badge/hint on cold start even when the
   * silent check below is throttled (or the network is unavailable).
   */
  getPendingUpdate(): Promise<PendingUpdate | null>;
  /** Snooze the hint banner for this versionCode for `UPDATE_SNOOZE_MS`. */
  dismiss(versionCode: number): Promise<void>;
}

/**
 * Orchestrates version checks: silent startup checks are throttled to
 * once a day and respect the per-version snooze, manual checks
 * (关于页) always run. Forced updates (current build below the
 * manifest's `minVersionCode`) ignore the snooze. Every fetched
 * applicable manifest is cached so `getPendingUpdate` can resurrect
 * the badge/hint on later cold starts without a network round-trip;
 * a `latest` verdict clears the cache. Failures are reported as
 * `{ status: 'error' }`, never thrown.
 */
export function createUpdateService(deps: UpdateServiceDeps): UpdateService {
  const now = deps.now ?? Date.now;
  let inFlight: Promise<UpdateCheckOutcome> | null = null;

  async function readNumber(key: string): Promise<number | null> {
    try {
      const raw = await deps.storage.getAsync(key);
      if (raw === null) {
        return null;
      }
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

  async function writeNumber(key: string, value: number): Promise<void> {
    try {
      await deps.storage.setAsync(key, String(value));
    } catch {
      // Best effort: a storage failure must not break update checks.
    }
  }

  async function writeString(key: string, value: string): Promise<void> {
    try {
      await deps.storage.setAsync(key, value);
    } catch {
      // Best effort, same as writeNumber.
    }
  }

  /** `<versionCode>:<dismissedAtMs>`; legacy plain-number values read as epoch 0 (snooze long expired). */
  async function readDismissal(): Promise<{ versionCode: number; at: number } | null> {
    try {
      const raw = await deps.storage.getAsync(DISMISSED_KEY);
      if (raw === null) {
        return null;
      }
      const [codePart, atPart] = raw.split(':');
      const versionCode = Number(codePart);
      if (!Number.isFinite(versionCode)) {
        return null;
      }
      const at = atPart !== undefined ? Number(atPart) : 0;
      return { versionCode, at: Number.isFinite(at) ? at : 0 };
    } catch {
      return null;
    }
  }

  async function isSnoozed(manifest: UpdateManifest, at: number): Promise<boolean> {
    const dismissal = await readDismissal();
    return (
      dismissal !== null &&
      dismissal.versionCode === manifest.versionCode &&
      at >= dismissal.at &&
      at - dismissal.at < UPDATE_SNOOZE_MS
    );
  }

  async function cacheManifest(manifest: UpdateManifest): Promise<void> {
    await writeString(PENDING_MANIFEST_KEY, JSON.stringify(manifest));
  }

  async function clearCachedManifest(): Promise<void> {
    try {
      await deps.storage.deleteAsync(PENDING_MANIFEST_KEY);
    } catch {
      // Best effort: a stale cache entry is re-validated on read anyway.
    }
  }

  /** Cached manifest still newer than this build, regardless of snooze. */
  async function readPendingManifest(): Promise<UpdateManifest | null> {
    try {
      const raw = await deps.storage.getAsync(PENDING_MANIFEST_KEY);
      if (raw === null) {
        return null;
      }
      const parsed = parseUpdateManifest(JSON.parse(raw) as unknown);
      if (!parsed || decideUpdate(deps.getCurrentVersion(), parsed).kind === 'latest') {
        await clearCachedManifest();
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async function doCheck(manual: boolean): Promise<UpdateCheckOutcome> {
    const current = deps.getCurrentVersion();
    const at = now();

    if (!manual) {
      const last = await readNumber(LAST_CHECK_KEY);
      if (last !== null && at >= last && at - last < UPDATE_CHECK_INTERVAL_MS) {
        return { status: 'throttled', current };
      }
      // Record the attempt up front so failures don't cause retry storms.
      await writeNumber(LAST_CHECK_KEY, at);
    }

    let manifest: UpdateManifest;
    try {
      const parsed = parseUpdateManifest(await deps.fetchManifest());
      if (!parsed) {
        throw new Error('更新信息格式不正确');
      }
      manifest = parsed;
    } catch (error) {
      return {
        status: 'error',
        current,
        message: error instanceof Error ? error.message : String(error),
      };
    }

    if (manual) {
      await writeNumber(LAST_CHECK_KEY, at);
    }

    const decision = decideUpdate(current, manifest);
    if (decision.kind === 'latest') {
      await clearCachedManifest();
      return { status: 'latest', current };
    }
    // Cache before the snooze verdict so the passive badge survives
    // even when this check reports `dismissed`.
    await cacheManifest(manifest);
    // The snooze only quiets silent checks; an explicit manual check
    // in 关于 always surfaces the update.
    if (decision.kind === 'available' && !manual && (await isSnoozed(manifest, at))) {
      return { status: 'dismissed', current, manifest };
    }
    return { status: decision.kind, current, manifest };
  }

  return {
    check(options) {
      if (inFlight) {
        return inFlight;
      }
      inFlight = doCheck(options?.manual ?? false).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
    async getPendingUpdate() {
      const manifest = await readPendingManifest();
      if (!manifest) {
        return null;
      }
      const decision = decideUpdate(deps.getCurrentVersion(), manifest);
      if (decision.kind === 'latest') {
        return null;
      }
      return {
        manifest,
        forced: decision.kind === 'forced',
        snoozed:
          decision.kind !== 'forced' && (await isSnoozed(manifest, now())),
      };
    },
    async dismiss(versionCode) {
      await writeString(DISMISSED_KEY, `${versionCode}:${now()}`);
    },
  };
}
