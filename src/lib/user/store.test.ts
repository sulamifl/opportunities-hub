import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const dir = path.join(os.tmpdir(), `opp-hub-user-store-${process.pid}-${Date.now()}`);
process.env.DISCOVERY_DATA_DIR = dir;
delete process.env.DISCOVERY_STORE;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_URL;

let store: typeof import('./store');

beforeEach(async () => {
  store = await import('./store');
  await fs.rm(dir, { recursive: true, force: true });
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('sanitizeProfilePatch', () => {
  it('игнорирует защищённые поля (is_admin, id, email, created_at)', () => {
    const patch = store.sanitizeProfilePatch({
      id: 'hacker',
      email: 'new@example.org',
      is_admin: true,
      created_at: '2000-01-01',
      full_name: '  Aruzhan   S. ',
    });
    expect(patch).toEqual({ full_name: 'Aruzhan S.' });
  });

  it('ограничивает возраст, класс и курс допустимыми диапазонами', () => {
    expect(store.sanitizeProfilePatch({ age: 5, grade: 20, course_year: 12 })).toEqual({
      age: null,
      grade: null,
      course_year: null,
    });
    expect(store.sanitizeProfilePatch({ age: 16, grade: 11, course_year: 2 })).toEqual({
      age: 16,
      grade: 11,
      course_year: 2,
    });
    expect(store.sanitizeProfilePatch({ age: 45 })).toEqual({ age: 45 });
  });

  it('фильтрует языки и нормализует страну проживания в country', () => {
    const patch = store.sanitizeProfilePatch({
      languages: ['RU', 'de', 'en', 'ru'],
      language: 'EN',
      country_of_residence: '  Kazakhstan ',
    });
    expect(patch).toEqual({
      languages: ['ru', 'en'],
      language: 'en',
      country_of_residence: 'Kazakhstan',
      country: 'Kazakhstan',
    });
  });

  it('отбрасывает неизвестный язык интерфейса и принимает null для очистки полей', () => {
    expect(store.sanitizeProfilePatch({ language: 'xx' })).toEqual({});
    expect(store.sanitizeProfilePatch({ citizenship: null, country_of_residence: null })).toEqual({
      citizenship: null,
      country_of_residence: null,
      country: null,
    });
  });
});

describe('профиль пользователя', () => {
  it('создаёт и обновляет расширенный профиль, позволяя очистить необязательные поля', async () => {
    const created = await store.getUserProfile('user-1', 'aruzhan@example.org');
    expect(created).toMatchObject({
      id: 'user-1',
      email: 'aruzhan@example.org',
      full_name: '',
      interests: [],
      goals: [],
      language: 'ru',
      languages: ['ru'],
      is_admin: false,
    });

    const updated = await store.updateUserProfile(
      'user-1',
      {
        full_name: 'Aruzhan S.',
        age: 16,
        grade: 10,
        education_level: 'school',
        country_of_residence: 'Kazakhstan',
        citizenship: 'Kazakhstan',
        languages: ['ru', 'en'],
        interests: ['Computer Science', 'Mathematics'],
        goals: ['Win olympiads and competitions'],
        language: 'en',
        is_admin: true,
      },
      'aruzhan@example.org'
    );
    expect(updated).toMatchObject({
      full_name: 'Aruzhan S.',
      age: 16,
      grade: 10,
      education_level: 'school',
      country_of_residence: 'Kazakhstan',
      citizenship: 'Kazakhstan',
      languages: ['ru', 'en'],
      interests: ['Computer Science', 'Mathematics'],
      language: 'en',
      is_admin: false,
    });

    const cleared = await store.updateUserProfile('user-1', { age: null, citizenship: null });
    expect(cleared.age).toBeUndefined();
    expect(cleared.citizenship).toBeUndefined();
    expect(cleared.full_name).toBe('Aruzhan S.');
  });

  it('изолирует профили разных пользователей', async () => {
    await store.updateUserProfile('user-a', { full_name: 'A', interests: ['Physics'] });
    await store.updateUserProfile('user-b', { full_name: 'B', interests: ['Art'] });
    expect((await store.getUserProfile('user-a')).interests).toEqual(['Physics']);
    expect((await store.getUserProfile('user-b')).interests).toEqual(['Art']);
  });
});

describe('избранное', () => {
  it('добавляет без дубликатов, перечисляет и удаляет', async () => {
    await store.addFavorite('u1', 'opp-a');
    await store.addFavorite('u1', 'opp-b');
    await store.addFavorite('u1', 'opp-a');
    await store.addFavorite('u1', '   ');
    expect(await store.listFavoriteIds('u1')).toEqual(['opp-b', 'opp-a']);

    await store.removeFavorite('u1', 'opp-b');
    expect(await store.listFavoriteIds('u1')).toEqual(['opp-a']);
    expect(await store.listFavoriteIds('u2')).toEqual([]);
  });
});

describe('трекер заявок', () => {
  it('создаёт, обновляет статус и заметки, удаляет запись', async () => {
    const first = await store.upsertTrackerEntry('u1', { opportunityId: 'opp-1', status: 'interested', notes: '  Хочу участвовать  ' });
    expect(first.error).toBeUndefined();
    expect(first.entry).toMatchObject({ opportunity_id: 'opp-1', status: 'interested', notes: 'Хочу участвовать' });

    const updated = await store.upsertTrackerEntry('u1', { opportunityId: 'opp-1', status: 'applied' });
    expect(updated.entry).toMatchObject({ status: 'applied', notes: 'Хочу участвовать' });
    // id записи не меняется при обновлении
    expect(updated.entry?.id).toBe(first.entry?.id);

    const notesCleared = await store.upsertTrackerEntry('u1', { opportunityId: 'opp-1', status: 'applied', notes: '' });
    expect(notesCleared.entry?.notes).toBe('');

    const entries = await store.listTrackerEntries('u1');
    expect(entries).toHaveLength(1);
    expect(entries[0].status).toBe('applied');

    await store.deleteTrackerEntry('u1', 'opp-1');
    expect(await store.listTrackerEntries('u1')).toEqual([]);
  });

  it('отклоняет неизвестный статус и пустой id', async () => {
    expect((await store.upsertTrackerEntry('u1', { opportunityId: 'opp-1', status: 'hacked' })).error).toBeTruthy();
    expect((await store.upsertTrackerEntry('u1', { opportunityId: '  ', status: 'applied' })).error).toBeTruthy();
    expect(await store.listTrackerEntries('u1')).toEqual([]);
  });
});

describe('уведомления', () => {
  const input = {
    opportunity_id: 'opp-1',
    type: 'deadline_reminder' as const,
    title: 'Deadline soon',
    body: '3 days left',
    link: '/ru/opportunities/opp-1',
    opportunity_title: 'Olympiad',
    deadline: '2027-01-01',
  };

  it('создаёт уведомление и не дублирует по dedupe_key', async () => {
    const first = await store.addNotificationIfAbsent('u1', { ...input, dedupe_key: 'deadline:opp-1:2027-01-01:3' });
    expect(first).not.toBeNull();
    const duplicate = await store.addNotificationIfAbsent('u1', { ...input, dedupe_key: 'deadline:opp-1:2027-01-01:3' });
    expect(duplicate).toBeNull();
    const other = await store.addNotificationIfAbsent('u1', { ...input, type: 'new_match', dedupe_key: 'new_match:opp-1' });
    expect(other).not.toBeNull();

    const list = await store.listNotifications('u1');
    expect(list).toHaveLength(2);
    expect(list.every((n) => n.is_read === false && n.user_id === 'u1')).toBe(true);
    // dedupe_key не утекает наружу
    expect(list.some((n) => 'dedupe_key' in n)).toBe(false);
  });

  it('отмечает одно или все уведомления прочитанными', async () => {
    const first = await store.addNotificationIfAbsent('u1', { ...input, dedupe_key: 'k1' });
    await store.addNotificationIfAbsent('u1', { ...input, dedupe_key: 'k2' });
    expect(first).not.toBeNull();
    if (!first) return;

    expect(await store.markNotificationRead('u1', 'missing', true)).toBe(false);
    expect(await store.markNotificationRead('u1', first.id, true)).toBe(true);
    let list = await store.listNotifications('u1');
    expect(list.filter((n) => n.is_read)).toHaveLength(1);

    await store.markAllNotificationsRead('u1');
    list = await store.listNotifications('u1');
    expect(list.every((n) => n.is_read)).toBe(true);

    // чужой пользователь не видит уведомления u1 и не может их менять
    expect(await store.listNotifications('u2')).toEqual([]);
    expect(await store.markNotificationRead('u2', first.id, false)).toBe(false);
  });
});
