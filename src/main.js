'use strict';

const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, screen, shell, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { pathToFileURL } = require('node:url');
const { ReminderState } = require('./reminder-state');
const { normalizeAppearance, windowSize, clampBounds, reminderText, sanitizeSender, isIncomingEvent } = require('./presentation');

const ROOT = path.resolve(__dirname, '..');
const config = require('../config.json');
const manifest = require('../assets/animations.json');
const cli = process.argv.slice(1);
const smoke = cli.includes('--smoke-test');
const demo = smoke || cli.includes('--demo');
let followWechat = cli.includes('--follow-wechat');
const state = new ReminderState({ cooldownMs: Math.max(500, Number(config.cooldownMs) || 2500) });
let pet;
let tray;
let detector;
let detectorLines;
let restartTimer;
let hideTimer;
let quitTimer;
let quitting = false;
let rendererReady = false;
let pendingReminder;
let currentId = 0;
let sourceStatus = '正在启动微信检测…';
let detectorStatus = null;
let restartCount = 0;
let logFile;
let startupError = '';
let mediaError = '';
let smokeFailed = false;
let settingsWindow;
let appearance = normalizeAppearance({}, config);
let appearancePath;
let fadeTimer;
let saveTimer;
let dragTimer;
let dragStart;
let editing = false;
let activeReminder = null;
let fadingOut = false;
let smokeNextTimer;
let interactionUntil = 0;
const smokeResults = [];

function log(event, data = {}) {
  // Log only detector status and our own assets; never log chat text or window titles.
  const line = JSON.stringify({ at: new Date().toISOString(), event, ...data });
  if (logFile) {
    try { fs.appendFileSync(logFile, line + '\n'); } catch { /* logging must not stop reminders */ }
  }
}

function buildMenu() {
  if (!tray) return;
  const lines = [
    { label: '大肥鱼 · 微信提醒', enabled: false },
    { label: sourceStatus, enabled: false },
    ...(mediaError ? [{ label: '动画播放异常 · 请查看状态', enabled: false }] : []),
    { type: 'separator' },
    { label: `测试一下（${manifest.animations.length} 个随机动作）`, click: () => remind({ manual: true }) },
    { label: '调整位置、大小和动作…', click: openSettings },
    { label: '恢复右下角位置', click: () => { appearance.position = null; positionPet(); saveAppearance(); } },
    { label: '全部动作', submenu: [...new Set(manifest.animations.map((item) => item.category || '其他'))].map((category) => ({
      label: category, submenu: manifest.animations.filter((item) => (item.category || '其他') === category).map((item) => ({ label: item.label, click: () => remind({ manual: true, animationFile: item.file }) }))
    })) },
    { label: '暂停提醒', type: 'checkbox', checked: state.paused, click: (item) => {
      state.paused = item.checked;
      if (state.paused) dismiss();
      buildMenu();
    } },
    { label: '隐藏这次提醒', click: () => dismiss() },
    { type: 'separator' },
    { label: '重新连接微信检测', click: restartDetector },
    { label: '查看检测状态', click: showStatus },
    { label: '打开日志目录', click: () => shell.openPath(app.getPath('userData')) },
    { label: '使用说明与素材署名', click: () => shell.openPath(path.join(ROOT, 'README.md')) },
    { type: 'separator' },
    { label: '退出本次提醒', click: () => {
      try { fs.writeFileSync(path.join(app.getPath('userData'), 'pause-companion.flag'), ''); } catch { /* standalone mode */ }
      app.quit();
    } }
  ];
  tray.setContextMenu(Menu.buildFromTemplate(lines));
  tray.setToolTip(`微信大肥鱼提醒${state.paused ? '（已暂停）' : ''}\n${sourceStatus}`);
}

