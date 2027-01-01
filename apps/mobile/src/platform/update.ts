/**
 * Platform binding for app self-updates: current version (expo-application),
 * manifest fetch (via gh-relay), APK download with pause/resume + SHA-256
 * verification (expo-file-system / expo-crypto), and the Android installer
 * bridge (native UpdateInstaller module).
 */
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { NativeModules, Platform } from 'react-native';

import type {
  CurrentVersion,
} from '../services/update/update-manifest';
import {
  createUpdateService,
  type UpdateService,
} from '../services/update/update-service';
import { createKeyValueAdapter } from './adapters';

export const UPDATE_BASE_URL = 'https://gh.self-media.org';
export const UPDATE_REPOSITORY_PATH = 'darkless456/family-ai-assistant';
export const UPDATE_MANIFEST_URL =
  `${UPDATE_BASE_URL}/${UPDATE_REPOSITORY_PATH}` +
  '/releases/latest/download/version.json';

/** Shown in 关于 and used for update comparisons. */
export function getCurrentVersion(): CurrentVersion {
  return {
    versionName: Application.nativeApplicationVersion?.trim() || '0.0.0',
    versionCode:
      Number.parseInt(Application.nativeBuildVersion ?? '', 10) || 0,
  };
}

export async function fetchUpdateManifest(): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(UPDATE_MANIFEST_URL, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`更新信息请求失败（${response.status}）`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function createPlatformUpdateService(): UpdateService {
  return createUpdateService({
    storage: createKeyValueAdapter(),
    getCurrentVersion,
    fetchManifest: fetchUpdateManifest,
  });
}

export function apkDownloadUrl(manifestPath: string): string {
  return `${UPDATE_BASE_URL}/${manifestPath}`;
}

export function apkFileName(manifestPath: string): string {
  return manifestPath.split('/').pop() ?? 'update.apk';
}

// ---------------------------------------------------------------------------
// Download (pause / resume within the session, verified before install)
// ---------------------------------------------------------------------------

export interface DownloadProgress {
  bytesWritten: number;
  totalBytes: number;
}

export interface DownloadedApk {
  uri: string;
  /** Filesystem path handed to the native installer. */
  path: string;
}

/** Thrown (as a resolution, not a failure) when a download is paused. */
export class DownloadPausedError extends Error {
  constructor() {
    super('下载已暂停');
    this.name = 'DownloadPausedError';
  }
}

interface ActiveDownload {
  task: ReturnType<typeof File.createDownloadTask>;
  expectedSha256: string;
  expectedSizeBytes?: number;
}

let activeDownload: ActiveDownload | null = null;

async function verifyDownloadedApk(
  file: File,
  expectedSha256: string,
  expectedSizeBytes?: number,
): Promise<void> {
  if (expectedSizeBytes !== undefined && file.size !== expectedSizeBytes) {
    file.delete();
    throw new Error(
      `下载不完整（${file.size} / ${expectedSizeBytes} 字节），请重新下载`,
    );
  }
  const bytes = await file.bytes();
  const digest = await Crypto.digest(
    Crypto.CryptoDigestAlgorithm.SHA256,
    bytes,
  );
  const hex = Array.from(
    new Uint8Array(digest),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  if (hex !== expectedSha256.toLowerCase()) {
    file.delete();
    throw new Error('下载文件校验失败，请重新下载');
  }
}

function toDownloadedApk(file: File): DownloadedApk {
  return {
    uri: file.uri,
    path: decodeURIComponent(file.uri.replace(/^file:\/\//, '')),
  };
}

export async function downloadApk(options: {
  url: string;
  fileName: string;
  expectedSha256: string;
  expectedSizeBytes?: number;
  onProgress?: (progress: DownloadProgress) => void;
}): Promise<DownloadedApk> {
  const destination = new File(Paths.cache, options.fileName);
  if (destination.exists) {
    destination.delete();
  }
  const task = File.createDownloadTask(options.url, destination, {
    onProgress: ({ bytesWritten, totalBytes }) =>
      options.onProgress?.({ bytesWritten, totalBytes }),
  });
  activeDownload = {
    task,
    expectedSha256: options.expectedSha256,
    ...(options.expectedSizeBytes !== undefined
      ? { expectedSizeBytes: options.expectedSizeBytes }
      : {}),
  };
  const file = await task.downloadAsync();
  if (!file) {
    throw new DownloadPausedError();
  }
  await verifyDownloadedApk(
    file,
    options.expectedSha256,
    options.expectedSizeBytes,
  );
  activeDownload = null;
  return toDownloadedApk(file);
}

export async function pauseDownload(): Promise<void> {
  await activeDownload?.task.pauseAsync();
}

export async function resumeDownload(): Promise<DownloadedApk> {
  if (!activeDownload || activeDownload.task.state !== 'paused') {
    throw new Error('没有可继续的下载');
  }
  const file = await activeDownload.task.resumeAsync();
  if (!file) {
    throw new DownloadPausedError();
  }
  const { expectedSha256, expectedSizeBytes } = activeDownload;
  await verifyDownloadedApk(file, expectedSha256, expectedSizeBytes);
  activeDownload = null;
  return toDownloadedApk(file);
}

export function cancelDownload(): void {
  activeDownload?.task.cancel();
  activeDownload = null;
}

// ---------------------------------------------------------------------------
// Install (native UpdateInstaller module, Android only)
// ---------------------------------------------------------------------------

interface UpdateInstallerModule {
  canInstall(): Promise<boolean>;
  openInstallSettings(): Promise<void>;
  installApk(path: string): Promise<boolean>;
}

function nativeInstaller(): UpdateInstallerModule {
  if (Platform.OS !== 'android') {
    throw new Error('仅支持 Android 应用内安装更新');
  }
  const mod = NativeModules.UpdateInstaller as
    | UpdateInstallerModule
    | undefined;
  if (!mod) {
    throw new Error('当前版本不支持应用内安装');
  }
  return mod;
}

export async function canInstallApk(): Promise<boolean> {
  return nativeInstaller().canInstall();
}

export async function openInstallPermissionSettings(): Promise<void> {
  return nativeInstaller().openInstallSettings();
}

export async function installApk(path: string): Promise<boolean> {
  return nativeInstaller().installApk(path);
}
