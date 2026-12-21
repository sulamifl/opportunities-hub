'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { Opportunity, SavedOpportunity } from '@/types';

/** Избранные возможности пользователя через `/api/me/favorites`. */
export function useFavorites(enabled: boolean) {
  const [favorites, setFavorites] = useState<SavedOpportunity[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setFavorites([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch('/api/me/favorites');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      setFavorites(Array.isArray(data.favorites) ? (data.favorites as SavedOpportunity[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load favorites');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const isFavorite = useCallback(
    (opportunityId: string) => favorites.some((f) => f.opportunity_id === opportunityId),
    [favorites]
  );

  const addFavorite = useCallback(async (opportunity: Opportunity) => {
    if (!enabled) return { error: 'Sign in to save opportunities' };
    const optimistic: SavedOpportunity = {
      id: `local-${opportunity.id}`,
      user_id: '',
      opportunity_id: opportunity.id,
      created_at: new Date().toISOString(),
      opportunity,
    };
    setFavorites((prev) => (prev.some((f) => f.opportunity_id === opportunity.id) ? prev : [optimistic, ...prev]));
    try {
      const response = await apiFetch('/api/me/favorites', {
        method: 'POST',
        body: JSON.stringify({ opportunityId: opportunity.id }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFavorites((prev) => prev.filter((f) => f.opportunity_id !== opportunity.id));
        return { error: data?.error || `HTTP ${response.status}` };
      }
      return { error: null };
    } catch (err) {
      setFavorites((prev) => prev.filter((f) => f.opportunity_id !== opportunity.id));
      return { error: err instanceof Error ? err.message : 'Failed to save' };
    }
  }, [enabled]);

  const removeFavorite = useCallback(async (opportunityId: string) => {
    if (!enabled) return { error: 'Sign in first' };
    const previous = favorites;
    setFavorites((prev) => prev.filter((f) => f.opportunity_id !== opportunityId));
    try {
      const response = await apiFetch(`/api/me/favorites?opportunityId=${encodeURIComponent(opportunityId)}`, {
        method: 'DELETE',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFavorites(previous);
        return { error: data?.error || `HTTP ${response.status}` };
      }
      return { error: null };
    } catch (err) {
      setFavorites(previous);
      return { error: err instanceof Error ? err.message : 'Failed to remove' };
    }
  }, [enabled, favorites]);

  const toggleFavorite = useCallback(
    async (opportunity: Opportunity) => {
      if (isFavorite(opportunity.id)) return removeFavorite(opportunity.id);
      return addFavorite(opportunity);
    },
    [isFavorite, addFavorite, removeFavorite]
  );

  return { favorites, loading, error, refresh, isFavorite, addFavorite, removeFavorite, toggleFavorite };
}