function showStatus() {
  const detail = [
    `状态：${sourceStatus}`,
    detectorStatus ? JSON.stringify(detectorStatus, null, 2) : '检测器还未返回状态。',
    '',
    '仅在收件通知或明确未读增长时提醒；消息文件写入本身不会触发。',
    '发件人来自微信提供的独立会话标题/通知字段；取不到名字时使用通用文案。',
    '姓名只用于本次气泡，不写入日志、不上传。',
    '请分别测试自己发消息和别人发消息，确认当前微信版本的识别效果。',
    '连续提醒会合并；这里的触发次数不等于消息条数。',
    `日志：${logFile || '不可用'}`
  ];
  if (startupError) detail.push('', `最近错误：${startupError}`);
  if (mediaError) detail.push('', `动画错误：${mediaError}。请保留 assets 动画文件，并使用支持透明 WebM 的 Electron。`);
  dialog.showMessageBox({ type: startupError || mediaError ? 'warning' : 'info', title: '微信检测状态', message: '大肥鱼提醒', detail: detail.join('\n') });
}

function saveAppearance() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { if (appearancePath) fs.writeFileSync(appearancePath, JSON.stringify(appearance, null, 2)); }
    catch {
      log('appearance-save-error');
      if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send('settings:save-error');
    }
  }, 200);
}
function appearanceData() { return { ...appearance, editing }; }
function broadcastAppearance() {
  if (pet && !pet.isDestroyed() && rendererReady) pet.webContents.send('reminder:appearance', appearanceData());
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send('settings:changed', appearance);
}
function positionPet() {
  if (!pet || pet.isDestroyed()) return;
  const size = windowSize(appearance);
  const display = appearance.position
    ? screen.getDisplayNearestPoint(appearance.position)
    : config.display === 'cursor' ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : screen.getPrimaryDisplay();
  const area = display.workArea;
  const margin = Math.max(0, Number(config.margin) || 18);
  const scale = Math.min(1, (area.width - 8) / size.width, (area.height - 8) / size.height);
  pet.webContents.setZoomFactor(Math.max(0.25, scale));
  const fitted = { width: Math.ceil(size.width * scale), height: Math.ceil(size.height * scale) };
  const location = appearance.position || { x: area.x + area.width - fitted.width - margin, y: area.y + area.height - fitted.height - margin };
  pet.setBounds(clampBounds({ ...location, ...fitted }, area));
  broadcastAppearance();
}
function updateAppearance(patch) {
  const allowed = Object.fromEntries(['width', 'bubbleWidth', 'fontSize', 'bubbleGap', 'durationMs', 'fadeMs'].filter((key) => Number.isFinite(patch?.[key])).map((key) => [key, patch[key]]));
  appearance = normalizeAppearance({ ...appearance, ...allowed }, config);
  positionPet(); saveAppearance();
  return appearance;
}
function fadeTo(target, callback) {
  clearInterval(fadeTimer);
  if (!pet || pet.isDestroyed()) return;
  const from = pet.getOpacity();
  const started = Date.now();
  const duration = appearance.fadeMs;
  fadeTimer = setInterval(() => {
    if (!pet || pet.isDestroyed()) { clearInterval(fadeTimer); return; }
    const progress = Math.min(1, (Date.now() - started) / duration);
    const eased = progress * progress * (3 - 2 * progress);
    pet.setOpacity(from + (target - from) * eased);
    if (progress >= 1) { clearInterval(fadeTimer); fadeTimer = null; callback?.(); }
  }, 16);
}
function dismiss(immediate = false) {
  clearTimeout(hideTimer);
  pendingReminder = null;
  if (!pet || pet.isDestroyed()) return;
  clearInterval(dragTimer); dragStart = null;
  activeReminder = null;
  const hide = () => {
    if (!pet || pet.isDestroyed()) return;
    pet.hide(); pet.setOpacity(0); pet.webContents.send('reminder:stop'); fadingOut = false;
  };
  fadingOut = true;
  if (immediate || !pet.isVisible()) { clearInterval(fadeTimer); hide(); }
  else fadeTo(0, hide);
}
function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) { settingsWindow.show(); settingsWindow.focus(); return; }
  editing = true;
  remind({ manual: true, source: 'appearance', pinned: true });
  const workArea = screen.getPrimaryDisplay().workArea;
  settingsWindow = new BrowserWindow({
    width: 570, height: Math.min(940, Math.max(620, workArea.height - 80)), minWidth: 470, minHeight: 550, title: '大肥鱼 · 外观和动作', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'settings-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  settingsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.on('closed', () => { settingsWindow = null; editing = false; broadcastAppearance(); dismiss(); });
}

function remind({ manual = false, source = 'manual', accepted = false, sender = '', animationFile, pinned = false } = {}) {
  if (!manual && state.paused) return;
  if (!accepted && !state.accept(Date.now(), manual)) return;
  if (!rendererReady) { pendingReminder = { manual, source, accepted: true, sender, animationFile, pinned }; return; }
  if (!pet || pet.isDestroyed()) return;
  const animation = manifest.animations.find((item) => item.file === animationFile) || state.pick(manifest.animations);
  const id = ++currentId;
  interactionUntil = 0;
  clearTimeout(hideTimer); clearInterval(fadeTimer); fadingOut = false;
  positionPet();
  if (!pet.isVisible()) pet.setOpacity(0);
  pet.showInactive(); pet.moveTop();
  activeReminder = { id, animation, pinned: pinned || editing };
  pet.webContents.send('reminder:play', {
    id, animation: animation.label,
    src: pathToFileURL(path.join(ROOT, 'assets', animation.file)).href,
    text: reminderText({ manual, source, sender: sanitizeSender(sender) }),
    durationMs: appearance.durationMs, pinned: activeReminder.pinned, appearance: appearanceData()
  });
  // Decoder-ready event starts the fade; a fallback still handles a broken renderer.
  if (!activeReminder.pinned) hideTimer = setTimeout(() => dismiss(), appearance.durationMs + appearance.fadeMs * 2 + 4000);
  log('reminder', { source, manual, animation: animation.file, hasSender: Boolean(sanitizeSender(sender)) });
}

function safeDetectorEvent(event) {
  const allowed = ['type', 'source', 'code', 'processCount', 'windowCount', 'trayCount', 'trayVisible', 'shellHook', 'winEventHook', 'unreadHook', 'uiaAvailable', 'storageWatchCount', 'storagePathCount', 'storageFileCount', 'storageActivePathCount', 'storagePolling', 'storageEventChangeCount', 'storageMetadataChangeCount', 'storageForegroundSuppressedCount', 'storageCoalescedCount', 'storageEmitCount', 'storageErrorCount', 'storagePending', 'incomingOnly', 'msaaAvailable', 'sessionCount', 'sessionRowMatched', 'sessionUnreadBadgeCount', 'sessionBadgeMax', 'sessionIncomingCount', 'sessionNewRowIncoming', 'unconfirmedActivityCount', 'alertActivity', 'flashActivity', 'storageActivity', 'trayActivity', 'nameActivity', 'flashIncomingCount', 'dedupedIncomingCount', 'count', 'signal', 'pid', 'hwnd'];
  return Object.fromEntries(allowed.filter((key) => typeof event[key] === 'string' || typeof event[key] === 'number' || typeof event[key] === 'boolean').map((key) => [key, event[key]]));
}

function updateDetector(event) {
  if (!event || typeof event !== 'object') return;
  const safe = safeDetectorEvent(event);
  if (event.type === 'message') {
    if (!isIncomingEvent(event)) { log('unconfirmed-signal-ignored', { source: typeof event.source === 'string' ? event.source : 'unknown' }); return; }
    log('detected', safe);
    remind({ source: event.source, sender: sanitizeSender(event.sender) });
    return;
  }
  if (event.type === 'ready' || event.type === 'status') {
    if (event.type === 'ready') restartCount = 0;
    detectorStatus = { ...(detectorStatus || {}), ...safe };
    const processCount = Number(detectorStatus.processCount);
    if (followWechat && Number.isFinite(processCount) && processCount === 0) {
      log('wechat-exited');
      app.quit();
      return;
    }
    sourceStatus = Number.isFinite(processCount) && processCount === 0
      ? '等待微信启动…'
      : '已连接 · 仅监听收件通知 / 未读增长';
    startupError = '';
    buildMenu();
    if (event.type === 'ready' && followWechat && !demo) remind({ manual: true, source: 'wechat-connected' });
  } else if (event.type === 'error') {
    startupError = String(event.code || 'DETECTOR_ERROR');
    sourceStatus = '微信检测异常 · 点击查看检测状态';
    buildMenu();
  }
  log('detector', safe);
}

function startDetector() {
  if (quitting || detector) return;
  sourceStatus = '正在启动微信检测…';
  buildMenu();
  const command = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(command, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(ROOT, 'detector', 'watch-wechat.ps1'),
    '-ParentProcessId', String(process.pid),
    ...(config.storageHints === false ? ['-DisableStorageHints'] : [])
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  detector = child;
  detectorLines = readline.createInterface({ input: child.stdout });
  detectorLines.on('line', (line) => {
    try { updateDetector(JSON.parse(line.replace(/^\uFEFF/, ''))); } catch { log('detector-unexpected-output'); }
  });
  child.stderr.on('data', () => {
    // PowerShell errors can include local text; record a code instead.
    startupError = 'POWERSHELL_STDERR（请运行诊断脚本）';
    sourceStatus = '微信检测异常 · 点击查看检测状态';
    buildMenu();
    log('detector-stderr');
  });
  child.on('error', (error) => {
    startupError = error.code || 'SPAWN_FAILED';
    sourceStatus = '无法启动微信检测';
    buildMenu();
    log('detector-spawn-error', { code: error.code });
  });
  child.on('close', (code) => {
    if (detector !== child) return;
    detectorLines?.close();
    detectorLines = null;
    detector = null;
    if (quitting) return;
    sourceStatus = '检测器已断开，正在重连…';
    buildMenu();
    log('detector-exit', { code });
    restartCount += 1;
    restartTimer = setTimeout(startDetector, Math.min(30000, 2000 * restartCount));
  });
}

function restartDetector() {
  clearTimeout(restartTimer);
  detectorLines?.close();
  detectorLines = null;
  if (detector) {
    const old = detector;
    detector = null;
    old.kill();
  }
  startDetector();
}

function trayIcon() {
  // An original small fish glyph, unrelated to the copied animation files.
  const size = 32;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const body = ((x - 14) ** 2 / 125 + (y - 17) ** 2 / 90) < 1;
      const tail = x >= 22 && x <= 30 && Math.abs(y - 17) <= (x - 21) * 0.7;
      const eye = (x - 9) ** 2 + (y - 14) ** 2 <= 3;
      if (body || tail) {
        const p = (y * size + x) * 4;
        // nativeImage bitmap is BGRA on Windows.
        rgba[p] = eye ? 255 : 144;
        rgba[p + 1] = eye ? 255 : 174;
        rgba[p + 2] = eye ? 255 : 32;
        rgba[p + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(rgba, { width: size, height: size });
}

function createPet() {
  pet = new BrowserWindow({
    width: 360, height: 297, show: false, frame: false, transparent: true,
    backgroundColor: '#00000000', hasShadow: false, resizable: false,
    skipTaskbar: true, alwaysOnTop: true, focusable: false, opacity: 0,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false
    }
  });
  pet.setAlwaysOnTop(true, 'pop-up-menu');
  pet.setIgnoreMouseEvents(true, { forward: true });
  pet.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  pet.webContents.on('will-navigate', (event) => event.preventDefault());
  pet.webContents.on('render-process-gone', (_event, details) => {
    rendererReady = false;
    log('renderer-gone', { reason: details.reason });
    pet.hide(); pet.setOpacity(0);
    if (!quitting) pet.reload();
  });
  pet.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.on('reminder:ready', (event) => {
  if (event.sender !== pet?.webContents) return;
  rendererReady = true;
  if (pendingReminder) { const next = pendingReminder; pendingReminder = null; remind(next); }
  else if (smoke) runSmokeNext();
  else if (demo) remind({ manual: true });
});
ipcMain.on('reminder:interactive', (event, interactive) => {
  if (event.sender === pet?.webContents && typeof interactive === 'boolean') {
    pet.setIgnoreMouseEvents(dragStart ? false : !interactive, { forward: true });
  }
});
ipcMain.on('reminder:dismiss', (event) => { if (event.sender === pet?.webContents) dismiss(); });
ipcMain.on('reminder:settings', (event) => { if (event.sender === pet?.webContents) openSettings(); });
ipcMain.on('reminder:resize', (event, data) => {
  if (event.sender !== pet?.webContents || !['width', 'bubbleWidth', 'fontSize'].includes(data?.field) || !Number.isFinite(data?.delta)) return;
  updateAppearance({ [data.field]: appearance[data.field] + Math.max(-40, Math.min(40, data.delta)) });
});
ipcMain.on('reminder:drag', (event, action) => {
  if (event.sender !== pet?.webContents) return;
  log('drag', { action });
  if (action === 'start') {
    clearInterval(dragTimer);
    const pointer = screen.getCursorScreenPoint();
    const bounds = pet.getBounds();
    dragStart = { x: pointer.x, y: pointer.y, bounds };
    pet.setIgnoreMouseEvents(false);
    interactionUntil = Date.now() + appearance.durationMs + 60000;
    clearTimeout(hideTimer);
    dragTimer = setInterval(() => {
      if (!dragStart || !pet || pet.isDestroyed()) return;
      const cursor = screen.getCursorScreenPoint();
      const display = screen.getDisplayNearestPoint(cursor);
      const next = clampBounds({ ...dragStart.bounds, x: dragStart.bounds.x + cursor.x - dragStart.x, y: dragStart.bounds.y + cursor.y - dragStart.y }, display.workArea);
      pet.setBounds(next);
    }, 16);
  } else if (action === 'end' && dragStart) {
    clearInterval(dragTimer); dragStart = null;
    interactionUntil = Date.now() + appearance.durationMs;
    const bounds = pet.getBounds(); appearance.position = { x: bounds.x, y: bounds.y };
    saveAppearance();
    if (!editing) hideTimer = setTimeout(() => dismiss(), appearance.durationMs);
  }
});
ipcMain.handle('settings:get', (event) => {
  if (event.sender !== settingsWindow?.webContents) return null;
  return { settings: appearance, animations: manifest.animations.map(({ file, label, category }) => ({ file, label, category })) };
});
ipcMain.handle('settings:update', (event, patch) => {
  if (event.sender !== settingsWindow?.webContents) return null;
  return updateAppearance(patch);
});
ipcMain.handle('settings:reset', (event) => {
  if (event.sender !== settingsWindow?.webContents) return null;
  appearance = normalizeAppearance({}, config); positionPet(); saveAppearance(); return appearance;
});
ipcMain.on('settings:preview', (event, file) => {
  if (event.sender !== settingsWindow?.webContents) return;
  // Preview transiently so fade-out remains visible even while the editor is open.
  editing = false;
  remind({ manual: true, animationFile: typeof file === 'string' ? file : undefined });
  editing = true;
});
ipcMain.on('reminder:finished', (event, id) => {
  if (event.sender === pet?.webContents && id === currentId && !dragStart && !editing && Date.now() >= interactionUntil) dismiss();
});
ipcMain.on('reminder:media-status', (event, data) => {
  if (event.sender !== pet?.webContents || data?.id !== currentId || !activeReminder || fadingOut) return;
  const ok = data.status === 'playing';
  fadeTo(1);
  log('media', { ok, animation: data?.animation, code: data?.code });
  const nextMediaError = ok ? '' : `MEDIA_${Number(data?.code) || 0}`;
  if (mediaError !== nextMediaError) { mediaError = nextMediaError; buildMenu(); }
  if (!activeReminder.pinned && !dragStart) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => dismiss(), appearance.durationMs + appearance.fadeMs);
  }
  if (smoke) {
    smokeResults.push({ ok, file: activeReminder.animation.file, animation: data.animation, width: data.width, height: data.height });
    if (!ok) smokeFailed = true;
    clearTimeout(smokeNextTimer);
    smokeNextTimer = setTimeout(runSmokeNext, 180);
  }
});
function removeInstanceFile() {
  const instancePath = path.join(app.getPath('userData'), 'instance.json');
  try {
    const instance = JSON.parse(fs.readFileSync(instancePath, 'utf8'));
    if (instance.pid === process.pid && instance.root === ROOT) fs.unlinkSync(instancePath);
  } catch { /* stale state is rejected by the companion's PID and creation-time checks */ }
}
function runSmokeNext() {
  const index = smokeResults.length;
  if (index >= manifest.animations.length) {
    const report = { ok: !smokeFailed && new Set(smokeResults.map((item) => item.file)).size === manifest.animations.length, results: smokeResults };
    fs.writeFileSync(path.join(app.getPath('userData'), 'smoke-test.json'), JSON.stringify(report, null, 2));
    removeInstanceFile();
    app.exit(report.ok ? 0 : 1);
    return;
  }
  remind({ manual: true, source: 'smoke-test', animationFile: manifest.animations[index].file });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, args) => {
    if (args.includes('--follow-wechat')) { followWechat = true; return; }
    if (args.includes('--demo')) remind({ manual: true });
    else showStatus();
  });
  app.whenReady().then(() => {
    if (process.platform !== 'win32') {
      dialog.showErrorBox('仅支持 Windows', '这个版本使用 Windows 的微信提醒信号。');
      app.quit();
      return;
    }
    app.setAppUserModelId('local.weixin.fish.reminder');
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    logFile = path.join(app.getPath('userData'), 'reminder.log');
    appearancePath = path.join(app.getPath('userData'), 'appearance.json');
    try { appearance = normalizeAppearance(JSON.parse(fs.readFileSync(appearancePath, 'utf8')), config); }
    catch { appearance = normalizeAppearance({}, config); }
    try {
      if (fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.previous');
    } catch { /* first launch */ }
    const instancePath = path.join(app.getPath('userData'), 'instance.json');
    fs.writeFileSync(instancePath, JSON.stringify({
      pid: process.pid, root: ROOT, executable: process.execPath,
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      followWechat
    }));
    log('start', { version: app.getVersion(), electron: process.versions.electron, pid: process.pid, followWechat });
    const missing = manifest.animations.filter((item) => !fs.existsSync(path.join(ROOT, 'assets', item.file)));
    if (missing.length) {
      dialog.showErrorBox('缺少动画素材', '请保留 assets 文件夹与本程序放在一起。');
      app.quit();
      return;
    }
    createPet();
    tray = new Tray(trayIcon());
    tray.on('double-click', () => remind({ manual: true }));
    buildMenu();
    screen.on('display-metrics-changed', positionPet);
    if (!smoke) startDetector();
    if (cli.includes('--integration-test')) quitTimer = setTimeout(() => app.quit(), 12000);
    if (smoke) {
      // Decoder readiness advances each clip; no fixed 2-second sleep per animation.
      quitTimer = setTimeout(() => {
        fs.writeFileSync(path.join(app.getPath('userData'), 'smoke-test.json'), JSON.stringify({ ok: false, timeout: true, results: smokeResults }, null, 2));
        removeInstanceFile();
        app.exit(1);
      }, 180000);
    }
  }).catch((error) => {
    dialog.showErrorBox('启动失败', error.message);
    app.exit(1);
  });
  app.on('window-all-closed', () => { /* tray owns lifetime */ });
  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(restartTimer);
    clearTimeout(hideTimer);
    clearInterval(quitTimer);
    clearInterval(fadeTimer); clearInterval(dragTimer); clearTimeout(smokeNextTimer); clearTimeout(saveTimer);
    if (appearancePath) { try { fs.writeFileSync(appearancePath, JSON.stringify(appearance, null, 2)); } catch { } }
    detectorLines?.close();
    detector?.kill();
    tray?.destroy();
    removeInstanceFile();
    log('stop', { pid: process.pid });
  });
}
