'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { ApplicationTrackerEntry, Opportunity } from '@/types';

export type TrackerStatus = ApplicationTrackerEntry['status'];
export type TrackerWithOpportunity = ApplicationTrackerEntry & { opportunity?: Opportunity | null };

export const TRACKER_STATUS_LIST: TrackerStatus[] = ['interested', 'planning', 'applied', 'accepted', 'rejected'];

/** Трекер заявок пользователя через `/api/me/tracker`. */
export function useTracker(enabled: boolean) {
  const [entries, setEntries] = useState<TrackerWithOpportunity[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setEntries([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch('/api/me/tracker');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      setEntries(Array.isArray(data.entries) ? (data.entries as TrackerWithOpportunity[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tracker');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const getEntry = useCallback(
    (opportunityId: string) => entries.find((e) => e.opportunity_id === opportunityId) ?? null,
    [entries]
  );

  const setStatus = useCallback(
    async (opportunityId: string, status: TrackerStatus, notes?: string) => {
      if (!enabled) return { error: 'Sign in to track applications' };
      try {
        const response = await apiFetch('/api/me/tracker', {
          method: 'POST',
          body: JSON.stringify({ opportunityId, status, ...(notes !== undefined ? { notes } : {}) }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return { error: data?.error || `HTTP ${response.status}` };
        if (data.entry) {
          setEntries((prev) => [
            data.entry as TrackerWithOpportunity,
            ...prev.filter((e) => e.opportunity_id !== opportunityId),
          ]);
        } else {
          refresh();
        }
        return { error: null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Failed to save tracker entry' };
      }
    },
    [enabled, refresh]
  );

  const removeEntry = useCallback(
    async (opportunityId: string) => {
      if (!enabled) return { error: 'Sign in first' };
      const previous = entries;
      setEntries((prev) => prev.filter((e) => e.opportunity_id !== opportunityId));
      try {
        const response = await apiFetch(`/api/me/tracker?opportunityId=${encodeURIComponent(opportunityId)}`, {
          method: 'DELETE',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setEntries(previous);
          return { error: data?.error || `HTTP ${response.status}` };
        }
        return { error: null };
      } catch (err) {
        setEntries(previous);
        return { error: err instanceof Error ? err.message : 'Failed to remove tracker entry' };
      }
    },
    [enabled, entries]
  );

  return { entries, loading, error, refresh, getEntry, setStatus, removeEntry };
}
