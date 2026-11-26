const fs = require('node:fs');
const path = require('node:path');

const maxBytes = 512 * 1024;

function createLog(directory) {
  const logDirectory = path.join(directory, 'logs');
  const file = path.join(logDirectory, 'app.log');
  return {
    directory: logDirectory,
    write(level, event, failure) {
      const rawCode = typeof failure === 'string' ? failure : failure?.code;
      const code = (typeof rawCode === 'string' && /^[A-Z0-9_]{1,48}$/.test(rawCode)) ? ` code=${rawCode}` : '';
      const line = `${new Date().toISOString()} [${level}] windows ${event}${code}\n`;
      try {
        fs.mkdirSync(logDirectory, { recursive: true });
        if (fs.existsSync(file) && fs.statSync(file).size >= maxBytes) fs.renameSync(file, `${file}.1`);
        fs.appendFileSync(file, line, { mode: 0o600 });
      } catch {
        process.stderr.write(line);
      }
    },
  };
}

module.exports = { createLog };
