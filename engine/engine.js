'use strict';
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const OS = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'other';
const run = (c, a) => new Promise(r => execFile(c, a, { windowsHide: true, timeout: 30000 }, (e, o, s) => r({ ok: !e, out: String(o || '').trim(), err: String(s || (e && e.message) || '').trim() })));

// ---- Backup store: original values are saved before any change ----
let file, store = { backups: {}, log: [] };
const pending = {}, errs = {};
function init(dir) {
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, 'backups.json');
  try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  store.backups = store.backups || {}; store.log = store.log || [];
}
const save = () => fs.writeFileSync(file, JSON.stringify(store, null, 2));
const log = m => { store.log.unshift({ t: Date.now(), m }); store.log = store.log.slice(0, 30); save(); };

// ---- Drivers: each knows how to read, write and delete one kind of setting ----
const eq = (a, b) => a === b || (a !== '' && b !== '' && !isNaN(a) && !isNaN(b) && Number(a) === Number(b));
const bool = v => (v === true || v === '1' || v === 'true') ? 'true' : 'false';
const drivers = {
  reg: {
    async read(i) {
      const r = await run('reg', ['query', i.path, '/v', i.name]);
      if (!r.ok) return { exists: false };
      const m = r.out.match(/REG_\w+\s+(.*)$/m); let v = m ? m[1].trim() : '';
      if (/REG_DWORD/.test(r.out)) v = String(parseInt(v, 16));
      return { exists: true, value: v };
    },
    want: i => String(i.value),
    set: (i, v) => run('reg', ['add', i.path, '/v', i.name, '/t', i.type, '/d', String(v), '/f']),
    del: i => run('reg', ['delete', i.path, '/v', i.name, '/f']),
    text: i => `${i.path}\\${i.name} = ${i.value}`
  },
  defaults: {
    async read(i) { const r = await run('defaults', ['read', i.dom, i.key]); return r.ok ? { exists: true, value: r.out } : { exists: false }; },
    want: i => i.type === '-bool' ? (i.value ? '1' : '0') : String(i.value),
    set: (i, v) => run('defaults', ['write', i.dom, i.key, i.type, i.type === '-bool' ? bool(v) : String(v)]),
    del: i => run('defaults', ['delete', i.dom, i.key]),
    text: i => `defaults write ${i.dom} ${i.key} ${i.type} ${i.value}`
  },
  power: {
    async read() {
      const r = await run('powercfg', ['/getactivescheme']);
      const m = r.out.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i);
      return m ? { exists: true, value: m[0].toLowerCase() } : { exists: false };
    },
    want: i => i.guid,
    set: (i, v) => run('powercfg', ['/setactive', v]),
    del: async () => ({ ok: true }),
    text: i => `Active power plan becomes "${i.label}"`
  }
};
const R = (p, n, t, v) => ({ d: 'reg', path: p, name: n, type: t, value: v });
const D = (dom, k, t, v) => ({ d: 'defaults', dom, key: k, type: t, value: v });
const WIN = 'Windows 10 and 11 (current user, no administrator rights needed)';
const MAC = 'macOS 12 or later, Apple Silicon and Intel';
const GC = 'HKCU\\System\\GameConfigStore';
const CV = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion';

