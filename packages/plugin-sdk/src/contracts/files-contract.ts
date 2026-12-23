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
}
