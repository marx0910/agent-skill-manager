const fs = require('node:fs');
const path = require('node:path');

const themeKey = 'skill-dock-theme';
const localeKey = 'skill-dock-locale';
const pageSizeKeys = new Set(['skill-dock-page-size', 'skill-dock-history-page-size']);

function validPreference(key, value) {
  if (key === themeKey) return ['light', 'dark', 'system'].includes(value);
  if (key === localeKey) return ['en', 'zh-CN'].includes(value);
  if (!pageSizeKeys.has(key) || typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) return false;
  return Number.isSafeInteger(Number(value));
}

function createPreferences(userDirectory, systemLocale, log) {
  const file = path.join(userDirectory, 'preferences.json');
  const temporary = `${file}.tmp`;
  const values = {
    [themeKey]: 'system',
    [localeKey]: systemLocale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en',
    'skill-dock-page-size': '10',
    'skill-dock-history-page-size': '10',
  };
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const key of Object.keys(values)) {
      if (validPreference(key, saved?.[key])) values[key] = saved[key];
    }
  } catch (error) {
    if (error.code !== 'ENOENT') log('WARN', 'preferences_read_failed', error);
  }
  return {
    read: () => ({ ...values }),
    write(key, value) {
      if (!validPreference(key, value) || values[key] === value) return false;
      values[key] = value;
      try {
        fs.writeFileSync(temporary, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 });
        fs.renameSync(temporary, file);
      } catch (error) {
        log('WARN', 'preferences_write_failed', error);
      }
      return true;
    },
  };
}

module.exports = { createPreferences, themeKey, localeKey };
