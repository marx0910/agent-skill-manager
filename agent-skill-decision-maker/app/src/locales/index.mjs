import * as english from './en.mjs';
import * as chinese from './zh-CN.mjs';

export const defaultLocale = english.locale;
export const locales = { [english.locale]: english, [chinese.locale]: chinese };

/** @param {string | null | undefined} value @returns {keyof typeof locales} */
export function resolveLocale(value) {
  return value && Object.hasOwn(locales, value) ? /** @type {keyof typeof locales} */ (value) : defaultLocale;
}
