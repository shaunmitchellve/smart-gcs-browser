export type ItemType = 'file' | 'folder';

export interface GCSFile {
    name: string;
    id: string;
    size: string;
    contentType: string;
    updated: string;
    timeCreated: string;
    metadata?: {
        [key: string]: string;
    };
}

export interface FileSystemItem {
  id: string; // For GCS, this is the full path (e.g., "folder/file.txt")
  parentId: string | null; // The parent prefix
  name: string;
  type: ItemType;
  size?: number; // bytes
  createdAt: string;
  modifiedAt: string;
  metadata: Record<string, string>;
  tags: string[];
  contentType?: string;
}

export type ViewMode = 'grid' | 'list';

export type SortField = 'name' | 'modifiedAt' | 'size' | 'type';
export type SortOrder = 'asc' | 'desc';

export interface SortConfig {
  field: SortField;
  order: SortOrder;
}

export interface GeneratedMetadata {
  summary?: string;
  suggestedTags: string[];
  suggestedMetadata: Record<string, string>;
}

export interface GCSSettings {
  bucketName: string;
  accessToken: string;
}