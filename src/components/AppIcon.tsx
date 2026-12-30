import {
  BookOpen,
  Building2,
  CalendarClock,
  Car,
  CheckSquare,
  FolderKanban,
  Globe,
  Landmark,
  LayoutGrid,
  Sparkles,
  StickyNote,
  Wallet,
} from 'lucide-react';
import type { HubAppIconKey } from '@/lib/registry';

interface AppIconProps {
  icon: HubAppIconKey | string;
  className?: string;
}

export function AppIcon({ icon, className = 'h-5 w-5' }: AppIconProps) {
  switch (icon) {
    case 'Building2':
      return <Building2 className={className} />;
    case 'CalendarClock':
      return <CalendarClock className={className} />;
    case 'StickyNote':
      return <StickyNote className={className} />;
    case 'Wallet':
      return <Wallet className={className} />;
    case 'CheckSquare':
      return <CheckSquare className={className} />;
    case 'FolderKanban':
      return <FolderKanban className={className} />;
    case 'Sparkles':
      return <Sparkles className={className} />;
    case 'Globe':
      return <Globe className={className} />;
    case 'BookOpen':
      return <BookOpen className={className} />;
    case 'Landmark':
      return <Landmark className={className} />;
    case 'Car':
      return <Car className={className} />;
    case 'LayoutGrid':
    default:
      return <LayoutGrid className={className} />;
  }
}
