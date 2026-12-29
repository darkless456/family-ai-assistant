import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  IMAGE_JPEG_QUALITY,
  IMAGE_MAX_LONG_EDGE,
  classifyFile,
  computeTargetSize,
  extensionOf,
  mimeOfFile,
  validateSelectedFile,
} from './preprocess';
import { FileValidationError } from './types';
import type { SelectedFile } from './types';

function file(partial: Partial<SelectedFile>): SelectedFile {
  return { uri: 'file:///tmp/x', ...partial };
}

describe('extensionOf', () => {
  it('extracts lower-cased extensions, ignoring query/fragment', () => {
    expect(extensionOf('photo.JPG')).toBe('jpg');
    expect(extensionOf('file:///a/b/archive.tar.gz')).toBe('gz');
    expect(extensionOf('https://h/x.png?w=100#frag')).toBe('png');
    expect(extensionOf('doc.PDF?download=1')).toBe('pdf');
  });

  it('returns empty when there is no usable extension', () => {
    expect(extensionOf('no-extension')).toBe('');
    expect(extensionOf('file:///dir.with.dots/file')).toBe('');
    expect(extensionOf('https://h/path?x=.png')).toBe('');
    expect(extensionOf('')).toBe('');
  });
});

describe('mimeOfFile', () => {
  it('prefers an explicit mimeType', () => {
    expect(mimeOfFile(file({ name: 'a.png', mimeType: 'image/custom' }))).toBe(
      'image/custom',
    );
  });

  it('infers common mime types from name, then uri', () => {
    expect(mimeOfFile(file({ name: 'a.jpg' }))).toBe('image/jpeg');
    expect(mimeOfFile(file({ name: 'a.JPEG' }))).toBe('image/jpeg');
    expect(mimeOfFile(file({ name: 'a.mp4' }))).toBe('video/mp4');
    expect(mimeOfFile(file({ uri: 'file:///x/report.pdf' }))).toBe(
      'application/pdf',
    );
    expect(mimeOfFile(file({ name: 'notes.md' }))).toBe('text/markdown');
    expect(mimeOfFile(file({ name: 'data.json' }))).toBe('application/json');
  });

  it('falls back to application/octet-stream for unknown types', () => {
    expect(mimeOfFile(file({ name: 'a.bin' }))).toBe('application/octet-stream');
    expect(mimeOfFile(file({}))).toBe('application/octet-stream');
  });
});

describe('classifyFile', () => {
  it('classifies by mime prefix', () => {
    expect(classifyFile(file({ name: 'a.png' }))).toBe('image');
    expect(classifyFile(file({ mimeType: 'video/quicktime' }))).toBe('video');
    expect(classifyFile(file({ name: 'a.pdf' }))).toBe('file');
  });
});

describe('validateSelectedFile', () => {
  it('accepts ordinary files and reports kind/mime', () => {
    const info = validateSelectedFile(file({ name: 'photo.heic', size: 100 }));
    expect(info).toEqual({ kind: 'image', mime: 'image/heic' });
  });

  it('rejects empty uris', () => {
    expect(() => validateSelectedFile({ uri: '' })).toThrow(FileValidationError);
    expect(() => validateSelectedFile({ uri: '' })).toThrow(/uri/);
  });

  it('rejects files over the size limit (default and custom)', () => {
    expect(DEFAULT_MAX_FILE_SIZE_BYTES).toBe(20 * 1024 * 1024);
    expect(() =>
      validateSelectedFile(file({ name: 'a.pdf', size: DEFAULT_MAX_FILE_SIZE_BYTES + 1 })),
    ).toThrow(/too large/);
    // Exactly at the limit is allowed, as is an unknown size.
    expect(() =>
      validateSelectedFile(file({ name: 'a.pdf', size: DEFAULT_MAX_FILE_SIZE_BYTES })),
    ).not.toThrow();
    expect(() =>
      validateSelectedFile(file({ name: 'a.pdf' }), { maxSizeBytes: 10 }),
    ).not.toThrow();
    expect(() =>
      validateSelectedFile(file({ name: 'a.pdf', size: 11 }), { maxSizeBytes: 10 }),
    ).toThrow(/11 bytes exceeds limit 10/);
  });

  it('blocks executable extensions case-insensitively, via name or uri', () => {
    for (const ext of ['exe', 'APK', 'sh', 'bat', 'cmd', 'msi']) {
      expect(
        () => validateSelectedFile(file({ name: `setup.${ext}` })),
        ext,
      ).toThrow(FileValidationError);
    }
    expect(() =>
      validateSelectedFile(file({ uri: 'file:///tmp/tool.exe' })),
    ).toThrow(/Blocked file extension: \.exe/);
    // An explicit mimeType does not smuggle a blocked extension through.
    expect(() =>
      validateSelectedFile(file({ name: 'x.exe', mimeType: 'image/png' })),
    ).toThrow(/Blocked/);
  });
});

describe('computeTargetSize', () => {
  it('leaves images within the long-edge limit untouched', () => {
    expect(computeTargetSize(800, 600)).toEqual({
      width: 800,
      height: 600,
      needsResize: false,
    });
    expect(computeTargetSize(2048, 10).needsResize).toBe(false);
  });

  it('scales down proportionally, rounding and clamping to >=1', () => {
    expect(computeTargetSize(4096, 2048)).toEqual({
      width: 2048,
      height: 1024,
      needsResize: true,
    });
    expect(computeTargetSize(3000, 1000, 2048)).toEqual({
      width: 2048,
      height: 683,
      needsResize: true,
    });
    expect(computeTargetSize(100000, 3, 100)).toEqual({
      width: 100,
      height: 1,
      needsResize: true,
    });
  });

  it('ignores degenerate dimensions', () => {
    expect(computeTargetSize(0, 100)).toEqual({
      width: 0,
      height: 100,
      needsResize: false,
    });
    expect(computeTargetSize(-5, 100).needsResize).toBe(false);
  });

  it('exposes the design defaults', () => {
    expect(IMAGE_MAX_LONG_EDGE).toBe(2048);
    expect(IMAGE_JPEG_QUALITY).toBe(0.8);
  });
});
