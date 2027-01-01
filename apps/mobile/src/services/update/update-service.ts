import type { KeyValueStoreAdapter } from '../storage/types';
import {
  decideUpdate,
  parseUpdateManifest,
  type CurrentVersion,
  type UpdateManifest,
} from './update-manifest';

/** Silent (startup) checks run at most once per this interval. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

const LAST_CHECK_KEY = 'appUpdate.lastCheckAt';
const DISMISSED_KEY = 'appUpdate.dismissedVersionCode';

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
  /** Remember that the user tapped "稍后" for this versionCode. */
  dismiss(versionCode: number): Promise<void>;
}

/**
 * Orchestrates version checks: silent startup checks are throttled to
 * once a day and respect the per-version dismissal, manual checks
 * (关于页) always run. Forced updates (current build below the
 * manifest's `minVersionCode`) ignore dismissal. Failures are reported
 * as `{ status: 'error' }`, never thrown.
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
      return { status: 'latest', current };
    }
    // Dismissal only quiets silent checks; an explicit manual check in
    // 关于 always surfaces the update.
    if (decision.kind === 'available' && !manual) {
      const dismissed = await readNumber(DISMISSED_KEY);
      if (dismissed === manifest.versionCode) {
        return { status: 'dismissed', current, manifest };
      }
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
    async dismiss(versionCode) {
      await writeNumber(DISMISSED_KEY, versionCode);
    },
  };
}
