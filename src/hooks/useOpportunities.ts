'use client';

import { useState, useEffect, useCallback } from 'react';
import { Opportunity } from '@/types';

/**
 * Публичный каталог возможностей (без регистрации).
 * Источник — `/api/catalog`: discovery-конвейер + модерируемые записи Supabase.
 * Мок-данные больше не подставляются: если каталог пуст, UI честно показывает пустое состояние.
 */
export function useOpportunities() {
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch('/api/catalog', { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || `HTTP ${response.status}`);
      }
      setOpportunities(Array.isArray(data.opportunities) ? (data.opportunities as Opportunity[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load catalog');
      setOpportunities([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { opportunities, loading, error, refresh, fetchOpportunities: refresh };
}