// ---- Tweak database: add new tweaks here, no UI changes needed ----
const T = (o) => Object.assign({ tags: [], compat: o.os === 'win' ? WIN : MAC }, o);
const TWEAKS = [
  T({ id: 'win-game-mode', os: 'win', cat: 'Gaming', tags: ['gaming', 'fortnite'], rec: true, name: 'Turn on Game Mode',
    desc: 'Tells Windows to favor the game in front and hold back some background work.',
    benefit: 'May reduce stutter caused by background activity. Results vary by system.', drawback: 'Often no visible change on fast systems.',
    items: [R('HKCU\\Software\\Microsoft\\GameBar', 'AutoGameModeEnabled', 'REG_DWORD', 1)] }),
  T({ id: 'win-gamedvr', os: 'win', cat: 'Gaming', tags: ['gaming', 'fortnite'], rec: true, name: 'Turn off background game recording',
    desc: 'Stops Xbox Game Bar from recording gameplay clips in the background.',
    benefit: 'Frees a little GPU, CPU and disk activity while gaming.', drawback: 'Game Bar clip capture stops working until you undo this.',
    items: [R(GC, 'GameDVR_Enabled', 'REG_DWORD', 0), R(CV + '\\GameDVR', 'AppCaptureEnabled', 'REG_DWORD', 0)] }),
  T({ id: 'win-fso', os: 'win', cat: 'Gaming', tags: ['gaming', 'fortnite'], name: 'Disable fullscreen optimizations by default',
    desc: 'Asks Windows to give games classic exclusive fullscreen behavior instead of its fullscreen optimization layer.',
    benefit: 'Some games see lower input delay or steadier frame times. Others see no change.', drawback: 'Alt-tabbing can be slower and some overlays may misbehave.',
    items: [R(GC, 'GameDVR_FSEBehaviorMode', 'REG_DWORD', 2), R(GC, 'GameDVR_HonorUserFSEBehaviorMode', 'REG_DWORD', 1), R(GC, 'GameDVR_DXGIHonorFSEWindowsCompatible', 'REG_DWORD', 1)] }),
  T({ id: 'win-power-high', os: 'win', cat: 'Power', tags: ['gaming', 'cpu', 'fortnite'], rec: true, name: 'Use the High performance power plan',
    desc: 'Switches the active Windows power plan so the CPU stays at higher clock speeds.',
    benefit: 'Reduces frame-time dips caused by the CPU slowing down between loads.', drawback: 'Uses more power and runs warmer. On some laptops the plan is missing, and the tweak will report an error.',
    items: [{ d: 'power', guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', label: 'High performance' }] }),
  T({ id: 'win-bgapps', os: 'win', cat: 'Background apps', tags: ['gaming', 'cpu'], rec: true, name: 'Stop apps from running in the background',
    desc: 'Prevents Microsoft Store apps from running when you are not using them.',
    benefit: 'Less background CPU, memory and network use.', drawback: 'Store apps stop updating live tiles and notifications until opened.',
    items: [R(CV + '\\BackgroundAccessApplications', 'GlobalUserDisabled', 'REG_DWORD', 1)] }),
  T({ id: 'win-transparency', os: 'win', cat: 'Visual effects', name: 'Turn off transparency effects',
    desc: 'Makes the taskbar, Start menu and windows opaque.',
    benefit: 'Slightly less GPU work for the desktop. Most noticeable on older integrated graphics.', drawback: 'Windows look flatter.',
    items: [R(CV + '\\Themes\\Personalize', 'EnableTransparency', 'REG_DWORD', 0)] }),
  T({ id: 'win-minanimate', os: 'win', cat: 'Visual effects', restart: true, name: 'Turn off minimize and maximize animations',
    desc: 'Windows snap open and closed without animating.', benefit: 'The desktop feels quicker.', drawback: 'Takes effect after you sign out and back in.',
    items: [R('HKCU\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', 'REG_SZ', '0')] }),
  T({ id: 'win-menudelay', os: 'win', cat: 'Responsiveness', restart: true, name: 'Open menus faster',
    desc: 'Lowers the delay before submenus open from 400 ms to 100 ms.', benefit: 'Menus respond sooner.', drawback: 'Submenus can open when you only meant to pass over them. Takes effect after sign out.',
    items: [R('HKCU\\Control Panel\\Desktop', 'MenuShowDelay', 'REG_SZ', '100')] }),
  T({ id: 'win-adid', os: 'win', cat: 'Privacy', name: 'Turn off the advertising ID',
    desc: 'Stops apps from using a per-user ID to personalize ads.', benefit: 'Less tracking across apps.', drawback: 'Ads in apps become less relevant.',
    items: [R(CV + '\\AdvertisingInfo', 'Enabled', 'REG_DWORD', 0)] }),
  T({ id: 'win-suggestions', os: 'win', cat: 'Privacy', name: 'Turn off Start menu suggestions',
    desc: 'Hides promoted apps and suggestions in Start and Settings.', benefit: 'A cleaner Start menu.', drawback: 'None known.',
    items: [R(CV + '\\ContentDeliveryManager', 'SystemPaneSuggestionsEnabled', 'REG_DWORD', 0), R(CV + '\\ContentDeliveryManager', 'SubscribedContent-338388Enabled', 'REG_DWORD', 0)] }),
  T({ id: 'mac-winanim', os: 'mac', cat: 'Visual effects', restart: true, name: 'Turn off window opening animations',
    desc: 'Windows appear instantly instead of zooming in.', benefit: 'Apps feel snappier.', drawback: 'Relaunch apps to see the change.',
    items: [D('NSGlobalDomain', 'NSAutomaticWindowAnimationsEnabled', '-bool', false)] }),
  T({ id: 'mac-dock-delay', os: 'mac', cat: 'Visual effects', name: 'Remove the Dock auto-hide delay', after: ['killall', 'Dock'],
    desc: 'The Dock appears right away when auto-hide is on.', benefit: 'Faster access to the Dock.', drawback: 'Only matters if Dock auto-hide is on. The Dock may pop up by accident.',
    items: [D('com.apple.dock', 'autohide-delay', '-float', 0)] }),
  T({ id: 'mac-dock-speed', os: 'mac', cat: 'Visual effects', name: 'Speed up the Dock hide animation', after: ['killall', 'Dock'],
    desc: 'Shortens the slide animation of the Dock.', benefit: 'The Dock feels quicker.', drawback: 'The animation is less smooth.',
