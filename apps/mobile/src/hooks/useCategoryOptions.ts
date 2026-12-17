import { useMemo } from 'react';
import { categoryIcon } from '@rjps/shared';
import { useCategories } from '../lib/queries';
import { categoryName } from '../lib/format';

export function useCategoryOptions() {
  const cats = useCategories();
  return useMemo(() => (cats.data ?? []).filter((c) => c.active).map((c) => ({ id: c.id, label: categoryName(c.id, c), icon: c.is_system ? categoryIcon(c.id) : c.icon })), [cats.data]);
}
