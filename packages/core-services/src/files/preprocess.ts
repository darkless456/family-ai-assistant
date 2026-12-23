import {
  AttachmentKind,
  FileValidationError,
  SelectedFile,
} from './types';

/** Design defaults: long edge <= 2048px, JPEG quality ~0.8. */
export const IMAGE_MAX_LONG_EDGE = 2048;
export const IMAGE_JPEG_QUALITY = 0.8;
export const DEFAULT_MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  zip: 'application/zip',
};

const BLOCKED_EXTENSIONS = new Set(['exe', 'apk', 'sh', 'bat', 'cmd', 'msi']);

export function extensionOf(nameOrUri: string): string {
  const clean = nameOrUri.split('?')[0].split('#')[0];
  const lastDot = clean.lastIndexOf('.');
  const lastSlash = clean.lastIndexOf('/');
  if (lastDot === -1 || lastDot < lastSlash) {
    return '';
  }
  return clean.slice(lastDot + 1).toLowerCase();
}

export function mimeOfFile(file: SelectedFile): string {
  if (file.mimeType) {
    return file.mimeType;
  }
  const ext = extensionOf(file.name ?? file.uri);
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
}

export function classifyFile(file: SelectedFile): AttachmentKind {
  const mime = mimeOfFile(file);
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime.startsWith('video/')) {
    return 'video';
  }
  return 'file';
}

export interface ValidatedFileInfo {
  kind: AttachmentKind;
  mime: string;
}

export function validateSelectedFile(
  file: SelectedFile,
  options?: { maxSizeBytes?: number },
): ValidatedFileInfo {
  if (!file.uri) {
    throw new FileValidationError('File uri must not be empty');
  }
  const maxSizeBytes = options?.maxSizeBytes ?? DEFAULT_MAX_FILE_SIZE_BYTES;
  if (file.size !== undefined && file.size > maxSizeBytes) {
    throw new FileValidationError(
      `File too large: ${file.size} bytes exceeds limit ${maxSizeBytes}`,
    );
  }
  const ext = extensionOf(file.name ?? file.uri);
  if (BLOCKED_EXTENSIONS.has(ext)) {
    throw new FileValidationError(`Blocked file extension: .${ext}`);
  }
  return { kind: classifyFile(file), mime: mimeOfFile(file) };
}

export interface TargetSize {
  width: number;
  height: number;
  needsResize: boolean;
}

export function computeTargetSize(
  width: number,
  height: number,
  maxLongEdge: number = IMAGE_MAX_LONG_EDGE,
): TargetSize {
  if (width <= 0 || height <= 0) {
    return { width, height, needsResize: false };
  }
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width, height, needsResize: false };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    needsResize: true,
  };
}
