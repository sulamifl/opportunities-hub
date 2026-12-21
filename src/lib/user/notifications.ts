import { getPublicCatalog } from '@/lib/catalog/server';
import { daysUntilDeadline, recommendOpportunities } from '@/lib/catalog/filter';
import {
  addNotificationIfAbsent,
  getUserProfile,
  listFavoriteIds,
  listNotifications,
  listTrackerEntries,
} from './store';
import type { AppNotification } from '@/types';

/**
 * Ленивая генерация уведомлений (без отдельного воркера):
 *  - напоминания о дедлайнах для отслеживаемых заявок (за 14 дней, один раз на дату);
 *  - персональные подборки «новая подходящая возможность» по профилю (по одной за вызов).
 * Дедупликация по dedupe_key в файле и в таблице notifications.
 */
export async function ensureGeneratedNotifications(userId: string): Promise<void> {
  try {
    const [tracker, catalog] = await Promise.all([listTrackerEntries(userId), getPublicCatalog()]);
    const byId = new Map(catalog.map((o) => [o.id, o]));
    const now = new Date();

    for (const entry of tracker) {
      if (entry.status !== 'interested' && entry.status !== 'planning') continue;
      const opp = byId.get(entry.opportunity_id);
      if (!opp || !opp.deadline) continue;
      const days = daysUntilDeadline(opp.deadline, now);
      if (days === null || days < 0 || days > 14) continue;
      await addNotificationIfAbsent(userId, {
        opportunity_id: opp.id,
        type: 'deadline_reminder',
        title: opp.title,
        body: opp.deadline,
        link: `/opportunities/${opp.id}`,
        opportunity_title: opp.title,
        deadline: opp.deadline,
        dedupe_key: `deadline:${opp.id}:${opp.deadline}`,
      });
    }

    const profile = await getUserProfile(userId);
    const hasSignal =
      profile.interests.length > 0 ||
      Boolean(profile.age) ||
      Boolean(profile.grade) ||
      Boolean(profile.country_of_residence) ||
      Boolean(profile.citizenship);
    if (!hasSignal) return;

    const recs = recommendOpportunities(profile, catalog, { limit: 5, now });
    const trackerIds = new Set(tracker.map((t) => t.opportunity_id));
    const favoriteIds = new Set(await listFavoriteIds(userId));
    for (const rec of recs) {
      const opp = rec.opportunity;
      if (trackerIds.has(opp.id) || favoriteIds.has(opp.id)) continue;
      if (rec.score < 5.5) break;
      const created = await addNotificationIfAbsent(userId, {
        opportunity_id: opp.id,
        type: 'new_match',
        title: opp.title,
        body: rec.reasons.join(','),
        link: `/opportunities/${opp.id}`,
        opportunity_title: opp.title,
        dedupe_key: `match:${opp.id}`,
      });
      if (created) break; // не больше одной новой подборки за один запрос
    }
  } catch (error) {
    console.warn('[notifications] generation failed:', error instanceof Error ? error.message : error);
  }
}

export async function getUserNotifications(userId: string): Promise<AppNotification[]> {
  await ensureGeneratedNotifications(userId);
  return listNotifications(userId);
}
