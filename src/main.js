'use strict';

const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, screen, shell, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { pathToFileURL } = require('node:url');
const { ReminderState } = require('./reminder-state');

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
    { label: '测试一下（随机动作）', click: () => remind({ manual: true }) },
    { label: '暂停提醒', type: 'checkbox', checked: state.paused, click: (item) => {
      state.paused = item.checked;
      if (state.paused) dismiss();
      buildMenu();
    } },
    { label: '隐藏这次提醒', click: dismiss },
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
    '检测器组合未读数字、Windows 提醒、文件写入变化和可见托盘闪烁。',
    '文件写入只读变化通知，不读正文；历史同步等操作也可能触发「可能有新消息」。',
    '请让别人发一条消息验证。若启用闪烁补充，请把微信图标从 ^ 拖到任务栏。',
    '图标藏起来、屏幕锁定或已有未读消息持续闪烁时，无法逐条区分新消息。',
    '连续的闪烁会合并；这里的触发次数不等于消息条数。',
    `日志：${logFile || '不可用'}`
  ];
  if (startupError) detail.push('', `最近错误：${startupError}`);
  if (mediaError) detail.push('', `动画错误：${mediaError}。请保留 assets 动画文件，并使用支持透明 WebM 的 Electron。`);
  dialog.showMessageBox({ type: startupError || mediaError ? 'warning' : 'info', title: '微信检测状态', message: '大肥鱼提醒', detail: detail.join('\n') });
}

function positionPet() {
  if (!pet || pet.isDestroyed()) return;
  const display = config.display === 'cursor'
    ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  const width = Math.min(Number(config.width) || 360, area.width);
  const height = Math.min(Math.round(width * 9 / 16) + 94, area.height);
  const margin = Math.max(0, Number(config.margin) || 18);
  pet.setBounds({
    x: Math.max(area.x, area.x + area.width - width - margin),
    y: Math.max(area.y, area.y + area.height - height - margin),
    width, height
  });
}

function dismiss() {
  clearTimeout(hideTimer);
  pendingReminder = null;
  if (pet && !pet.isDestroyed()) {
    pet.hide();
    pet.webContents.send('reminder:stop');
  }
}

function remind({ manual = false, source = 'manual', accepted = false } = {}) {
  if (!manual && state.paused) return;
  if (!accepted && !state.accept(Date.now(), manual)) return;
  if (!rendererReady) { pendingReminder = { manual, source, accepted: true }; return; }
  if (!pet || pet.isDestroyed()) return;
  const animation = state.pick(manifest.animations);
  const id = ++currentId;
  clearTimeout(hideTimer);
  positionPet();
  pet.showInactive();
  pet.moveTop();
  pet.webContents.send('reminder:play', {
    id,
    animation: animation.label,
    src: pathToFileURL(path.join(ROOT, 'assets', animation.file)).href,
    text: source === 'wechat-connected' ? '已随微信启动 · 大肥鱼提醒已连接'
      : manual ? '测试提醒 · 大肥鱼来啦'
        : source === 'message-storage-write' ? '微信可能有新消息，看看吧' : '微信有新消息，记得看一下',
    durationMs: Math.max(3000, Math.min(30000, Number(config.durationMs) || 8500))
  });
  // Main process timeout also hides a broken or unresponsive renderer.
  hideTimer = setTimeout(dismiss, Math.max(3000, Math.min(30000, Number(config.durationMs) || 8500)) + 1200);
  log('reminder', { source, manual, animation: animation.file });
}

function safeDetectorEvent(event) {
  const allowed = ['type', 'source', 'code', 'processCount', 'windowCount', 'trayCount', 'trayVisible', 'shellHook', 'winEventHook', 'unreadHook', 'uiaAvailable', 'storageWatchCount', 'storagePathCount', 'storageFileCount', 'storageActivePathCount', 'storagePolling', 'storageEventChangeCount', 'storageMetadataChangeCount', 'storageForegroundSuppressedCount', 'storageCoalescedCount', 'storageEmitCount', 'storageErrorCount', 'storagePending', 'count', 'signal', 'pid', 'hwnd'];
  return Object.fromEntries(allowed.filter((key) => typeof event[key] === 'string' || typeof event[key] === 'number' || typeof event[key] === 'boolean').map((key) => [key, event[key]]));
}

function updateDetector(event) {
  if (!event || typeof event !== 'object') return;
  const safe = safeDetectorEvent(event);
  if (event.type === 'message') {
    log('detected', safe);
    remind({ source: event.source || event.signal || 'windows' });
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
      : Number(detectorStatus.storagePathCount) > 0 && detectorStatus.storagePolling === true
        ? '已连接 · 监听微信消息文件变化（轮询+通知）'
        : detectorStatus.trayVisible === true
          ? '已连接 · 正在观察微信托盘闪烁'
          : '监听未读/系统信号 · 托盘图标不可见';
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
    skipTaskbar: true, alwaysOnTop: true, focusable: false,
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
    pet.hide();
    if (!quitting) pet.reload();
  });
  pet.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.on('reminder:ready', (event) => {
  if (event.sender !== pet?.webContents) return;
  rendererReady = true;
  if (pendingReminder) { const next = pendingReminder; pendingReminder = null; remind(next); }
  else if (demo) remind({ manual: true });
});
ipcMain.on('reminder:interactive', (event, interactive) => {
  if (event.sender === pet?.webContents && typeof interactive === 'boolean') {
    pet.setIgnoreMouseEvents(!interactive, { forward: true });
  }
});
ipcMain.on('reminder:dismiss', (event) => { if (event.sender === pet?.webContents) dismiss(); });
ipcMain.on('reminder:finished', (event, id) => {
  if (event.sender === pet?.webContents && id === currentId) dismiss();
});
ipcMain.on('reminder:media-status', (event, data) => {
  if (event.sender !== pet?.webContents) return;
  const ok = data && data.status === 'playing';
  log('media', { ok, animation: data?.animation, code: data?.code });
  const nextMediaError = ok ? '' : `MEDIA_${Number(data?.code) || 0}`;
  if (mediaError !== nextMediaError) { mediaError = nextMediaError; buildMenu(); }
  if (smoke) {
    smokeResults.push({ ok, animation: data?.animation, width: data?.width, height: data?.height });
    if (!ok) smokeFailed = true;
  }
});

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
      // Verify each shipped video using the actual Electron decoder, then exit.
      let index = 0;
      const timer = setInterval(() => {
        index += 1;
        if (index < manifest.animations.length) {
          state.lastIndex = index - 1;
          state.random = () => index / manifest.animations.length;
          remind({ manual: true, source: 'smoke-test' });
        } else {
          clearInterval(timer);
          const report = { ok: !smokeFailed && smokeResults.length >= manifest.animations.length, results: smokeResults };
          fs.writeFileSync(path.join(app.getPath('userData'), 'smoke-test.json'), JSON.stringify(report, null, 2));
          app.exit(report.ok ? 0 : 1);
        }
      }, 2200);
      state.lastIndex = -1;
      state.random = () => 0;
      quitTimer = timer;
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
    detectorLines?.close();
    detector?.kill();
    tray?.destroy();
    const instancePath = path.join(app.getPath('userData'), 'instance.json');
    try {
      const instance = JSON.parse(fs.readFileSync(instancePath, 'utf8'));
      if (instance.pid === process.pid && instance.root === ROOT) fs.unlinkSync(instancePath);
    } catch { /* stale state is rejected by the companion's PID and creation-time checks */ }
    log('stop', { pid: process.pid });
  });
}
