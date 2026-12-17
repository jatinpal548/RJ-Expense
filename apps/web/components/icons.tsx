import { createElement } from 'react';
import {
  BedDouble, Bus, CircleEllipsis, Fuel, HardHat, Package, Tag, Utensils, Wrench, Zap,
  ArrowUpRight, ArrowDownLeft, Building2, ReceiptText, HandCoins, Undo2, type LucideIcon,
} from 'lucide-react';
import type { Kind } from '@/lib/api';

const CATEGORY: Record<string, LucideIcon> = {
  food: Utensils, accommodation: BedDouble, travel: Bus, fuel: Fuel, materials: Package,
  tools: Wrench, utilities: Zap, labour: HardHat, other: CircleEllipsis,
};
export const categoryIconFor = (id: string | null | undefined): LucideIcon => (id && CATEGORY[id]) || Tag;

export const KIND_ICON: Record<Kind, LucideIcon> = {
  advance: ArrowUpRight, worker_expense: ReceiptText, owner_expense: Building2,
  advance_return: ArrowDownLeft, reimbursement: HandCoins, reversal: Undo2,
};

/** Renders a category or record-kind icon from a static lookup (no component created during render). */
export function GlyphIcon({ category, kind, className }: { category?: string | null; kind?: Kind; className?: string }) {
  const C = kind ? KIND_ICON[kind] : (category && CATEGORY[category]) || Tag;
  return createElement(C, { className, 'aria-hidden': true });
}
