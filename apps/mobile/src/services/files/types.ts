/**
 * File implementation-internal types (adapters, stores, errors).
 * Plugin-facing contracts live in @family-ai/plugin-sdk.
 */
export type {
  AttachmentKind,
  FileServiceContract,
  SelectedFile,
  StoredAttachment,
} from '@family-ai/plugin-sdk';

import type { AttachmentKind, StoredAttachment } from '@family-ai/plugin-sdk';

export interface FilePickerAdapter {
  pickImages(): Promise<import('@family-ai/plugin-sdk').SelectedFile[]>;
  pickDocument(): Promise<import('@family-ai/plugin-sdk').SelectedFile[]>;
}

export interface ImageCompressionOptions {
  maxLongEdge: number;
  /** JPEG quality in [0, 1]. */
  quality: number;
}

export interface CompressedImage {
  uri: string;
  width: number;
  height: number;
  size?: number;
}

export interface ImageCompressorAdapter {
  compressImage(
    uri: string,
    options: ImageCompressionOptions,
  ): Promise<CompressedImage>;
}

export interface FileHasherAdapter {
  hashFile(uri: string): Promise<string>;
}

/** Reads a stored private file as base64 (for gateway data URLs). */
export interface FileReaderAdapter {
  readAsBase64(uri: string): Promise<string>;
}

export interface FileStorerAdapter {
  storeFile(
    uri: string,
    kind: AttachmentKind,
  ): Promise<{ localPath: string; uri: string }>;
}

export interface AttachmentStore {
  save(attachment: StoredAttachment): Promise<void>;
  findByHash(hash: string): Promise<StoredAttachment | null>;
}

export class FileServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileServiceError';
  }
}

export class FileValidationError extends FileServiceError {
  constructor(message: string) {
    super(message);
    this.name = 'FileValidationError';
  }
}
