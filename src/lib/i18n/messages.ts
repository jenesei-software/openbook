import deDE from '../../locales/de-DE.json';
import enUS from '../../locales/en-US.json';
import esES from '../../locales/es-ES.json';
import hiIN from '../../locales/hi-IN.json';
import itIT from '../../locales/it-IT.json';
import plPL from '../../locales/pl-PL.json';
import ptBR from '../../locales/pt-BR.json';
import ruRU from '../../locales/ru-RU.json';
import zhHansCN from '../../locales/zh-Hans-CN.json';
import type { AppLocale } from './locales';

/**
 * UI copy lives only in `src/locales/<locale>.json`.
 * `en-US.json` is the reference; key parity is enforced by `pnpm locales:check`.
 */
export type MessageKey = keyof typeof enUS;

export type LocaleMessages = Record<MessageKey, string>;

export const messages = {
  'en-US': enUS,
  'ru-RU': ruRU,
  'es-ES': esES,
  'de-DE': deDE,
  'it-IT': itIT,
  'pt-BR': ptBR,
  'pl-PL': plPL,
  'zh-Hans-CN': zhHansCN,
  'hi-IN': hiIN,
} satisfies Record<AppLocale, LocaleMessages>;
