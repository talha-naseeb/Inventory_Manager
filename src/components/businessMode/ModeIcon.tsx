import React from "react";
import {
  Shirt,
  Layers,
  ShoppingBasket,
  UtensilsCrossed,
  CakeSlice,
  Pill,
  Smartphone,
  Gem,
  Scissors,
  Hammer,
  BookOpen,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  type LucideIcon,
} from "lucide-react";

const MODE_ICONS: Record<string, LucideIcon> = {
  Shirt,
  Layers,
  ShoppingBasket,
  UtensilsCrossed,
  CakeSlice,
  Pill,
  Smartphone,
  Gem,
  Scissors,
  Hammer,
  BookOpen,
  ShoppingBag,
  SlidersHorizontal,
};

interface ModeIconProps {
  /** Icon name from the business-mode registry (`BusinessMode.icon`). */
  name: string;
  size?: number;
  className?: string;
}

export const ModeIcon: React.FC<ModeIconProps> = ({ name, size = 16, className }) => {
  const Icon = MODE_ICONS[name] ?? Store;
  return <Icon size={size} className={className} aria-hidden='true' />;
};
