import { useState, useEffect, useCallback } from 'react';
import { supabaseBrowser } from '@/lib/supabase';
import { apiFetch } from '@/lib/api-client';
import { Profile } from '@/types';

export function useAuth() {
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const fetchProfile = useCallback(async (_userId: string) => {
    // Основной путь — серверный профиль (Supabase + файловый fallback для расширенных полей).
    try {
      const response = await apiFetch('/api/me/profile');
      if (response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (payload?.profile) return payload.profile as Profile;
      }
    } catch {
      // сеть недоступна — пробуем прямое чтение Supabase ниже
    }

    const { data, error } = await supabaseBrowser
      .from('profiles')
      .select('*')
      .eq('id', _userId)
      .single();

    if (error) {
      console.warn('Profile fetch failed:', error.message);
      return null;
    }

    return data as Profile;
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      const { data: { session } } = await supabaseBrowser.auth.getSession();
      
      if (session?.user) {
        setUser(session.user);
        const profileData = await fetchProfile(session.user.id);
        if (profileData) {
          setProfile(profileData);
          setIsAdmin(Boolean(profileData.is_admin));
        }
      }
      
      setIsLoading(false);
    };

    initAuth();

    const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange(
      async (event, session) => {
        if (session?.user) {
          setUser(session.user);
          const profileData = await fetchProfile(session.user.id);
          if (profileData) {
            setProfile(profileData);
            setIsAdmin(Boolean(profileData.is_admin));
          }
        } else {
          setUser(null);
          setProfile(null);
          setIsAdmin(false);
        }
        setIsLoading(false);
      }
    );

    return () => subscription.unsubscribe();
  }, [fetchProfile]);

  const signUp = async (email: string, password: string, fullName: string) => {
    const { data, error } = await supabaseBrowser.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
      },
    });
    return { data, error };
  };

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabaseBrowser.auth.signInWithPassword({
      email,
      password,
    });
    return { data, error };
  };

  const signOut = async () => {
    const { error } = await supabaseBrowser.auth.signOut();
    return { error };
  };

  const updateProfile = async (updates: Partial<Profile>) => {
    if (!user) return { error: new Error('Not authenticated') };

    // Основной путь: серверный /api/me/profile (валидация, расширенные поля, файловый fallback).
    try {
      const response = await apiFetch('/api/me/profile', {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload.profile) {
        setProfile(payload.profile as Profile);
        return { data: payload.profile as Profile, error: null };
      }

      // Fallback: прямое обновление базовых полей в Supabase (если серверный API недоступен).
      const base: Record<string, unknown> = {};
      if (updates.full_name !== undefined) base.full_name = updates.full_name;
      if (updates.grade !== undefined) base.grade = updates.grade;
      if (updates.interests !== undefined) base.interests = updates.interests;
      if (updates.goals !== undefined) base.goals = updates.goals;
      if (updates.country !== undefined) base.country = updates.country;
      if (updates.language !== undefined) base.language = updates.language;
      if (Object.keys(base).length > 0) {
        const { data, error } = await supabaseBrowser
          .from('profiles')
          .update(base)
          .eq('id', user.id)
          .select()
          .single();
        if (!error && data) {
          const merged = { ...(data as Profile), ...updates } as Profile;
          setProfile(merged);
          return { data: merged, error: null };
        }
        return { data: null, error: new Error(payload?.error || error?.message || 'Failed to update profile') };
      }
      return { data: null, error: new Error(payload?.error || 'Failed to update profile') };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err : new Error('Failed to update profile') };
    }
  };

  return {
    user,
    profile,
    isLoading,
    isAdmin,
    isAuthenticated: !!user,
    signUp,
    signIn,
    signOut,
    updateProfile,
  };
}
