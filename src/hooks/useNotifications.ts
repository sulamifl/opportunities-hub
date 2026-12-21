'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { AppNotification } from '@/types';

const CHANGE_EVENT = 'opphub:notifications-changed';

function notifyChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Уведомления пользователя (`/api/me/notifications`) с периодическим обновлением. */
export function useNotifications(enabled: boolean) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setNotifications([]);
      setUnread(0);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch('/api/me/notifications');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      const list = Array.isArray(data.notifications) ? (data.notifications as AppNotification[]) : [];
      setNotifications(list);
      setUnread(typeof data.unread === 'number' ? data.unread : list.filter((n) => !n.is_read).length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 60_000);
    const onChanged = () => refresh();
    const onFocus = () => refresh();
    window.addEventListener(CHANGE_EVENT, onChanged);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CHANGE_EVENT, onChanged);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, refresh]);

  const markRead = useCallback(async (id: string, isRead = true) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: isRead } : n)));
    setUnread((prev) => Math.max(0, prev + (isRead ? -1 : 1)));
    try {
      await apiFetch('/api/me/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ id, is_read: isRead }),
      });
      notifyChanged();
    } catch {
      // следующее обновление синхронизирует состояние
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnread(0);
    try {
      await apiFetch('/api/me/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ markAllRead: true }),
      });
      notifyChanged();
    } catch {
      // игнорируем, обновление подтянет актуальное состояние
    }
  }, []);

  return { notifications, unread, loading, error, refresh, markRead, markAllRead };
}
