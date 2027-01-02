import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  createPlatformUpdateService,
  getCurrentVersion,
} from '../platform/update';
import type { UpdateManifest } from '../services/update/update-manifest';
import type { UpdateCheckOutcome } from '../services/update/update-service';

export interface UpdateDecisionState {
  manifest: UpdateManifest;
  /** Current build is below manifest.minVersionCode: the sheet cannot be dismissed. */
  forced: boolean;
}

export type UpdateCheckStatus = UpdateCheckOutcome['status'];

/**
 * Owns the app-update state for the host shell.
 *
 * Two tiers of prompting:
 * - Optional updates never steal focus on their own: a silent startup
 *   check (plus the service's cached manifest, so throttled/offline
 *   cold starts still know) only arms the weak hint — the floating
 *   hint bar and the badge on 我的 / 关于. Tapping either opens the
 *   update sheet on purpose.
 * - Forced updates keep the blocking sheet, immediately.
 *
 * Closing the hint bar or tapping 稍后 snoozes the bar (7 days, in the
 * service) but keeps the badge; badges clear only when a check
 * reports the build is latest. Manual checks from 关于 always open
 * the sheet directly — that tap is explicit intent.
 */
export function useAppUpdate() {
  const service = useMemo(() => createPlatformUpdateService(), []);
  const [current] = useState(() => getCurrentVersion());
  /** Sheet on screen: forced startups and any user-initiated open. */
  const [decision, setDecision] = useState<UpdateDecisionState | null>(null);
  /** Known applicable update (badge + hint source), sheet or not. */
  const [pendingUpdate, setPendingUpdate] =
    useState<UpdateDecisionState | null>(null);
  const [bannerVisible, setBannerVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;

    // Cached pending update first: badge/hint (or the forced sheet)
    // appear without waiting for the throttled network check.
    void service
      .getPendingUpdate()
      .then((pending) => {
        if (cancelled || !pending) {
          return;
        }
        const state = { manifest: pending.manifest, forced: pending.forced };
        setPendingUpdate(state);
        if (pending.forced) {
          setDecision(state);
        } else if (!pending.snoozed) {
          setBannerVisible(true);
        }
      })
      .catch(() => {
        // Best effort: the silent check below is the fallback.
      });

    const timer = setTimeout(() => {
      void service
        .check()
        .then((outcome) => {
          if (cancelled) {
            return;
          }
          if (outcome.status === 'forced') {
            const state = { manifest: outcome.manifest, forced: true };
            setPendingUpdate(state);
            setDecision(state);
            setBannerVisible(false);
          } else if (outcome.status === 'available') {
            // Weak hint only — no sheet until the user asks for it.
            setPendingUpdate({ manifest: outcome.manifest, forced: false });
            setBannerVisible(true);
          } else if (outcome.status === 'dismissed') {
            setPendingUpdate({ manifest: outcome.manifest, forced: false });
            setBannerVisible(false);
          } else if (outcome.status === 'latest') {
            setPendingUpdate(null);
            setBannerVisible(false);
          }
          // `throttled` / `error`: keep whatever the cache peek found.
        })
        .catch(() => {
          // Silent check: failures must never surface.
        });
    }, 2500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [service]);

  const checkNow = useCallback(async (): Promise<UpdateCheckStatus> => {
    const outcome = await service.check({ manual: true });
    if (outcome.status === 'available' || outcome.status === 'forced') {
      const state = {
        manifest: outcome.manifest,
        forced: outcome.status === 'forced',
      };
      setPendingUpdate(state);
      setDecision(state);
      setBannerVisible(false);
    } else if (outcome.status === 'latest') {
      setPendingUpdate(null);
      setBannerVisible(false);
    }
    return outcome.status;
  }, [service]);

  /** User tapped the hint bar / 关于 row: open the sheet on purpose. */
  const openUpdate = useCallback(() => {
    if (pendingUpdate) {
      setDecision(pendingUpdate);
      setBannerVisible(false);
    }
  }, [pendingUpdate]);

  /** × on the hint bar: snooze the bar for 7 days, keep the badge. */
  const dismissBanner = useCallback(async () => {
    if (pendingUpdate && !pendingUpdate.forced) {
      await service.dismiss(pendingUpdate.manifest.versionCode);
    }
    setBannerVisible(false);
  }, [pendingUpdate, service]);

  /** 稍后 in the sheet: same snooze as the hint bar, badge stays. */
  const dismiss = useCallback(async () => {
    if (decision && !decision.forced) {
      await service.dismiss(decision.manifest.versionCode);
    }
    setBannerVisible(false);
    setDecision(null);
  }, [decision, service]);

  /** Sheet closed without remembering (the installer was launched). */
  const close = useCallback(() => {
    setBannerVisible(false);
    setDecision(null);
  }, []);

  return {
    decision,
    pendingUpdate,
    bannerVisible,
    currentVersionLabel: `v${current.versionName} · ${current.versionCode}`,
    checkNow,
    openUpdate,
    dismissBanner,
    dismiss,
    close,
  };
}
