import enUS from '../../locales/en-US.json';
import ruRU from '../../locales/ru-RU.json';

/**
 * UI copy lives only in `src/locales/<locale>.json`.
 * `en-US.json` is the reference; key parity is enforced by `pnpm locales:check`.
 */
export type MessageKey = keyof typeof enUS;

export const messages = { 'en-US': enUS, 'ru-RU': ruRU } as const;

export type LocaleMessages = Record<MessageKey, string>;
