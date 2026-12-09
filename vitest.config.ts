import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Тесты крутятся на чистом Node: конвейер discovery — это серверный код без React.
 * Алиас `@` повторяет tsconfig, иначе импорты вида `@/lib/rag/embed` не разрешатся.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    reporters: ['default'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
