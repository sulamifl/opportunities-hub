import type { DiscoverySource } from './sources';

/** Публичное представление источника для админ-панели (без служебных полей). */
export function publicSource(source: DiscoverySource) {
  return {
    id: source.id,
    name: source.name,
    url: source.url,
    kind: source.kind,
    language: source.language,
    maxItems: source.maxItems,
    minLinkText: source.minLinkText,
    enabled: source.enabled,
    note: source.note,
    categoryHint: source.categoryHint,
    builtin: Boolean(source.builtin),
    apiConfig: source.apiConfig,
  };
}
