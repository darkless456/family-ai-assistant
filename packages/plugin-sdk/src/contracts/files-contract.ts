export type AttachmentKind = 'image' | 'file' | 'video';

export interface SelectedFile {
  uri: string;
  name?: string;
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
}

export interface StoredAttachment {
  id: string;
  kind: AttachmentKind;
  mime: string;
  size: number;
  localPath: string;
  uri?: string;
  name?: string;
  hash: string;
  thumbUri?: string;
  width?: number;
  height?: number;
  createdAt: number;
}

/** Plugin-facing file capability (picking + preparation, via adapters). */
export interface FileServiceContract {
  pickImages(): Promise<SelectedFile[]>;
  pickDocument(): Promise<SelectedFile[]>;
  prepareAttachment(file: SelectedFile): Promise<StoredAttachment>;
  /**
   * Reads a previously prepared attachment (app-private storage only)
   * as a `data:<mime>;base64,…` URL for gateway `image_url`/`file`
   * content parts. Plugins never read the filesystem directly; the
   * host owns the files and refuses paths outside its private
   * attachment store. Rejects when the file is gone or unreadable.
   */
  readAsDataUrl(attachment: StoredAttachment): Promise<string>;
}
