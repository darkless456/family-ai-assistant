import type { ReactNode } from 'react';
import { View } from 'react-native';

import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleUserRound,
  House,
  Image as ImageIcon,
  LayoutGrid,
  Menu,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Square,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react-native';

import { useTheme } from './theme';

const ICONS = {
  menu: Menu,
  plus: Plus,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  'arrow-up': ArrowUp,
  brain: Brain,
  'rotate-ccw': RotateCcw,
  'refresh-cw': RefreshCw,
  x: X,
  check: Check,
  settings: Settings,
  'trash-2': Trash2,
  'message-circle': MessageCircle,
  sparkles: Sparkles,
  house: House,
  'circle-user-round': CircleUserRound,
  'sliders-horizontal': SlidersHorizontal,
  'users-round': UsersRound,
  'layout-grid': LayoutGrid,
  smile: Smile,
  image: ImageIcon,
  square: Square,
} as const;

export type AppIconName = keyof typeof ICONS;

/** All valid icon names (hosts validate plugin manifest icon strings against this). */
export const APP_ICON_NAMES = Object.keys(ICONS) as AppIconName[];

export interface AppIconProps {
  name: AppIconName;
  size?: number;
  /** Defaults to theme text.primary; pass a semantic token color explicitly. */
  color?: string;
}

/**
 * Single icon entry point for the whole repo (Lucide, per architecture doc).
 * Callers pass a semantic name + token color; raw lucide imports stay here.
 */
export function AppIcon({ name, size = 22, color }: AppIconProps) {
  const theme = useTheme();
  const Glyph = ICONS[name];
  return <Glyph size={size} color={color ?? theme.color.text.primary} />;
}

export interface IconWellProps {
  /** Well background from a semantic token (accent wash / hue wash / inset). */
  backgroundColor: string;
  children: ReactNode;
  size?: number;
}

/** Rounded icon tile used as a grouped-list / dashboard leading element. */
export function IconWell({ backgroundColor, children, size = 36 }: IconWellProps) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.panel,
        backgroundColor,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </View>
  );
}
