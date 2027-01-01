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
 * Owns the app-update state for the host shell: one silent check shortly
 * after launch, manual checks from 关于, and the update sheet decision.
 */
export function useAppUpdate() {
  const service = useMemo(() => createPlatformUpdateService(), []);
  const [current] = useState(() => getCurrentVersion());
  const [decision, setDecision] = useState<UpdateDecisionState | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      void service
        .check()
        .then((outcome) => {
          if (outcome.status === 'available' || outcome.status === 'forced') {
            setDecision({
              manifest: outcome.manifest,
              forced: outcome.status === 'forced',
            });
          }
        })
        .catch(() => {
          // Silent check: failures must never surface.
        });
    }, 2500);
    return () => clearTimeout(timer);
  }, [service]);

  const checkNow = useCallback(async (): Promise<UpdateCheckStatus> => {
    const outcome = await service.check({ manual: true });
    if (outcome.status === 'available' || outcome.status === 'forced') {
      setDecision({
        manifest: outcome.manifest,
        forced: outcome.status === 'forced',
      });
    }
    return outcome.status;
  }, [service]);

  const dismiss = useCallback(async () => {
    if (decision && !decision.forced) {
      await service.dismiss(decision.manifest.versionCode);
    }
    setDecision(null);
  }, [decision, service]);

  const close = useCallback(() => {
    setDecision(null);
  }, []);

  return {
    decision,
    currentVersionLabel: `v${current.versionName} · ${current.versionCode}`,
    checkNow,
    dismiss,
    close,
  };
}
