import { timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { createApp } from './server.mjs';

const report = (event, fields) => process.stdout.write(JSON.stringify({ event, ...fields }) + '\n');
const safeCode = (failure) => typeof failure?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(failure.code)
  ? failure.code : 'BACKEND_ERROR';

// The shared engine writes errors to stderr by default. Report only the code in macOS logs.
console.error = (failure) => report('error', { code: safeCode(failure) });

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
let shutdownRequested = false;
let stop;
const requestShutdown = () => {
  shutdownRequested = true;
  stop?.();
};
input.on('close', requestShutdown);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, requestShutdown);

function authorized(request, host, cookie, secret) {
  if (request.headers.host !== host) return false;
  for (const item of (request.headers.cookie ?? '').split(';')) {
    const candidate = item.trim();
    if (!candidate.startsWith(cookie + '=')) continue;
    const value = Buffer.from(candidate.slice(cookie.length + 1));
    return value.length === secret.length && timingSafeEqual(value, secret);
  }
  return false;
}

async function start(line) {
  let options;
  try {
    options = JSON.parse(line);
  } catch {
    report('error', { code: 'INVALID_BOOTSTRAP' });
    process.exitCode = 1;
    input.close();
    return;
  }
  if (typeof options?.secret !== 'string' || !/^[a-f0-9]{64}$/.test(options.secret)
    || typeof options.cookie !== 'string' || !/^skilldock_[a-f0-9]{32}$/.test(options.cookie)) {
    report('error', { code: 'INVALID_BOOTSTRAP' });
    process.exitCode = 1;
    input.close();
    return;
  }
  if (!existsSync(new URL('../app/dist/index.html', import.meta.url))) {
    report('error', { code: 'MISSING_DASHBOARD' });
    process.exitCode = 1;
    input.close();
    return;
  }

  const secret = Buffer.from(options.secret);
  const { app, closePreviews } = createApp();
  let host;
  const server = createServer((request, response) => {
    if (!authorized(request, host, options.cookie, secret)) {
      // Avoid a browser challenge and keep unauthorized responses out of the cache.
      response.writeHead(403, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    app(request, response);
  });
  try {
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
  } catch (failure) {
    await closePreviews();
    throw failure;
  }
  const { port } = server.address();
  host = `127.0.0.1:${port}`;
  stop = () => {
    stop = undefined;
    server.close();
    input.close();
  };
  server.once('close', () => {
    // After active HTTP writes finish, clear previews and let the runtime exit.
    void closePreviews().catch(console.error);
  });
  if (shutdownRequested) {
    stop();
    return;
  }
  report('ready', { port });
}

input.once('line', (line) => {
  void start(line).catch((failure) => {
    report('error', { code: safeCode(failure) });
    process.exitCode = 1;
    input.close();
  });
});
