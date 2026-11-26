const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, session, shell, utilityProcess } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { safeCode } = require('./backend.cjs');
const { createLog } = require('./log.cjs');
const { createPreferences, localeKey, themeKey } = require('./preferences.cjs');
const { launchBackend } = require('./worker.cjs');

const appName = 'Agent skill manager';
const smoke = process.argv.includes('--smoke-test');
const smokeReport = process.argv.find((argument) => argument.startsWith('--smoke-report='))?.slice('--smoke-report='.length);
app.setName(appName);
if (process.platform === 'win32') app.setAppUserModelId('com.skilldock.windows');
app.enableSandbox();

let smokeDirectory;
if (smoke) {
  smokeDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-skill-manager-smoke-'));
  process.env.SKILL_DOCK_HOME = path.join(smokeDirectory, 'home');
  fs.mkdirSync(process.env.SKILL_DOCK_HOME);
  const profile = path.join(smokeDirectory, 'profile');
  fs.mkdirSync(profile);
  app.setPath('userData', profile);
}

const log = createLog(app.getPath('userData'));
const dashboardDirectory = [path.join(process.resourcesPath, 'Dashboard'), path.join(app.getAppPath(), 'Dashboard')]
  .find((directory) => fs.existsSync(directory)) ?? path.join(process.resourcesPath, 'Dashboard');

let preferences;
let dashboardSession;
let dashboardCookie;
let backend;
let currentURL;
let window;
let launching = false;
let recovering = false;
let quitting = false;

function localized(english, chinese) {
  return preferences?.read()[localeKey] === 'zh-CN'
    || (!preferences && app.getLocale().toLowerCase().startsWith('zh')) ? chinese : english;
}

function allowedSender(event) {
  const sender = event.senderFrame;
  return Boolean(currentURL && window && !window.isDestroyed() && event.sender === window.webContents
    && sender && sender.parent === null && sender.url === currentURL);
}

function registerDesktopBridge() {
  ipcMain.on('desktop:read-preferences', (event) => {
    event.returnValue = allowedSender(event) ? preferences.read() : {};
  });
  ipcMain.handle('desktop:write-preference', (event, key, value) => {
    if (!allowedSender(event)) throw new Error('Desktop preference request denied');
    if (!preferences.write(key, value)) return;
    if (key === themeKey) nativeTheme.themeSource = value;
    if (key === localeKey) setMenu();
  });
  ipcMain.handle('desktop:copy-text', (event, value) => {
    if (!allowedSender(event) || typeof value !== 'string' || value.includes('\0') || value.length > 32768) {
      throw new Error('Clipboard write denied');
    }
    clipboard.writeText(value);
  });
}

function pageAction(action) {
  if (!window || window.isDestroyed() || window.webContents.getURL() !== currentURL) return;
  void window.webContents.executeJavaScript(`if (!document.querySelector('dialog[open]')) { ${action} }`)
    .catch(() => log.write('WARN', 'dashboard_action_unavailable'));
}

function importSkill() {
  pageAction(`
    const openImport = () => document.querySelector('.import-button:enabled')?.click();
    if (document.querySelector('.history-view')) {
      document.querySelector('.workspace-sections button:first-child')?.click();
      requestAnimationFrame(openImport);
    } else {
      openImport();
    }
  `);
}

function showFileAccess() {
  void dialog.showMessageBox({
    type: 'info',
    title: appName,
    message: localized('File access', '文件访问权限'),
    detail: localized(
      'This app uses your Windows account to read and write skill directories. If an operation fails, check its destination and your folder permissions. For a folder managed by Controlled folder access, review Windows Security › Virus & threat protection › Ransomware protection.',
      '应用使用当前 Windows 账户管理技能目录。操作失败时请检查目标目录以及账户权限。对于受控文件夹，请在「Windows 安全中心 › 病毒和威胁防护 › 勒索软件防护」中检查设置。',
    ),
  });
}

async function openLogs() {
  try {
    fs.mkdirSync(log.directory, { recursive: true });
    // openPath reports failures through its return value.
    if (await shell.openPath(log.directory)) log.write('WARN', 'open_logs_failed');
  } catch (error) {
    log.write('WARN', 'open_logs_failed', error);
  }
}

function setMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: localized('File', '文件'), submenu: [
      { label: localized('Import Skill…', '导入技能…'), accelerator: 'CommandOrControl+I', click: importSkill },
      { type: 'separator' },
      { role: 'quit', label: localized('Exit', '退出') },
    ] },
    { label: localized('Edit', '编辑'), submenu: [
      { role: 'undo', label: localized('Undo', '撤销') },
      { role: 'redo', label: localized('Redo', '重做') },
      { type: 'separator' },
      { role: 'cut', label: localized('Cut', '剪切') },
      { role: 'copy', label: localized('Copy', '复制') },
      { role: 'paste', label: localized('Paste', '粘贴') },
      { role: 'selectAll', label: localized('Select all', '全选') },
    ] },
    { label: localized('View', '查看'), submenu: [
      { label: localized('Refresh', '刷新'), accelerator: 'CommandOrControl+R',
        click: () => pageAction("document.querySelector('.refresh-button:enabled')?.click()") },
      { type: 'separator' },
      { role: 'resetZoom', label: localized('Actual size', '实际大小') },
      { role: 'zoomIn', label: localized('Zoom in', '放大') },
      { role: 'zoomOut', label: localized('Zoom out', '缩小') },
    ] },
    { label: localized('Help', '帮助'), submenu: [
      { label: localized('File access…', '文件访问权限…'), click: showFileAccess },
      { label: localized('Open logs folder', '打开日志目录'), click: openLogs },
      { label: localized('About', '关于'), click: () => {
        void dialog.showMessageBox({ type: 'info', title: appName, message: appName,
          detail: localized(`Version ${app.getVersion()}`, `版本 ${app.getVersion()}`) });
      } },
    ] },
  ]));
}

async function prepareSession(service) {
  const origin = new URL(service.url).origin;
  if (!dashboardSession) {
    dashboardSession = session.fromPartition('agent-skill-manager-dashboard', { cache: false });
    await dashboardSession.setProxy({ mode: 'direct' });
    dashboardSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    dashboardSession.setPermissionCheckHandler(() => false);
    dashboardSession.on('will-download', (event) => event.preventDefault());
  }
  const profile = dashboardSession;
  profile.webRequest.onBeforeRequest((details, callback) => {
    const requested = new URL(details.url);
    const embeddedImage = details.resourceType === 'image' && details.url.startsWith('data:image/');
    callback({ cancel: !embeddedImage && (requested.protocol !== 'http:' || requested.origin !== origin) });
  });
  if (dashboardCookie) await profile.cookies.remove(dashboardCookie.url, dashboardCookie.name);
  await profile.cookies.set({
    url: service.url, name: service.cookie, value: service.secret,
    path: '/', httpOnly: true, sameSite: 'strict',
  });
  dashboardCookie = { url: service.url, name: service.cookie };
  return profile;
}

function openWindow(profile) {
  const ico = path.join(process.resourcesPath, 'agent-skill-manager.ico');
  const browser = new BrowserWindow({
    title: appName,
    width: 1230,
    height: 780,
    minWidth: 790,
    minHeight: 560,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141414' : '#f3f5f9',
    icon: fs.existsSync(ico) ? ico : path.join(dashboardDirectory, 'app', 'dist', 'this-is-my-house-dolphin-ink-light.png'),
    webPreferences: {
      session: profile,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: false,
    },
  });
  const deny = (event) => event.preventDefault();
  browser.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
    browser.webContents.on(event, deny);
  }
  browser.webContents.on('render-process-gone', (_event, details) => {
    log.write('ERROR', 'renderer_exited', details.reason.toUpperCase().replaceAll('-', '_'));
    if (!quitting && !launching) void recover();
  });
  browser.once('closed', () => { if (window === browser) window = undefined; });
  return browser;
}

function startWorker() {
  return launchBackend({
    utilityProcess,
    dashboardDirectory,
    homeDirectory: process.env.SKILL_DOCK_HOME ? path.resolve(process.env.SKILL_DOCK_HOME) : app.getPath('home'),
    log: log.write,
  });
}

