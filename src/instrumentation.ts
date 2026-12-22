/**
 * Запускается один раз при старте сервера Next.js.
 * Node-only часть вынесена в отдельный модуль и подключается только для nodejs-рантайма,
 * иначе webpack пытается собрать node:crypto для edge-бандла.
 * Отключается переменной DISCOVERY_AUTO_RUN=0.
 */
export function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    require('./instrumentation-node');
  }
}
