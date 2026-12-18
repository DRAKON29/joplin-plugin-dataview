/**
 * CJS-заглушка emoji-regex для jest (пакет поставляется только как ESM,
 * который jest не ест; в проде webpack бандлит оригинал).
 * ВАЖНО: dataview строит new RegExp(source, "") — без u-флага, поэтому
 * исходник регэкспа обязан быть валидным без него (\u{...} нельзя).
 * Для тестов грамматики одного эмодзи достаточно.
 */
const EMOJI = /(?:😀)|(?:🚀)/;

// __esModule: interop TS (esModuleInterop) обязан взять наш default как есть.
module.exports = { __esModule: true, default: () => EMOJI };
