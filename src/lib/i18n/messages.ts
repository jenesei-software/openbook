import en from '../../locales/en.json';
import ru from '../../locales/ru.json';

/**
 * UI copy lives only in `src/locales/<locale>.json`.
 * `en.json` is the reference; key parity is enforced by `pnpm locales:check`.
 */
export type MessageKey = keyof typeof ru;

export const messages = { ru, en } as const;

export type LocaleMessages = Record<MessageKey, string>;
