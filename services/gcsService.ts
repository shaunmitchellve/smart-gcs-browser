import type { FileSystemItem, GCSSettings, GCSFile } from "../lib/types";

const BASE_URL = "https://storage.googleapis.com/storage/v1/b";
const UPLOAD_URL = "https://storage.googleapis.com/upload/storage/v1/b";

// Helper to handle GCS API errors
const handleResponse = async (response: Response) => {
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`GCS API Error (${response.status}): ${text}`);
    }
    if (response.status === 204) {
        return;
    }
    return response.json();
};

// Helper to handle pagination
const listAll = async (url: string, settings: GCSSettings): Promise<(GCSFile | string)[]> => {
  let results: (GCSFile | string)[] = [];
  let pageToken: string | undefined = undefined;

  do {
    const fullUrl = pageToken ? `${url}&pageToken=${pageToken}` : url;
    const response = await fetch(fullUrl, {
      headers: { Authorization: `Bearer ${settings.accessToken}` },
    });
    const data = await handleResponse(response);
    
    if (data.items) {
      results = results.concat(data.items);
    }
    if(data.prefixes) {
      results = results.concat(data.prefixes);
    }
    
    pageToken = data.nextPageToken;
  } while (pageToken);

  return results;
};


export const GcsService = {
  
  async listItems(settings: GCSSettings, prefix: string = ""): Promise<FileSystemItem[]> {
    // List objects with delimiter to simulate folders
    const url = `${BASE_URL}/${settings.bucketName}/o?delimiter=/&prefix=${encodeURIComponent(prefix)}&fields=items(name,id,size,contentType,updated,timeCreated,metadata),prefixes,nextPageToken`;
    
    const items = await listAll(url, settings);

    const results: FileSystemItem[] = [];

    // 1. Process "Folders" (Prefixes)
    const prefixes = items.filter((item): item is string => typeof item === 'string');
    prefixes.forEach((p: string) => {
        // prefix is usually "folder/"
        const name = p.split('/').filter(Boolean).pop() || p;
        results.push({
          id: p, // ID is the full prefix
          parentId: prefix || null,
          name: name,
          type: 'folder',
          createdAt: '', // Folders are virtual
          modifiedAt: '',
          metadata: {},
          tags: []
        });
      });

    // 2. Process Files (Items)
    const files = items.filter((item): item is GCSFile => typeof item === 'object');
    files.forEach((item: GCSFile) => {
        // Filter out the "folder placeholder" object itself if it exists
        if (item.name === prefix) return;

        const name = item.name.split('/').pop() || item.name;
        
        // Extract tags from metadata if they exist (custom convention: tags separated by comma)
        const tags = item.metadata?.tags ? item.metadata.tags.split(',') : [];
        const customMeta = { ...(item.metadata || {}) };
        delete customMeta.tags; // separate tags from raw metadata for UI

        results.push({
          id: item.name,
          parentId: prefix || null,
          name: name,
          type: 'file',
          size: parseInt(item.size),
          contentType: item.contentType,
          createdAt: item.timeCreated,
          modifiedAt: item.updated,
          metadata: customMeta,
          tags: tags
        });
      });

    return results;
  },

  async searchItems(settings: GCSSettings, query: string): Promise<FileSystemItem[]> {
    // WARNING: This is a slow operation on large buckets as it lists all objects and prefixes.
    const filesUrl = `${BASE_URL}/${settings.bucketName}/o?fields=items(name,id,size,contentType,updated,timeCreated,metadata),nextPageToken`;
    const foldersUrl = `${BASE_URL}/${settings.bucketName}/o?delimiter=/&fields=prefixes,nextPageToken`;

    const [files, folders] = await Promise.all([
      listAll(filesUrl, settings),
      listAll(foldersUrl, settings)
    ]);
    
    const q = query.toLowerCase();
    const resultMap = new Map<string, FileSystemItem>();

    // Process Files
    const fileItems = files.filter((item): item is GCSFile => typeof item === 'object' && !item.name.endsWith('/'));
    fileItems.forEach((item: GCSFile) => {
        const name = item.name.split('/').pop() || item.name;
        const tags = item.metadata?.tags ? item.metadata.tags.split(',') : [];
        const customMeta = { ...(item.metadata || {}) };
        delete customMeta.tags;

        const inName = name.toLowerCase().includes(q);
        const inTags = tags.some((tag: string) => tag.toLowerCase().includes(q));
        const inMetadata = Object.values(customMeta).some(value => 
          typeof value === 'string' && value.toLowerCase().includes(q)
        );

        if (inName || inTags || inMetadata) {
          const resultItem: FileSystemItem = {
            id: item.name,
            parentId: item.name.substring(0, item.name.lastIndexOf('/') + 1) || null,
            name: name,
            type: 'file',
            size: parseInt(item.size),
            contentType: item.contentType,
            createdAt: item.timeCreated,
            modifiedAt: item.updated,
            metadata: customMeta,
            tags: tags
          };
          resultMap.set(resultItem.id, resultItem);
        }
      });

    // Process Folders
    const folderItems = folders.filter((item): item is string => typeof item === 'string');
    folderItems.forEach((p: string) => {
        const name = p.split('/').filter(Boolean).pop() || p;
        if (name.toLowerCase().includes(q)) {
          const resultItem: FileSystemItem = {
            id: p,
            parentId: p.substring(0, p.lastIndexOf('/')),
            name: name,
            type: 'folder',
            createdAt: '',
            modifiedAt: '',
            metadata: {},
            tags: []
          };
          resultMap.set(resultItem.id, resultItem);
        }
      });

    return Array.from(resultMap.values());
  },

  async createFolder(settings: GCSSettings, path: string) {
    // GCS doesn't have folders, so we create a 0-byte object ending in /
    const url = `${UPLOAD_URL}/${settings.bucketName}/o?uploadType=media&name=${encodeURIComponent(path)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': '0'
      }
    });
    return handleResponse(response);
  },

  async uploadFile(settings: GCSSettings, file: File, path: string) {
    // Simple upload (media)
    const url = `${UPLOAD_URL}/${settings.bucketName}/o?uploadType=media&name=${encodeURIComponent(path)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.accessToken}`,
        'Content-Type': file.type
      },
      body: file
    });
    return handleResponse(response);
  },

  async deleteItem(settings: GCSSettings, item: FileSystemItem) {
    if (item.type === 'folder') {
      const url = `${BASE_URL}/${settings.bucketName}/o?prefix=${encodeURIComponent(item.id)}`;
      const items = await listAll(url, settings);
      const promises = items
        .filter((i): i is GCSFile => typeof i === 'object')
        .map((i: GCSFile) => this.deleteItem(settings, { id: i.name, name: i.name, type: 'file' } as FileSystemItem));
      await Promise.all(promises);
    } else {
      const url = `${BASE_URL}/${settings.bucketName}/o/${encodeURIComponent(item.id)}`;
      const response = await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${settings.accessToken}` }
      });
      return handleResponse(response);
    }
  },

  async updateMetadata(settings: GCSSettings, objectName: string, metadata: Record<string, string | null>, tags: string[]) {
    const url = `${BASE_URL}/${settings.bucketName}/o/${encodeURIComponent(objectName)}`;
    
    // Merge tags into metadata
    const finalMetadata: Record<string, string | null> = { ...metadata };
    if (tags.length > 0) {
      finalMetadata.tags = tags.join(',');
    } else {
      finalMetadata.tags = null;
    }

    // GCS API requires null to delete a key
    for (const key in finalMetadata) {
      if (finalMetadata[key] === '') {
        finalMetadata[key] = null;
      }
    }

    const response = await fetch(url, {
      method: 'PATCH',
      headers: { 
        Authorization: `Bearer ${settings.accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ metadata: finalMetadata })
    });
    return handleResponse(response);
  },

  // GCS doesn't support rename. Rename = Copy + Delete
  async renameItem(settings: GCSSettings, item: FileSystemItem, newName: string) {
    // 1. Copy
    const copyUrl = `${BASE_URL}/${settings.bucketName}/o/${encodeURIComponent(item.id)}/rewriteTo/b/${settings.bucketName}/o/${encodeURIComponent(newName)}`;
    const copyRes = await fetch(copyUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.accessToken}` }
    });
    await handleResponse(copyRes);

    // 2. Delete Old
    await this.deleteItem(settings, item);
  }
};