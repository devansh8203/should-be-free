import React from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Briefcase,
  Car,
  CircleEllipsis,
  Coffee,
  CreditCard,
  Film,
  Fuel,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  PiggyBank,
  Repeat,
  RotateCcw,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Utensils,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';

const ICON_MAP: Record<string, LucideIcon> = {
  smartphone: Smartphone,
  banknote: Banknote,
  landmark: Landmark,
  'credit-card': CreditCard,
  'piggy-bank': PiggyBank,
  wallet: Wallet,
  utensils: Utensils,
  coffee: Coffee,
  'shopping-basket': ShoppingBasket,
  car: Car,
  fuel: Fuel,
  zap: Zap,
  home: Home,
  'shopping-bag': ShoppingBag,
  'heart-pulse': HeartPulse,
  film: Film,
  repeat: Repeat,
  'circle-ellipsis': CircleEllipsis,
  briefcase: Briefcase,
  laptop: Laptop,
  'rotate-ccw': RotateCcw,
  'arrow-left-right': ArrowLeftRight,
};

export const CATEGORY_ICON_OPTIONS: readonly string[] = [
  'utensils',
  'coffee',
  'shopping-basket',
  'car',
  'fuel',
  'zap',
  'home',
  'shopping-bag',
  'heart-pulse',
  'film',
  'repeat',
  'briefcase',
  'laptop',
  'rotate-ccw',
  'arrow-left-right',
  'circle-ellipsis',
];

export const ACCOUNT_ICON_OPTIONS: readonly string[] = [
  'smartphone',
  'banknote',
  'landmark',
  'credit-card',
  'piggy-bank',
  'wallet',
];

export const COLOR_SWATCH_OPTIONS: readonly string[] = [
  '#0F766E',
  '#16A34A',
  '#2563EB',
  '#4F46E5',
  '#7C3AED',
  '#DB2777',
  '#E11D48',
  '#DC2626',
  '#EA580C',
  '#D97706',
  '#0284C7',
  '#64748B',
];

export interface AppIconProps {
  name: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function AppIcon({
  name,
  size = 18,
  color = '#18181B',
  strokeWidth = 2,
}: AppIconProps): React.JSX.Element {
  const IconComponent = ICON_MAP[name] ?? CircleEllipsis;
  return React.createElement(IconComponent, { size, color, strokeWidth });
}
