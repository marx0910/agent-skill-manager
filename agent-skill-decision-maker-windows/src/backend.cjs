const { timingSafeEqual } = require('node:crypto');
const { existsSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function safeCode(error, fallback = 'BACKEND_ERROR') {
  const code = error?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,48}$/.test(code) ? code : fallback;
}

function authorized(request, name, expected) {
  if (request.headers.host !== `127.0.0.1:${request.socket.localPort}`) return false;
  const prefix = `${name}=`;
  for (const item of (request.headers.cookie ?? '').split(';')) {
    const candidate = item.trim();
    if (!candidate.startsWith(prefix)) continue;
    const value = Buffer.from(candidate.slice(prefix.length));
    return value.length === expected.length && timingSafeEqual(value, expected);
  }
  return false;
}

async function startBackend({ dashboardDirectory, bootstrap, report = () => {} }) {
  const { cookie, secret } = bootstrap ?? {};
  if (typeof cookie !== 'string' || !/^skilldock_[a-f0-9]{32}$/.test(cookie)
    || typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) {
    throw Object.assign(new Error('Invalid backend credentials'), { code: 'INVALID_BOOTSTRAP' });
  }
  if (!existsSync(path.join(dashboardDirectory, 'app', 'dist', 'index.html'))) {
    throw Object.assign(new Error('Dashboard build is missing'), { code: 'MISSING_DASHBOARD' });
  }

  const entry = pathToFileURL(path.join(dashboardDirectory, 'scripts', 'server.mjs'));
  const { createApp } = await import(entry.href);
  const { app, closePreviews } = createApp();
  const expected = Buffer.from(secret);
  const server = http.createServer((request, response) => {
    if (!authorized(request, cookie, expected)) {
      response.writeHead(403, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    app(request, response);
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    await closePreviews();
    throw error;
  }
  server.on('error', (error) => report({ event: 'error', code: safeCode(error) }));

  let closing;
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close() {
      closing ??= new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      }).finally(closePreviews);
      return closing;
    },
  };
}

// Electron starts this sibling of the main process with a private message port.
// Requiring the exported server from ordinary Node keeps its test output untouched.
if (process.parentPort) {
  const port = process.parentPort;
  const report = (message) => port.postMessage(message);
  console.error = (error) => report({ event: 'error', code: safeCode(error) });

  let starting;
  let stopping = false;
  port.on('message', ({ data }) => {
    if (data?.command === 'start' && !starting && !stopping) {
      starting = startBackend({ ...data.options, report });
      void starting.then((service) => {
        if (!stopping) report({ event: 'ready', url: service.url });
      }).catch((error) => {
        report({ event: 'failed', code: safeCode(error) });
        // Keep the port open until the parent consumes the report and asks us to stop.
      });
    } else if (data?.command === 'stop' && !stopping) {
      stopping = true;
      void (async () => {
        try {
          const service = await starting;
          await service?.close();
        } catch (error) {
          report({ event: 'error', code: safeCode(error) });
        } finally {
          process.exit(0);
        }
      })();
    }
  });
}

module.exports = { safeCode, startBackend };
