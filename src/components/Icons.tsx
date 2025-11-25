import { 
  Folder, 
  File, 
  FileText, 
  Image as ImageIcon, 
  Music, 
  Video, 
  Code, 
  MoreVertical, 
  Search,
  Grid,
  List as ListIcon,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  Home,
  Upload,
  Plus,
  Trash2,
  Edit2,
  Info,
  Sparkles,
  X,
  Check,
  Loader2
} from 'lucide-react';

export const Icons = {
  Folder,
  File,
  FileText,
  Image: ImageIcon,
  Music,
  Video,
  Code,
  MoreVertical,
  Search,
  Grid,
  List: ListIcon,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  Home,
  Upload,
  Plus,
  Trash2,
  Edit2,
  Info,
  Sparkles,
  X,
  Check,
  Loader: Loader2
};

export const getFileIcon = (fileName: string, type: 'file' | 'folder', className?: string) => {
  if (type === 'folder') return <Icons.Folder className={`text-gray-500 fill-gray-100 ${className}`} />;
  
  const ext = fileName.split('.').pop()?.toLowerCase();
  
  switch (ext) {
    case 'jpg':
    case 'jpeg':
    case 'png':
    case 'gif':
    case 'svg':
      return <Icons.Image className={`text-purple-500 ${className}`} />;
    case 'mp4':
    case 'mov':
      return <Icons.Video className={`text-red-500 ${className}`} />;
    case 'mp3':
    case 'wav':
      return <Icons.Music className={`text-pink-500 ${className}`} />;
    case 'js':
    case 'ts':
    case 'tsx':
    case 'html':
    case 'css':
    case 'json':
      return <Icons.Code className={`text-blue-500 ${className}`} />;
    case 'pdf':
    case 'doc':
    case 'docx':
    case 'txt':
      return <Icons.FileText className={`text-blue-400 ${className}`} />;
    default:
      return <Icons.File className={`text-gray-400 ${className}`} />;
  }
};
