export const LOCALE_CODES = [
  'en-US',
  'ru-RU',
  'es-ES',
  'de-DE',
  'it-IT',
  'pt-BR',
  'pl-PL',
  'zh-Hans-CN',
  'hi-IN',
] as const;

export type AppLocale = (typeof LOCALE_CODES)[number];

export interface LocaleInfo {
  code: AppLocale;
  label: string;
  aliases: readonly string[];
}

export const LOCALES: readonly LocaleInfo[] = [
  { code: 'en-US', label: 'English', aliases: ['en', 'eng'] },
  { code: 'ru-RU', label: 'Русский', aliases: ['ru', 'rus'] },
  { code: 'es-ES', label: 'Español', aliases: ['es', 'spa'] },
  { code: 'de-DE', label: 'Deutsch', aliases: ['de', 'ger', 'deu'] },
  { code: 'it-IT', label: 'Italiano', aliases: ['it', 'ita'] },
  { code: 'pt-BR', label: 'Português (Brasil)', aliases: ['pt', 'por', 'pt-PT'] },
  { code: 'pl-PL', label: 'Polski', aliases: ['pl', 'pol'] },
  { code: 'zh-Hans-CN', label: '简体中文', aliases: ['zh', 'zho', 'chi', 'zh-CN', 'zh-Hans'] },
  { code: 'hi-IN', label: 'हिन्दी', aliases: ['hi', 'hin'] },
];

export const DEFAULT_LOCALE: AppLocale = 'ru-RU';
