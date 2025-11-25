import React, { useState, useMemo, useEffect, useCallback } from 'react';
import type { FileSystemItem, ViewMode, SortConfig, GCSSettings } from '../lib/types';
import { Icons, getFileIcon } from './components/Icons';
import { generateSmartMetadata } from '../services/geminiService';
import { GcsService } from '../services/gcsService';

const formatSize = (bytes?: number) => {
  if (bytes === undefined) return '--';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const formatDate = (dateStr: string) => {
  if (dateStr) {
    try {
      return new Date(dateStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (_e: unknown) {
      return '-';
    }
  } else {
    return '-';
  }
};

export default function App() {
  // --- State ---
  // Auth / Config
  const [gcsSettings, setGcsSettings] = useState<GCSSettings | null>(() => {
    const saved = localStorage.getItem('gcs_settings');
    return saved ? JSON.parse(saved) : null;
  });
  const [isConfigOpen, setIsConfigOpen] = useState(!gcsSettings);

  // Data
  const [items, setItems] = useState<FileSystemItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Navigation: currentFolderId is the 'prefix' in GCS terms. Root is ""
  const [currentFolderPrefix, setCurrentFolderPrefix] = useState<string>(""); 
  
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [sortConfig, setSortConfig] = useState<SortConfig>({ field: 'name', order: 'asc' });
  const [searchQuery, setSearchQuery] = useState('');
  
  // Modals
  const [isRenameModalOpen, setIsRenameModalOpen] = useState(false);
  const [isCreateFolderModalOpen, setIsCreateFolderModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  
  // Inspector / Gemini
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [isGeneratingMetadata, setIsGeneratingMetadata] = useState(false);
  const [isAddingMetadata, setIsAddingMetadata] = useState(false);
  const [newMetadata, setNewMetadata] = useState({ key: '', value: '' });

  const [isSearching, setIsSearching] = useState(false);

  // --- Effects ---

  const refreshItems = useCallback(async () => {
    if (!gcsSettings) return;
    setIsLoading(true);
    setError(null);
    try {
      const fetchedItems = await GcsService.listItems(gcsSettings, currentFolderPrefix);
      setItems(fetchedItems);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
        if (err.message.includes('401') || err.message.includes('403')) {
          setIsConfigOpen(true); // Re-open config on auth error
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, [gcsSettings, currentFolderPrefix]);

  useEffect(() => {
    if (gcsSettings) {
      if (searchQuery) {
        const search = async () => {
          if (!gcsSettings) return;
          setIsLoading(true);
          setIsSearching(true);
          setError(null);
          try {
            const results = await GcsService.searchItems(gcsSettings, searchQuery);
            setItems(results);
          } catch (err: unknown) {
            if (err instanceof Error) {
              setError(err.message);
            }
          } finally {
            setIsLoading(false);
          }
        };
        search();
      } else {
        setIsSearching(false);
        refreshItems();
      }
    }
  }, [gcsSettings, searchQuery, refreshItems]);

  // --- Derived State ---
  
  const breadcrumbs = useMemo(() => {
    if (!currentFolderPrefix) return [];
    // Prefix is "folder/subfolder/"
    const parts = currentFolderPrefix.split('/').filter(Boolean);
    let pathAccumulator = "";
    return parts.map(part => {
      pathAccumulator += part + "/";
      return {
        id: pathAccumulator, // The ID for navigation is the cumulative prefix
        name: part
      };
    });
  }, [currentFolderPrefix]);

  const filteredItems = useMemo(() => {
    const result = [...items];

    // Sort
    result.sort((a, b) => {
      let valA: string | number | undefined = a[sortConfig.field];
      let valB: string | number | undefined = b[sortConfig.field];

      if (sortConfig.field === 'size') {
        valA = a.size || 0;
        valB = b.size || 0;
      }
      
      // Always put folders first when not searching
      if (!isSearching && a.type !== b.type) {
        return a.type === 'folder' ? -1 : 1;
      }

      if (valA === undefined || valB === undefined) return 0;
      if (valA < valB) return sortConfig.order === 'asc' ? -1 : 1;
      if (valA > valB) return sortConfig.order === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [items, sortConfig, isSearching]);

  const selectedItem = useMemo(() => {
    if (selectedItemIds.size !== 1) return null;
    return items.find(i => i.id === Array.from(selectedItemIds)[0]) || null;
  }, [items, selectedItemIds]);

  // --- Handlers ---

  const handleConnect = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const bucket = formData.get('bucket') as string;
    const token = formData.get('token') as string;
    
    if (bucket && token) {
      const settings = { bucketName: bucket, accessToken: token };
      setGcsSettings(settings);
      localStorage.setItem('gcs_settings', JSON.stringify(settings));
      setIsConfigOpen(false);
    }
  };

  const handleNavigate = (prefix: string) => {
    setCurrentFolderPrefix(prefix);
    setSelectedItemIds(new Set());
    setSearchQuery('');
  };

  const handleSelection = (id: string, multi: boolean) => {
    if (multi) {
      const newSet = new Set(selectedItemIds);
      if (newSet.has(id)) newSet.delete(id);
      else newSet.add(id);
      setSelectedItemIds(newSet);
    } else {
      setSelectedItemIds(new Set([id]));
    }
  };

  const handleDoubleClick = (item: FileSystemItem) => {
    if (item.type === 'folder') {
      handleNavigate(item.id); // item.id is the prefix for folders
    }
  };

  const handleCreateFolder = async () => {
    if (!newItemName.trim() || !gcsSettings) return;
    setIsLoading(true);
    try {
      // Create folder logic: append /
      const fullPath = currentFolderPrefix + newItemName + "/";
      await GcsService.createFolder(gcsSettings, fullPath);
      await refreshItems();
      setNewItemName('');
      setIsCreateFolderModalOpen(false);
    } catch (e: unknown) {
      if (e instanceof Error) {
        alert(`Error creating folder: ${e.message}`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRename = async () => {
    if (!selectedItem || !newItemName.trim() || !gcsSettings) return;
    setIsLoading(true);
    try {
      const newPath = currentFolderPrefix + newItemName;
      await GcsService.renameItem(gcsSettings, selectedItem, newPath);
      await refreshItems();
      setNewItemName('');
      setIsRenameModalOpen(false);
    } catch (e: unknown) {
      if (e instanceof Error) {
        alert(`Error renaming: ${e.message}`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!gcsSettings) return;
    setIsLoading(true);
    try {
      const promises = Array.from(selectedItemIds).map(id => {
        const item = items.find(i => i.id === id);
        if (!item) return Promise.resolve();
        return GcsService.deleteItem(gcsSettings, item);
      });
      await Promise.all(promises);
      await refreshItems();
      setSelectedItemIds(new Set());
      setIsDeleteModalOpen(false);
    } catch (e: unknown) {
      if (e instanceof Error) {
        alert(`Error deleting: ${e.message}`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !gcsSettings) return;
    
    setIsLoading(true);
    try {
      const uploadPromises = Array.from(files).map(file => {
        const fullPath = currentFolderPrefix + file.name;
        return GcsService.uploadFile(gcsSettings, file, fullPath);
      });
      await Promise.all(uploadPromises);
      await refreshItems();
    } catch (e: unknown) {
      if (e instanceof Error) {
        alert(`Upload failed: ${e.message}`);
      }
    } finally {
      setIsLoading(false);
      e.target.value = '';
    }
  };

  const updateMetadata = async (id: string, newMetadata: Record<string, string | null>, tags: string[]) => {
    if (!gcsSettings) return;
    try {
      // Optimistic update (UI) - tricky with API, better to wait or show loading
      // For now, we just call API then refresh
      await GcsService.updateMetadata(gcsSettings, id, newMetadata, tags);
      // We don't full refresh to avoid flicker, just update local state if possible, 
      // but simpler to refresh for consistency
      refreshItems();
    } catch (e: unknown) {
      if (e instanceof Error) {
        alert(`Failed to update metadata: ${e.message}`);
      }
    }
  };

  const handleMetadataChange = (key: string, value: string) => {
    if (!selectedItem) return;
    const newMeta = { ...selectedItem.metadata };
    if (value === '') newMeta[key] = '';
    else newMeta[key] = value;
    updateMetadata(selectedItem.id, newMeta, selectedItem.tags);
  };

  const handleAddNewMetadata = async () => {
    if (!selectedItem || !newMetadata.key.trim() || !newMetadata.value.trim()) return;
    const newMeta = { ...selectedItem.metadata, [newMetadata.key]: newMetadata.value };
    await updateMetadata(selectedItem.id, newMeta, selectedItem.tags);
    setNewMetadata({ key: '', value: '' });
    setIsAddingMetadata(false);
  };

  const handleTagsChange = (newTags: string[]) => {
    if (!selectedItem) return;
    updateMetadata(selectedItem.id, selectedItem.metadata, newTags);
  };

  const handleGeminiAnalysis = async () => {
    if (!selectedItem) return;
    setIsGeneratingMetadata(true);
    try {
      const result = await generateSmartMetadata(selectedItem);
      const newMeta = { ...selectedItem.metadata, ...result.suggestedMetadata };
      if (result.summary) newMeta['ai_summary'] = result.summary;
      
      const newTags = Array.from(new Set([...selectedItem.tags, ...result.suggestedTags]));
      
      await updateMetadata(selectedItem.id, newMeta, newTags);
    } catch (_e: unknown) {
      alert("Failed to generate metadata.");
    } finally {
      setIsGeneratingMetadata(false);
    }
  };

  // --- Render ---

  if (isConfigOpen) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-xl shadow-lg max-w-lg w-full border border-border">
          <div className="flex items-center space-x-3 mb-6">
            <div className="w-10 h-10 bg-primary rounded-lg flex items-center justify-center text-white font-bold text-xl">G</div>
            <h1 className="text-2xl font-semibold text-gray-800">Connect GCS</h1>
          </div>
          <p className="text-gray-500 mb-6 text-sm">
            To access your bucket directly from the browser, you need to provide your bucket name and an OAuth Access Token.
          </p>
          
          <div className="bg-yellow-50 border border-yellow-200 p-4 rounded-lg text-xs text-yellow-800 mb-6">
            <h3 className="font-bold mb-2 flex items-center"><Icons.Info size={14} className="mr-1"/> Connection Requirement</h3>
            <p className="mb-2">
              Your GCS bucket must have CORS configured to allow browser requests.
              Create a file named <code>cors.json</code> on your computer:
            </p>
            <pre className="bg-white border border-yellow-200 p-2 rounded mb-2 overflow-x-auto select-all">
{`[
  {
    "origin": ["*"],
    "method": ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS"],
    "responseHeader": ["*"],
    "maxAgeSeconds": 3600
  }
]`}
            </pre>
            <p className="mb-1">Then run this command in your terminal:</p>
            <code className="block bg-gray-800 text-white p-2 rounded mb-2 select-all font-mono">gsutil cors set cors.json gs://YOUR_BUCKET_NAME</code>
          </div>

          <form onSubmit={handleConnect} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Bucket Name</label>
              <input 
                name="bucket"
                required
                placeholder="my-cool-bucket"
                defaultValue={gcsSettings?.bucketName}
                className="w-full border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Access Token</label>
              <input 
                name="token"
                required
                type="password"
                placeholder="ya29.a0..."
                className="w-full border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
              />
              <p className="text-xs text-gray-400 mt-1">Run <code>gcloud auth print-access-token</code> to get one.</p>
            </div>
            <button type="submit" className="w-full bg-primary text-white py-2 rounded-lg font-medium hover:bg-primary-hover transition-colors">
              Connect
            </button>
            {gcsSettings && (
               <button type="button" onClick={() => setIsConfigOpen(false)} className="w-full text-gray-500 py-2 text-sm hover:underline">
                 Cancel
               </button>
            )}
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full bg-surface text-sm overflow-hidden">
      
      {/* Sidebar Navigation */}
      <div className="w-64 bg-white border-r border-border flex flex-col shrink-0">
        <div className="p-4 flex items-center space-x-2 border-b border-border h-16">
          <img src="/logo.png" width="32" height="32" alt="Logo" className="w-[32] h-[32]" />
          <span className="font-semibold text-lg text-gray-700">GCS Manager</span>
        </div>
        
        <div className="p-4 flex-1 overflow-y-auto">
          <button 
            onClick={() => handleNavigate("")}
            className={`flex items-center space-x-3 w-full p-2 rounded-lg transition-colors ${currentFolderPrefix === "" ? 'bg-blue-50 text-primary' : 'hover:bg-gray-100 text-gray-600'}`}
          >
            <Icons.Home size={18} />
            <span>{gcsSettings?.bucketName}</span>
          </button>
          
          <div className="pt-4 pb-2 text-xs font-semibold text-gray-500 uppercase tracking-wider pl-2">
            Status
          </div>
          <div className="px-2 text-xs text-gray-400 break-all">
             Connected to: <br/> 
             <span className="text-gray-600 font-medium">{gcsSettings?.bucketName}</span>
          </div>
          <button onClick={() => { localStorage.removeItem('gcs_settings'); setGcsSettings(null); setIsConfigOpen(true); }} className="mt-4 flex items-center space-x-2 text-red-500 px-2 hover:underline text-xs">
            <Icons.X size={12}/>
            <span>Disconnect</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {isLoading && (
          <div className="absolute top-0 left-0 w-full h-1 bg-blue-100 overflow-hidden z-50">
            <div className="h-full bg-primary animate-[loading_1s_ease-in-out_infinite] w-1/3"></div>
          </div>
        )}
        
        {/* Top Toolbar */}
        <div className="h-16 bg-white border-b border-border flex items-center px-4 justify-between space-x-4">
          
          {/* Breadcrumbs / Search */}
          <div className="flex-1 flex items-center space-x-4 max-w-2xl">
            {searchQuery ? (
              <div className="flex items-center space-x-2 text-gray-500">
                <Icons.Search size={18} />
                <span className="font-medium">Search results for "{searchQuery}"</span>
                <button onClick={() => setSearchQuery('')} className="p-1 hover:bg-gray-200 rounded-full">
                  <Icons.X size={14} />
                </button>
              </div>
            ) : (
              <div className="flex items-center space-x-2 text-gray-600 overflow-hidden whitespace-nowrap">
                <button 
                  onClick={() => handleNavigate("")} 
                  className="hover:bg-gray-100 px-2 py-1 rounded transition-colors"
                >
                  Root
                </button>
                {breadcrumbs.map(crumb => (
                  <React.Fragment key={crumb.id}>
                    <Icons.ChevronRight size={14} className="text-gray-400 shrink-0" />
                    <button 
                      onClick={() => handleNavigate(crumb.id)}
                      className="hover:bg-gray-100 px-2 py-1 rounded transition-colors truncate"
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 max-w-md relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Icons.Search size={16} className="text-gray-400" />
            </div>
            <input 
              type="text"
              placeholder="Search loaded items..."
              className="w-full pl-10 pr-4 py-2 bg-gray-100 border-none rounded-lg focus:ring-2 focus:ring-primary/20 focus:bg-white transition-all text-sm outline-none"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center space-x-2 border-l pl-4 border-gray-200">
            <div className="relative overflow-hidden group">
               <button className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg flex items-center space-x-1">
                 <Icons.Upload size={18} />
                 <span className="hidden lg:inline">Upload</span>
               </button>
               <input 
                 type="file" 
                 multiple 
                 className="absolute inset-0 opacity-0 cursor-pointer"
                 onChange={handleFileUpload}
               />
            </div>
            <button 
              onClick={() => { setNewItemName(''); setIsCreateFolderModalOpen(true); }}
              className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg flex items-center space-x-1"
            >
              <Icons.Plus size={18} />
              <span className="hidden lg:inline">New Folder</span>
            </button>
            <div className="h-6 w-px bg-gray-200 mx-2"></div>
            <button 
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg ${viewMode === 'list' ? 'bg-blue-50 text-primary' : 'text-gray-400 hover:text-gray-600'}`}
            >
              <Icons.List size={18} />
            </button>
            <button 
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg ${viewMode === 'grid' ? 'bg-blue-50 text-primary' : 'text-gray-400 hover:text-gray-600'}`}
            >
              <Icons.Grid size={18} />
            </button>
             <button 
              onClick={() => setIsInspectorOpen(!isInspectorOpen)}
              className={`p-2 rounded-lg ${isInspectorOpen ? 'bg-blue-50 text-primary' : 'text-gray-400 hover:text-gray-600'}`}
            >
              <Icons.Info size={18} />
            </button>
          </div>
        </div>

        {/* File List Header (Sort bar) */}
        <div className="flex items-center px-6 py-2 border-b border-border bg-gray-50 text-xs font-medium text-gray-500 uppercase tracking-wider">
          <div className="flex-1 flex items-center space-x-1 cursor-pointer hover:text-gray-700" onClick={() => setSortConfig({ field: 'name', order: sortConfig.order === 'asc' ? 'desc' : 'asc'})}>
            <span>Name</span>
            {sortConfig.field === 'name' && (sortConfig.order === 'asc' ? <Icons.ArrowUp size={12} /> : <Icons.ArrowDown size={12} />)}
          </div>
          {viewMode === 'list' && (
            <>
              <div className="w-32 flex items-center space-x-1 cursor-pointer hover:text-gray-700" onClick={() => setSortConfig({ field: 'modifiedAt', order: sortConfig.order === 'asc' ? 'desc' : 'asc'})}>
                <span>Date Modified</span>
                {sortConfig.field === 'modifiedAt' && (sortConfig.order === 'asc' ? <Icons.ArrowUp size={12} /> : <Icons.ArrowDown size={12} />)}
              </div>
              <div className="w-24 text-right flex items-center justify-end space-x-1 cursor-pointer hover:text-gray-700" onClick={() => setSortConfig({ field: 'size', order: sortConfig.order === 'asc' ? 'desc' : 'asc'})}>
                <span>Size</span>
                {sortConfig.field === 'size' && (sortConfig.order === 'asc' ? <Icons.ArrowUp size={12} /> : <Icons.ArrowDown size={12} />)}
              </div>
               <div className="w-24 text-center">Type</div>
            </>
          )}
        </div>

        {/* File Area */}
        <div className="flex-1 overflow-y-auto p-4 bg-white" onClick={() => setSelectedItemIds(new Set())}>
          {error ? (
             <div className="flex flex-col items-center justify-center h-full text-red-500">
                <Icons.X size={48} className="mb-4" />
                <p className="font-medium">{error}</p>
                <button onClick={() => setIsConfigOpen(true)} className="mt-4 text-primary underline">Check Settings</button>
             </div>
          ) : filteredItems.length === 0 && !isLoading ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400">
              <div className="w-24 h-24 bg-gray-50 rounded-full flex items-center justify-center mb-4">
                 <Icons.Folder size={48} className="text-gray-200" />
              </div>
              <p className="text-lg font-medium text-gray-500">This folder is empty</p>
              <p className="text-sm">Upload files or create a new folder</p>
            </div>
          ) : (
             viewMode === 'list' ? (
                <div className="space-y-1">
                  {filteredItems.map(item => {
                    const isSelected = selectedItemIds.has(item.id);
                    return (
                      <div 
                        key={item.id}
                        onClick={(e) => { e.stopPropagation(); handleSelection(item.id, e.ctrlKey || e.metaKey); }}
                        onDoubleClick={(e) => { e.stopPropagation(); handleDoubleClick(item); }}
                        className={`flex items-center px-4 py-3 rounded-lg cursor-pointer group transition-colors ${isSelected ? 'bg-primary/10 ring-1 ring-primary/20' : 'hover:bg-gray-50'}`}
                      >
                        <div className="flex-1 flex items-center space-x-3 min-w-0">
                          {getFileIcon(item.name, item.type, "w-5 h-5 flex-shrink-0")}
                          <span className={`truncate font-medium ${isSelected ? 'text-primary' : 'text-gray-700'}`}>{item.name}</span>
                          {item.tags.length > 0 && (
                            <div className="flex space-x-1">
                              {item.tags.slice(0, 2).map(tag => (
                                <span key={tag} className="bg-gray-100 text-gray-500 text-[10px] px-1.5 py-0.5 rounded-full">{tag}</span>
                              ))}
                              {item.tags.length > 2 && <span className="text-[10px] text-gray-400">+{item.tags.length - 2}</span>}
                            </div>
                          )}
                        </div>
                        <div className="w-32 text-gray-500 text-xs">{formatDate(item.modifiedAt)}</div>
                        <div className="w-24 text-right text-gray-500 text-xs font-mono">{formatSize(item.size)}</div>
                        <div className="w-24 text-center text-gray-400 text-xs uppercase">{item.type === 'folder' ? '-' : item.name.split('.').pop()}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                  {filteredItems.map(item => {
                    const isSelected = selectedItemIds.has(item.id);
                    return (
                      <div 
                        key={item.id}
                        onClick={(e) => { e.stopPropagation(); handleSelection(item.id, e.ctrlKey || e.metaKey); }}
                        onDoubleClick={(e) => { e.stopPropagation(); handleDoubleClick(item); }}
                        className={`flex flex-col items-center p-4 rounded-xl cursor-pointer group transition-all aspect-4/5 justify-between border ${isSelected ? 'bg-primary/10 border-primary/20 shadow-sm' : 'bg-white border-transparent hover:bg-gray-50 hover:border-gray-200'}`}
                      >
                        <div className="flex-1 flex items-center justify-center w-full">
                           {getFileIcon(item.name, item.type, "w-16 h-16")}
                        </div>
                        <div className="w-full text-center mt-3">
                          <div className={`truncate text-sm font-medium ${isSelected ? 'text-primary' : 'text-gray-700'}`}>{item.name}</div>
                          <div className="text-[10px] text-gray-400 mt-1">{item.type === 'folder' ? 'Folder' : formatSize(item.size)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
          )}
        </div>
        
        {/* Footer Status Bar */}
        <div className="h-8 bg-surface border-t border-border flex items-center px-4 justify-between text-xs text-gray-500">
           <span>{filteredItems.length} item{filteredItems.length !== 1 && 's'}</span>
           <span>{selectedItemIds.size > 0 ? `${selectedItemIds.size} selected` : 'No selection'}</span>
        </div>

      </div>

      {/* Right Details Panel (Inspector) */}
      {isInspectorOpen && (
        <div className="w-80 bg-white border-l border-border flex flex-col overflow-y-auto shadow-xl z-10 transition-all duration-300">
          {!selectedItem ? (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-8 text-center">
              <Icons.Info size={48} className="mb-4 text-gray-200" />
              <p>Select an item to view details</p>
            </div>
          ) : (
            <>
              <div className="p-6 border-b border-border flex flex-col items-center bg-gray-50">
                 <div className="w-20 h-20 bg-white rounded-xl shadow-sm flex items-center justify-center mb-4">
                    {getFileIcon(selectedItem.name, selectedItem.type, "w-10 h-10")}
                 </div>
                 <h2 className="text-lg font-semibold text-gray-800 text-center break-all">{selectedItem.name}</h2>
                 <p className="text-xs text-gray-500 mt-1 uppercase tracking-widest">{selectedItem.type}</p>
                 
                 <div className="flex space-x-2 mt-4">
                    <button onClick={() => { setNewItemName(selectedItem.name); setIsRenameModalOpen(true); }} className="p-2 bg-white border border-gray-200 rounded hover:bg-gray-50 text-gray-600 transition-colors" title="Rename">
                      <Icons.Edit2 size={16} />
                    </button>
                    <button onClick={() => setIsDeleteModalOpen(true)} className="p-2 bg-white border border-gray-200 rounded hover:bg-red-50 text-red-500 transition-colors" title="Delete">
                      <Icons.Trash2 size={16} />
                    </button>
                 </div>
              </div>

              <div className="p-4 space-y-6">
                 {/* Gemini AI Section */}
                 {selectedItem.type === 'file' && (
                  <>
                   <div className="bg-linear-to-br from-indigo-50 to-purple-50 rounded-xl p-4 border border-indigo-100">
                      <div className="flex items-center justify-between mb-3">
                         <div className="flex items-center space-x-2 text-indigo-700 font-semibold text-sm">
                            <Icons.Sparkles size={16} />
                            <span>Gemini Insights</span>
                         </div>
                      </div>
                      <p className="text-xs text-indigo-600 mb-3 leading-relaxed">
                        Use AI to automatically generate tags, summary, and metadata for this file.
                      </p>
                      <button 
                        onClick={handleGeminiAnalysis}
                        disabled={isGeneratingMetadata}
                        className="w-full py-2 bg-white text-indigo-600 text-xs font-bold rounded-lg shadow-sm border border-indigo-200 hover:bg-indigo-50 flex items-center justify-center space-x-2 transition-all"
                      >
                         {isGeneratingMetadata ? <Icons.Loader className="animate-spin" size={14}/> : <Icons.Sparkles size={14}/>}
                         <span>{isGeneratingMetadata ? 'Analyzing...' : 'Generate Metadata'}</span>
                      </button>
                   </div>               
                                   {/* Tags */}
                                   <div>
                                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Tags</label>
                                      <p className="text-xs text-gray-500 mb-2">Keywords for quick categorization (stored as GCS metadata).</p>                      <div className="flex flex-wrap gap-2">
                        {selectedItem.tags.map(tag => (
                          <span key={tag} className="inline-flex items-center bg-gray-100 text-gray-700 text-xs px-2 py-1 rounded-md border border-gray-200">
                            {tag}
                            <button onClick={() => handleTagsChange(selectedItem.tags.filter(t => t !== tag))} className="ml-1 text-gray-400 hover:text-red-500">
                              <Icons.X size={12} />
                            </button>
                          </span>
                        ))}
                        <input 
                          type="text" 
                          placeholder="+ Add tag"
                          className="bg-transparent text-xs outline-none min-w-[60px] py-1 border-b border-dashed border-gray-300 focus:border-primary placeholder-gray-400"
                          onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const val = e.currentTarget.value.trim();
                                if (val && !selectedItem.tags.includes(val)) {
                                    handleTagsChange([...selectedItem.tags, val]);
                                    e.currentTarget.value = '';
                                }
                              }
                          }}
                        />
                      </div>
                  </div>
                  </>
                  )}
                 {/* Information */}
                 <div className="space-y-3">
                    <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Details</label>
                    <div className="grid grid-cols-[100px_1fr] gap-2 text-xs">
                       <div className="text-gray-500">Type</div>
                       <div className="text-gray-800 break-all">{selectedItem.contentType || 'Folder'}</div>
                       
                       <div className="text-gray-500">Size</div>
                       <div className="text-gray-800">{formatSize(selectedItem.size)}</div>
                       
                       <div className="text-gray-500">Created</div>
                       <div className="text-gray-800">{formatDate(selectedItem.createdAt)}</div>
                       
                       <div className="text-gray-500">Modified</div>
                       <div className="text-gray-800">{formatDate(selectedItem.modifiedAt)}</div>
                       
                       <div className="text-gray-500">Path</div>
                       <div className="text-gray-800 break-all truncate" title={selectedItem.id}>
                         {selectedItem.id}
                       </div>
                    </div>
                 </div>

                {/* Custom Metadata */}
                {selectedItem.type === 'file' && (
                 <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Metadata</label>
                      <button 
                        onClick={() => setIsAddingMetadata(true)}
                        className="text-primary text-xs hover:underline"
                      >
                        + Add
                      </button>
                    </div>
                    <p className="text-xs text-gray-500 mb-2">Custom key-value pairs (stored as GCS metadata).</p>
                    
                    <div className="space-y-2 bg-gray-50 p-2 rounded-lg border border-gray-100">
                       {Object.keys(selectedItem.metadata).length === 0 && !isAddingMetadata && <span className="text-xs text-gray-400 italic">No custom metadata</span>}
                       {Object.entries(selectedItem.metadata).map(([key, value]) => (
                         <div key={key} className="flex space-x-2 text-xs">
                            <input 
                              className="w-1/3 bg-white border border-gray-200 rounded px-2 py-1 focus:ring-1 focus:ring-primary outline-none"
                              value={key}
                              readOnly
                              title="Keys are fixed for GCS custom metadata"
                            />
                            <input 
                              className="flex-1 bg-white border border-gray-200 rounded px-2 py-1 focus:ring-1 focus:ring-primary outline-none"
                              value={value}
                              onChange={(e) => handleMetadataChange(key, e.target.value)}
                            />
                            <button onClick={() => handleMetadataChange(key, '')} className="text-gray-400 hover:text-red-500">
                              <Icons.Trash2 size={14} />
                            </button>
                         </div>
                       ))}
                       {isAddingMetadata && (
                          <div className="flex space-x-2 text-xs">
                            <input 
                              className="w-1/3 bg-white border border-gray-200 rounded px-2 py-1 focus:ring-1 focus:ring-primary outline-none"
                              placeholder="key"
                              value={newMetadata.key}
                              onChange={(e) => setNewMetadata({ ...newMetadata, key: e.target.value })}
                            />
                            <input 
                              className="flex-1 bg-white border border-gray-200 rounded px-2 py-1 focus:ring-1 focus:ring-primary outline-none"
                              placeholder="value"
                              value={newMetadata.value}
                              onChange={(e) => setNewMetadata({ ...newMetadata, value: e.target.value })}
                            />
                            <button onClick={handleAddNewMetadata} className="text-primary hover:underline">Save</button>
                            <button onClick={() => setIsAddingMetadata(false)} className="text-gray-400 hover:text-red-500">
                              <Icons.X size={14} />
                            </button>
                          </div>
                        )}
                    </div>
                 </div>
                 )}

              </div>
            </>
          )}
        </div>
      )}

      {/* Modals */}
      
      {/* Create Folder Modal */}
      {isCreateFolderModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96">
            <h3 className="text-lg font-semibold mb-4">New Folder</h3>
            <input 
              autoFocus
              className="w-full border border-gray-300 rounded-lg px-4 py-2 mb-4 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
              placeholder="Folder name"
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
            />
            <div className="flex justify-end space-x-2">
              <button onClick={() => setIsCreateFolderModalOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={handleCreateFolder} className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-hover">Create</button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {isRenameModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96">
            <h3 className="text-lg font-semibold mb-4">Rename Item</h3>
            <p className="text-xs text-yellow-600 bg-yellow-50 p-2 rounded mb-4">Warning: Renaming performs a Copy+Delete operation.</p>
            <input 
              autoFocus
              className="w-full border border-gray-300 rounded-lg px-4 py-2 mb-4 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
              placeholder="New name"
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRename()}
            />
            <div className="flex justify-end space-x-2">
              <button onClick={() => setIsRenameModalOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={handleRename} className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-hover">Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96">
            <div className="flex items-center space-x-3 text-red-600 mb-4">
               <Icons.Trash2 size={24} />
               <h3 className="text-lg font-semibold">Delete {selectedItemIds.size} item(s)?</h3>
            </div>
            <p className="text-gray-600 mb-6">This action cannot be undone. Items will be permanently removed from the bucket.</p>
            <div className="flex justify-end space-x-2">
              <button onClick={() => setIsDeleteModalOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={handleDelete} className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700">Delete Forever</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}