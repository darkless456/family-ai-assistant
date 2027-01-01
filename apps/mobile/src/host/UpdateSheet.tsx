import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, useTheme } from '@family-ai/shared-ui';

import {
  apkDownloadUrl,
  apkFileName,
  cancelDownload,
  canInstallApk,
  downloadApk,
  DownloadPausedError,
  installApk,
  openInstallPermissionSettings,
  pauseDownload,
  resumeDownload,
  type DownloadProgress,
  type DownloadedApk,
} from '../platform/update';
import type { UpdateDecisionState } from './useAppUpdate';

export interface UpdateSheetProps {
  decision: UpdateDecisionState | null;
  /** "稍后" for optional updates: remembers the dismissal and closes. */
  onDismiss: () => void | Promise<void>;
  /** Close without remembering (after the installer was launched). */
  onClose: () => void;
}

type Phase = 'info' | 'downloading' | 'paused' | 'ready' | 'error';

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Update prompt + download/install flow. Forced updates (current build
 * below manifest.minVersionCode) cannot be dismissed. The APK is
 * downloaded through gh-relay, SHA-256-verified, then handed to the
 * system installer (which re-checks the signing certificate).
 */
export function UpdateSheet({ decision, onDismiss, onClose }: UpdateSheetProps) {
  const theme = useTheme();
  const [phase, setPhase] = useState<Phase>('info');
  const [progress, setProgress] = useState<DownloadProgress>({
    bytesWritten: 0,
    totalBytes: 0,
  });
  const [error, setError] = useState<string | null>(null);
  const [installHint, setInstallHint] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<DownloadedApk | null>(null);
  const actionRef = useRef<'pause' | 'cancel' | null>(null);

  const manifest = decision?.manifest ?? null;
  const forced = decision?.forced ?? false;

  useEffect(() => {
    setPhase('info');
    setProgress({ bytesWritten: 0, totalBytes: 0 });
    setError(null);
    setInstallHint(null);
    setDownloaded(null);
    actionRef.current = null;
  }, [manifest?.versionCode, manifest?.path]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        backdrop: {
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: theme.spacing.lg,
        },
        scrim: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: theme.color.text.primary,
          opacity: 0.45,
          pointerEvents: 'none' as const,
        },
        card: {
          width: '100%',
          maxWidth: 420,
          backgroundColor: theme.color.surface.sheet,
          borderRadius: theme.radius.sheet,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
          ...theme.elevation.floatingRaised,
        },
        title: { ...theme.typography.title },
        subtitle: { ...theme.typography.caption },
        changelog: {
          ...theme.typography.body,
          color: theme.color.text.secondary,
        },
        changelogBox: { maxHeight: 180 },
        errorText: {
          ...theme.typography.caption,
          color: theme.color.danger.primary,
        },
        hintText: {
          ...theme.typography.caption,
          color: theme.color.accent.ink,
        },
        progressTrack: {
          height: theme.spacing.xs,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color.surface.inset,
          overflow: 'hidden',
        },
        progressFill: {
          height: '100%',
          backgroundColor: theme.color.accent.primary,
        },
        progressLabel: {
          ...theme.typography.caption,
          color: theme.color.text.secondary,
        },
        actions: { gap: theme.spacing.sm },
      }),
    [theme],
  );

  const startDownload = useCallback(async () => {
    if (!manifest) {
      return;
    }
    setPhase('downloading');
    setError(null);
    setInstallHint(null);
    actionRef.current = null;
    try {
      const result = await downloadApk({
        url: apkDownloadUrl(manifest.path),
        fileName: apkFileName(manifest.path),
        expectedSha256: manifest.sha256,
        ...(manifest.sizeBytes !== undefined
          ? { expectedSizeBytes: manifest.sizeBytes }
          : {}),
        onProgress: setProgress,
      });
      setDownloaded(result);
      setPhase('ready');
    } catch (e) {
      if (actionRef.current === 'pause' || e instanceof DownloadPausedError) {
        setPhase('paused');
        return;
      }
      if (actionRef.current === 'cancel') {
        setPhase('info');
        setProgress({ bytesWritten: 0, totalBytes: 0 });
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
      setPhase('error');
    } finally {
      actionRef.current = null;
    }
  }, [manifest]);

  const pause = useCallback(() => {
    actionRef.current = 'pause';
    void pauseDownload();
  }, []);

  const resume = useCallback(async () => {
    setPhase('downloading');
    setError(null);
    actionRef.current = null;
    try {
      const result = await resumeDownload();
      setDownloaded(result);
      setPhase('ready');
    } catch (e) {
      if (actionRef.current === 'pause' || e instanceof DownloadPausedError) {
        setPhase('paused');
        return;
      }
      if (actionRef.current === 'cancel') {
        setPhase('info');
        setProgress({ bytesWritten: 0, totalBytes: 0 });
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
      setPhase('error');
    } finally {
      actionRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    if (phase === 'paused') {
      cancelDownload();
      setPhase('info');
      setProgress({ bytesWritten: 0, totalBytes: 0 });
      return;
    }
    actionRef.current = 'cancel';
    cancelDownload();
  }, [phase]);

  const startInstall = useCallback(async () => {
    if (!downloaded) {
      return;
    }
    setError(null);
    setInstallHint(null);
    try {
      if (!(await canInstallApk())) {
        await openInstallPermissionSettings();
        setInstallHint('请允许「安装未知应用」，返回后点击「安装更新」');
        return;
      }
      await installApk(downloaded.path);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [downloaded, onClose]);

  const effectiveTotal =
    progress.totalBytes > 0
      ? progress.totalBytes
      : (manifest?.sizeBytes ?? 0);
  const percent =
    effectiveTotal > 0
      ? Math.min(
          100,
          Math.round((progress.bytesWritten / effectiveTotal) * 100),
        )
      : null;

  return (
    <Modal
      visible={decision !== null}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!forced) {
          void onDismiss();
        }
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.scrim} />
        {manifest ? (
          <View style={styles.card}>
            <Text style={styles.title}>
              {forced ? '需要升级到新版本' : '发现新版本'}
            </Text>
            <Text style={styles.subtitle}>
              {`v${manifest.versionName}`}
              {manifest.sizeBytes !== undefined
                ? ` · ${formatMb(manifest.sizeBytes)}`
                : ''}
              {forced ? ' · 当前版本过低，必须升级' : ''}
            </Text>
            <ScrollView style={styles.changelogBox}>
              <Text style={styles.changelog}>
                {manifest.changelog.trim() ||
                  '本次更新包含问题修复与体验优化。'}
              </Text>
            </ScrollView>

            {phase === 'downloading' || phase === 'paused' ? (
              <>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${percent ?? 0}%` },
                    ]}
                  />
                </View>
                <Text style={styles.progressLabel}>
                  {phase === 'paused' ? '已暂停 · ' : ''}
                  {formatMb(progress.bytesWritten)}
                  {effectiveTotal > 0 ? ` / ${formatMb(effectiveTotal)}` : ''}
                  {percent !== null ? ` · ${percent}%` : ''}
                </Text>
              </>
            ) : null}
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {installHint ? (
              <Text style={styles.hintText}>{installHint}</Text>
            ) : null}

            <View style={styles.actions}>
              {phase === 'info' ? (
                <>
                  <Button title="立即升级" onPress={() => void startDownload()} />
                  {!forced ? (
                    <Button
                      title="稍后"
                      variant="secondary"
                      onPress={() => void onDismiss()}
                    />
                  ) : null}
                </>
              ) : null}
              {phase === 'downloading' ? (
                <>
                  <Button title="暂停" variant="secondary" onPress={pause} />
                  {!forced ? (
                    <Button title="取消下载" variant="ghost" onPress={cancel} />
                  ) : null}
                </>
              ) : null}
              {phase === 'paused' ? (
                <>
                  <Button title="继续下载" onPress={() => void resume()} />
                  {!forced ? (
                    <Button title="取消下载" variant="ghost" onPress={cancel} />
                  ) : null}
                </>
              ) : null}
              {phase === 'ready' ? (
                <>
                  <Button title="安装更新" onPress={() => void startInstall()} />
                  {!forced ? (
                    <Button
                      title="稍后"
                      variant="secondary"
                      onPress={() => void onDismiss()}
                    />
                  ) : null}
                </>
              ) : null}
              {phase === 'error' ? (
                <>
                  <Button
                    title="重新下载"
                    onPress={() => void startDownload()}
                  />
                  {!forced ? (
                    <Button
                      title="稍后"
                      variant="secondary"
                      onPress={() => void onDismiss()}
                    />
                  ) : null}
                </>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