async function startDashboard() {
  if (launching || quitting) return;
  launching = true;
  let failed = false;
  try {
    const worker = backend = startWorker();
    void worker.exited.then(() => {
      if (!quitting && !launching && backend === worker && !worker.stopping) void recover();
    });
    const service = await worker.ready;
    const profile = await prepareSession(service);
    if (quitting) return;
    currentURL = service.url;
    window = openWindow(profile);
    const browser = window;
    await browser.loadURL(currentURL);
    let rendered = false;
    for (let attempt = 0; attempt < 30 && !quitting && !worker.terminated; attempt++) {
      rendered = await browser.webContents.executeJavaScript("Boolean(document.querySelector('.app-header'))");
      if (rendered) break;
      await wait(150);
    }
    if (!quitting) {
      if (!rendered || worker.terminated) throw Object.assign(new Error('Dashboard did not render'), { code: 'DASHBOARD_UNAVAILABLE' });
      browser.show();
      log.write('INFO', 'dashboard_loaded');
    }
  } catch (error) {
    log.write('ERROR', 'dashboard_start_failed', error);
    failed = true;
  } finally {
    launching = false;
  }
  if (failed && !quitting) await recover();
}

async function recover() {
  if (recovering || quitting) return;
  recovering = true;
  currentURL = undefined;
  if (window && !window.isDestroyed()) window.destroy();
  if (await backend?.stop() === false) {
    app.exit(1);
    return;
  }
  if (quitting) return;
  const { response } = await dialog.showMessageBox({
    type: 'error',
    title: appName,
    message: localized('Could not open the local dashboard', '无法打开本地管理界面'),
    detail: localized('Retry the app. If the error continues, reinstall or re-extract the complete application package.',
      '请重试。如果仍无法打开，请重新安装或完整解压应用包。'),
    buttons: [localized('Retry', '重试'), localized('Exit', '退出')],
    defaultId: 0,
    cancelId: 1,
  });
  recovering = false;
  if (response === 0) void startDashboard();
  else app.quit();
}

async function runSmoke() {
  let code = 1;
  let result;
  try {
    backend = startWorker();
    const service = await backend.ready;
    const options = { headers: { Cookie: `${service.cookie}=${service.secret}`, 'X-Skill-Dock': '1' },
      signal: AbortSignal.timeout(10_000) };
    const denied = await fetch(service.url, { signal: options.signal });
    const page = await fetch(service.url, options);
    const overview = await fetch(new URL('/api/catalog', service.url), options);
    const data = overview.ok ? await overview.json() : undefined;
    if (denied.status !== 403 || !page.ok || !Array.isArray(data?.tools) || data.tools.length === 0) {
      throw Object.assign(new Error('Packaged backend smoke failed'), { code: 'SMOKE_HTTP_FAILED' });
    }
    code = 0;
    result = { event: 'smoke_passed', tools: data.tools.length };
  } catch (error) {
    log.write('ERROR', 'smoke_failed', error);
    result = { event: 'smoke_failed', code: safeCode(error, 'SMOKE_START_FAILED') };
  } finally {
    if (await backend?.stop() === false) {
      code = 1;
      result = { event: 'smoke_failed', code: 'BACKEND_KILL_TIMEOUT' };
    }
    const line = `${JSON.stringify(result)}\n`;
    try {
      if (smokeReport) fs.writeFileSync(path.resolve(smokeReport), line, 'utf8');
      else process.stdout.write(line);
    } finally {
      try { fs.rmSync(smokeDirectory, { recursive: true, force: true }); } catch { /* Chromium may still hold profile files open. */ }
      app.exit(code);
    }
  }
}

if (!smoke && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window && !window.isDestroyed()) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app.on('window-all-closed', () => { if (!recovering && !launching) app.quit(); });
  app.on('before-quit', (event) => {
    if (!backend || backend.terminated) {
      quitting = true;
      return;
    }
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void backend.stop().then((stopped) => stopped ? app.quit() : app.exit(1));
  });
  void app.whenReady().then(() => {
    if (smoke) return runSmoke();
    preferences = createPreferences(app.getPath('userData'), app.getLocale(), log.write);
    nativeTheme.themeSource = preferences.read()[themeKey];
    registerDesktopBridge();
    setMenu();
    log.write('INFO', 'desktop_started');
    return startDashboard();
  }).catch((error) => {
    log.write('ERROR', 'desktop_start_failed', error);
    app.exit(1);
  });
}
