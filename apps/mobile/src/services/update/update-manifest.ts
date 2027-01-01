/**
 * Update manifest (`version.json`, published as a GitHub Release asset by
 * CI) parsing and version comparison. Kept pure so the rules can be unit
 * tested without any platform imports.
 */

export interface CurrentVersion {
  versionName: string;
  versionCode: number;
}

export interface UpdateManifest {
  versionCode: number;
  versionName: string;
  /** Repository-relative download path: owner/repo/releases/download/<tag>/<asset>. */
  path: string;
  sha256: string;
  sizeBytes?: number;
  /** Builds below this versionCode must upgrade. Defaults to 1 (no forcing). */
  minVersionCode: number;
  changelog: string;
}

export type UpdateDecision =
  | { kind: 'latest' }
  | { kind: 'available' | 'forced'; manifest: UpdateManifest };

const SHA256_RE = /^[0-9a-f]{64}$/;
const SEGMENT_RE = /^[\w.+-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** `v0.1.3` -> `0.1.3`; anything else is returned trimmed, unchanged. */
export function normalizeVersionName(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith('v') && /\d/.test(trimmed[1] ?? '')
    ? trimmed.slice(1)
    : trimmed;
}

function isValidManifestPath(path: string): boolean {
  const parts = path.split('/');
  if (parts.length !== 6) {
    return false;
  }
  if (parts[2] !== 'releases' || parts[3] !== 'download') {
    return false;
  }
  return parts.every(
    (part) =>
      part !== '' &&
      part !== '.' &&
      part !== '..' &&
      SEGMENT_RE.test(part),
  ) && parts[5].toLowerCase().endsWith('.apk');
}

/**
 * Validate an untrusted manifest payload. Returns null for anything that
 * does not match the expected shape exactly — a malformed manifest must
 * never turn into a bogus update prompt.
 */
export function parseUpdateManifest(input: unknown): UpdateManifest | null {
  if (!isRecord(input)) {
    return null;
  }
  if (!isPositiveInt(input.versionCode)) {
    return null;
  }
  if (typeof input.versionName !== 'string' || input.versionName.trim() === '') {
    return null;
  }
  if (typeof input.path !== 'string' || !isValidManifestPath(input.path)) {
    return null;
  }
  if (typeof input.sha256 !== 'string' || !SHA256_RE.test(input.sha256.toLowerCase())) {
    return null;
  }
  if (input.sizeBytes !== undefined && !isPositiveInt(input.sizeBytes)) {
    return null;
  }
  if (input.minVersionCode !== undefined && !isPositiveInt(input.minVersionCode)) {
    return null;
  }
  if (input.changelog !== undefined && typeof input.changelog !== 'string') {
    return null;
  }
  return {
    versionCode: input.versionCode,
    versionName: normalizeVersionName(input.versionName),
    path: input.path,
    sha256: input.sha256.toLowerCase(),
    ...(input.sizeBytes !== undefined ? { sizeBytes: input.sizeBytes } : {}),
    minVersionCode:
      input.minVersionCode !== undefined ? input.minVersionCode : 1,
    changelog: input.changelog !== undefined ? input.changelog : '',
  };
}

function parseVersionParts(version: string): number[] {
  return normalizeVersionName(version)
    .split('.')
    .slice(0, 3)
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

/** Numeric compare of dotted versions (`0.1.10` > `0.1.3`). */
export function compareVersionNames(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/**
 * Decide whether `current` should upgrade to `manifest`. The monotonic
 * CI run-number versionCode is the primary key; versionName breaks ties
 * (e.g. a re-run of the same release workflow). A build below
 * `minVersionCode` is forced, provided an upgrade actually exists.
 */
export function decideUpdate(
  current: CurrentVersion,
  manifest: UpdateManifest,
): UpdateDecision {
  const newer =
    manifest.versionCode > current.versionCode ||
    (manifest.versionCode === current.versionCode &&
      compareVersionNames(manifest.versionName, current.versionName) > 0);
  if (!newer) {
    return { kind: 'latest' };
  }
  return current.versionCode < manifest.minVersionCode
    ? { kind: 'forced', manifest }
    : { kind: 'available', manifest };
}
