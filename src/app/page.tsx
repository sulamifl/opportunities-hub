import { redirect } from 'next/navigation';

/**
 * Корневой маршрут вне `[locale]`: middleware next-intl сам определяет язык и
 * перенаправляет на /ru, /en или /kz. Этот fallback нужен для статической сборки.
 */
export default function RootPage() {
  redirect('/ru');
}
