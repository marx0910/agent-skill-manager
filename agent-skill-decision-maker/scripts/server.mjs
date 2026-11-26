import express from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultLocale, locales } from '../app/src/locales/index.mjs';
import { createCatalog } from './catalog.mjs';
import { DockError, errorPayload, withDiagnostics } from './errors.mjs';
import { MAX_UPLOAD_BYTES, prepareFolderUpload, prepareZip } from './packages.mjs';

const dist = fileURLToPath(new URL('../app/dist/', import.meta.url));
const PREVIEW_TTL = 10 * 60 * 1000;
const MAX_PREVIEWS = 6;
const supportedLocales = Object.keys(locales);
const securityPolicy = [
  "default-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

function bindDiagnostics(_request, response, next) {
  // Bind after body parsing so the async work in each route has its request's language.
  withDiagnostics(response.locals.messages.diagnostics, next);
}

export function createApp(catalog = createCatalog()) {
  const app = express();
  app.disable('x-powered-by');
  const previews = new Map();
  let preparing = 0;

  async function discard(token) {
    const preview = previews.get(token);
    if (!preview || preview.installing) return;
    previews.delete(token);
    await preview.data.cleanup();
  }

  const cleanupTimer = setInterval(() => {
    for (const [token, preview] of previews) {
      if (preview.expires < Date.now()) void discard(token).catch(console.error);
    }
  }, 60 * 1000);
  cleanupTimer.unref();

  app.use((request, response, next) => {
    const locale = request.acceptsLanguages(supportedLocales) || defaultLocale;
    const messages = locales[locale];
    response.locals.messages = messages;
    const port = request.socket.localPort;
    const host = request.get('Host');
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
      response.status(403).json({ code: 'LOCAL_ONLY', message: messages.diagnostics.localOnly });
      return;
    }
    response.set({
      'Content-Security-Policy': securityPolicy,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });

  const api = express.Router();
  api.use((request, response, next) => {
    const { locale, diagnostics } = response.locals.messages;
    response.set('Content-Language', locale).vary('Accept-Language');
    const origin = request.get('Origin');
    if (request.get('X-Skill-Dock') !== '1'
      || (origin && origin !== `http://${request.get('Host')}`)
      || request.get('Sec-Fetch-Site') === 'cross-site') {
      response.status(403).json({ code: 'LOCAL_ONLY', message: diagnostics.localActionOnly });
      return;
    }
    response.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '7mb', inflate: false }), bindDiagnostics);

  api.get('/catalog', async (_request, response) => response.json(await catalog.catalog()));
  api.get('/history', async (request, response) => {
    const { tool, query } = request.query;
    if ([tool, query].some(value => value !== undefined && typeof value !== 'string')) {
      throw new DockError('INVALID_REQUEST', response.locals.messages.diagnostics.invalidRequest);
    }
    response.json(await catalog.history({ tool, query }));
  });
  async function applyHistoryAction(request, response, action) {
    const ids = request.body?.ids;
    const { diagnostics } = response.locals.messages;
    if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim())) {
      throw new DockError('INVALID_REQUEST', diagnostics.invalidRequest);
    }
    const results = [];
    for (const id of new Set(ids)) {
      try {
        results.push({ id, ...await action(id) });
      } catch (failure) {
        const { code, message } = errorPayload(failure, diagnostics);
        results.push({ id, error: message, code });
      }
    }
    response.json({ results });
  }
  api.post('/history/restore', (request, response) => applyHistoryAction(request, response, catalog.restore));
  api.post('/history/clear', (request, response) => {
    if (request.body?.confirmed !== true) throw new DockError('INVALID_REQUEST', response.locals.messages.diagnostics.invalidRequest);
    return applyHistoryAction(request, response, catalog.clearHistory);
  });
  api.post('/import/preview', express.raw({
    type: ['application/zip', 'multipart/form-data'],
    limit: MAX_UPLOAD_BYTES,
    inflate: false,
  }), bindDiagnostics, async (request, response) => {
    const { diagnostics } = response.locals.messages;
    await Promise.all([...previews].filter(([, preview]) => preview.expires < Date.now()).map(([token]) => discard(token)));
    if (preparing + previews.size >= MAX_PREVIEWS) {
      throw new DockError('BUSY', diagnostics.previewLimit, { status: 429 });
    }
    preparing++;
    try {
      let data;
      if (request.is('application/zip')) {
        data = await prepareZip(request.body);
      } else if (request.is('multipart/form-data')) {
        let form;
        try {
          form = await new Response(request.body, { headers: { 'Content-Type': request.get('Content-Type') } }).formData();
        } catch {
          throw new DockError('INVALID_ENTRY', diagnostics.folderUploadFailed);
        }
        data = await prepareFolderUpload(form);
      } else if (request.is('application/json')) {
        data = await catalog.preparePath(request.body?.path);
      } else {
        throw new DockError('INVALID_SOURCE', diagnostics.invalidSource);
      }
      const token = randomUUID();
      previews.set(token, { data, expires: Date.now() + PREVIEW_TTL, installing: false });
      response.status(201).json({ token, skills: data.summary });
    } finally {
      preparing--;
    }
  });
  api.delete('/import/preview/:token', async (request, response) => {
    await discard(request.params.token);
    response.status(204).end();
  });
  api.post('/import', async (request, response) => {
    const { diagnostics } = response.locals.messages;
    const { token, tools } = request.body ?? {};
    const preview = previews.get(token);
    if (!preview || preview.expires < Date.now()) {
      throw new DockError('EXPIRED_PREVIEW', diagnostics.previewExpired, { status: 410 });
    }
    if (preview.installing) throw new DockError('BUSY', diagnostics.importBusy, { status: 409 });
    preview.installing = true;
    let result;
    try {
      result = await catalog.install(preview.data, tools);
    } finally {
      preview.installing = false;
    }
    await discard(token).catch(console.error);
    response.status(201).json(result);
  });

  api.get('/installs/:id', async (request, response) => response.json(await catalog.detail(request.params.id)));
  api.put('/installs/:id', async (request, response) => {
    const { content, revision } = request.body ?? {};
    response.json(await catalog.edit(request.params.id, content, revision));
  });
  api.delete('/installs/:id', async (request, response) => {
    response.json(await catalog.remove(request.params.id, request.body?.revision));
  });
  api.use((_request, response) => response.status(404).json({
    code: 'NOT_FOUND',
    message: response.locals.messages.diagnostics.actionMissing,
  }));

  app.use('/api', api);
  app.use(express.static(dist, {
    dotfiles: 'deny',
    setHeaders(response, file) {
      if (file.endsWith('.html')) response.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.get('/', (_request, response) => {
    const { locale, diagnostics } = response.locals.messages;
    response.status(503).set('Content-Language', locale).vary('Accept-Language').type('text').send(diagnostics.buildRequired);
  });
  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    const { diagnostics } = response.locals.messages;
    if (error.type === 'entity.too.large') {
      return response.status(413).json({ code: 'PACKAGE_TOO_LARGE', message: diagnostics.uploadSizeLimit });
    }
    if (['entity.parse.failed', 'encoding.unsupported'].includes(error.type)) {
      return response.status(400).json({ code: 'INVALID_REQUEST', message: diagnostics.invalidRequest });
    }
    if (!(error instanceof DockError)) console.error(error);
    response.status(error instanceof DockError ? error.status : 500).json(errorPayload(error, diagnostics));
  });

  return {
    app,
    async closePreviews() {
      clearInterval(cleanupTimer);
      await Promise.allSettled([...previews.keys()].map(discard));
    },
  };
}

export async function startServer(port, listener) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('端口需要是 0 到 65535 的整数。');
  }
  if (!existsSync(fileURLToPath(new URL('../app/dist/index.html', import.meta.url)))) {
    throw new Error('找不到前端构建结果。请先在 Skill 目录运行 npm run build。');
  }
  const { app, closePreviews } = createApp();
  const server = listener ?? app.listen(port, '127.0.0.1');
  try {
    if (listener) server.on('request', app);
    else await new Promise((ready, fail) => {
      server.once('error', fail);
      server.once('listening', () => {
        server.off('error', fail);
        ready();
      });
    });
  } catch (error) {
    await closePreviews();
    if (error.code === 'EADDRINUSE') throw new Error(`端口 ${port} 已被占用，请通过 --port 指定其他端口。`);
    throw error;
  }
  const stop = () => server.close();
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
  server.once('close', () => {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, stop);
    void closePreviews();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { port: { type: 'string', default: '4316' } } });
    if (!/^\d+$/.test(values.port)) throw new Error('端口需要是 0 到 65535 的整数。');
    console.log(`Skill Dock ${await startServer(Number(values.port))}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
