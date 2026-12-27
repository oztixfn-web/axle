const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const si = require('systeminformation');
const E = require('./engine/engine');

const h = (c, f) => ipcMain.handle(c, (_e, a) => f(a));
const fnPath = () => process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'FortniteGame', 'Saved', 'Config', 'WindowsClient', 'GameUserSettings.ini') : '';
const fnDir = () => path.join(app.getPath('userData'), 'fortnite-backups');
const FN_KEYS = ['ResolutionSizeX', 'ResolutionSizeY', 'FullscreenMode', 'FrameRateLimit', 'sg.ResolutionQuality', 'sg.ViewDistanceQuality', 'sg.ShadowQuality', 'sg.TextureQuality', 'sg.EffectsQuality'];

async function scan(d, cutoff = Infinity) {
  let size = 0, count = 0, ents = [];
  try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return { size, count }; }
  for (const e of ents) {
    const p = path.join(d, e.name);
    try {
      if (e.isDirectory()) { const r = await scan(p, cutoff); size += r.size; count += r.count; }
      else { const s = await fs.promises.lstat(p); if (s.mtimeMs < cutoff) { size += s.size; count++; } }
    } catch {}
  }
  return { size, count };
}

function register() {
  E.init(app.getPath('userData'));
  h('os', () => E.OS);
  h('app:version', () => app.getVersion());
  h('tweaks:list', () => E.list());
  h('tweak:apply', id => E.apply(id));
  h('tweak:revert', id => E.revert(id));
  h('revert:all', () => E.revertAll());
  h('presets:list', () => E.presets());
  h('log', () => E.getLog());
  h('app:openData', () => shell.openPath(app.getPath('userData')));
  h('sys:info', async () => {
    const [system, cpu, gfx, osi, mem, fsz] = await Promise.all([si.system(), si.cpu(), si.graphics(), si.osInfo(), si.mem(), si.fsSize()]);
    return { system, cpu, gpus: gfx.controllers, os: osi, mem, disks: fsz };
  });
  h('sys:live', async () => {
    const [l, m, n, t, b, p] = await Promise.all([si.currentLoad(), si.mem(), si.networkStats(), si.cpuTemperature(), si.battery(), si.processes()]);
    return {
      cpu: l.currentLoad, mem: { used: m.active, total: m.total }, net: { rx: (n[0] || {}).rx_sec || 0, tx: (n[0] || {}).tx_sec || 0 }, temp: t.main,
      battery: b.hasBattery ? { pct: b.percent, charging: b.isCharging, cycles: b.cycleCount, health: b.maxCapacity && b.designedCapacity ? Math.round(b.maxCapacity / b.designedCapacity * 100) : null } : null,
      procs: p.list.sort((a, c) => c.cpu - a.cpu).slice(0, 8).map(x => ({ name: x.name, cpu: x.cpu, mem: x.memRss * 1024 }))
    };
  });
  h('fn:info', () => {
    const f = fnPath();
    if (E.OS !== 'win' || !f) return { supported: false };
    if (!fs.existsSync(f)) return { supported: true, found: false, path: f };
    const values = [];
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const [k, ...v] = line.split('='); if (FN_KEYS.includes(k)) values.push([k, v.join('=')]); }
    const backups = fs.existsSync(fnDir()) ? fs.readdirSync(fnDir()).sort() : [];
    return { supported: true, found: true, path: f, values, backups: backups.length, latest: backups[backups.length - 1] || '' };
  });
  h('fn:backup', () => {
    const f = fnPath(); if (!fs.existsSync(f)) return { ok: false, error: 'Settings file not found.' };
    fs.mkdirSync(fnDir(), { recursive: true });
    fs.copyFileSync(f, path.join(fnDir(), `GameUserSettings-${Date.now()}.ini`)); return { ok: true };
  });
  h('fn:restore', () => {
    const b = fs.existsSync(fnDir()) ? fs.readdirSync(fnDir()).sort() : [];
    if (!b.length) return { ok: false, error: 'No backup yet.' };
    fs.copyFileSync(path.join(fnDir(), b[b.length - 1]), fnPath()); return { ok: true };
  });
  h('clean:scan', async () => ({ path: os.tmpdir(), ...(await scan(os.tmpdir(), Date.now() - 864e5)) }));
  h('clean:run', async () => {
    const d = os.tmpdir(), cutoff = Date.now() - 864e5, before = await scan(d, cutoff);
    for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, e.name);
      try { const s = await fs.promises.lstat(p); if (s.mtimeMs < cutoff) await fs.promises.rm(p, { recursive: true, force: true }); } catch {}
    }
    const after = await scan(d, cutoff); return { freed: Math.max(0, before.size - after.size) };
  });
  h('net:ping', async () => {
    const out = [];
    for (const host of ['1.1.1.1', '8.8.8.8']) {
      const r = await E.run('ping', E.OS === 'win' ? ['-n', '4', host] : ['-c', '4', host]);
      const m = E.OS === 'win' ? r.out.match(/Average = (\d+)ms/) : r.out.match(/= [\d.]+\/([\d.]+)\//);
      out.push({ host, ms: m ? Number(m[1]) : null });
    }
    return out;
  });
  h('net:flush', async () => E.OS === 'win' ? E.run('ipconfig', ['/flushdns']) : { ok: false, err: 'Not needed on macOS from user space.' });
  h('app:update', async () => {
    if (!app.isPackaged) return 'Update checks only run in the installed app.';
    try {
      const { autoUpdater } = require('electron-updater');
      const r = await autoUpdater.checkForUpdates();
      return r && r.updateInfo && r.updateInfo.version !== app.getVersion() ? `Version ${r.updateInfo.version} is downloading and installs when you quit.` : 'You have the latest version.';
    } catch (e) { return 'Could not check for updates: ' + e.message; }
  });
}

function createWindow() {
  const w = new BrowserWindow({ width: 1180, height: 780, minWidth: 980, minHeight: 640, backgroundColor: '#13161b', title: 'Axle',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
   w.loadFile(path.join(__dirname, 'engine', 'renderer', 'index.html'));
}
app.whenReady().then(() => {
  register(); createWindow();
  if (app.isPackaged) { try { require('electron-updater').autoUpdater.checkForUpdatesAndNotify().catch(() => {}); } catch {} }
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
