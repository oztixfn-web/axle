'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const call = (c, a) => window.api.call(c, a);
const GB = b => (b / 1073741824).toFixed(1) + ' GB';
const MB = b => b > 1073741824 ? GB(b) : (b / 1048576).toFixed(1) + ' MB';
const LBL = { applied: 'Applied', 'not-applied': 'Not applied', restart: 'Requires restart', error: 'Error', unsupported: 'Unsupported' };
const NAV = [['dashboard', 'Dashboard'], ['all', 'All tweaks'], ['fortnite', 'Fortnite'], ['windows', 'Windows', 'win'], ['macos', 'macOS', 'mac'], ['gaming', 'Gaming'], ['gpu', 'GPU'], ['cpuram', 'CPU and RAM'], ['network', 'Network'], ['cleaner', 'System cleaner'], ['monitor', 'Performance monitor'], ['profiles', 'Optimization profiles'], ['settings', 'Settings']];
const S = { os: 'other', tweaks: [], presets: [], page: 'dashboard', q: '', cat: 'all', open: new Set(), filter: () => true, timer: null, pid: null };

function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3400); }
const reload = async () => { S.tweaks = await call('tweaks:list'); };
const head = (t, s) => `<header class="ph"><h1>${esc(t)}</h1><p class="mute">${esc(s || '')}</p></header>`;
const card = (h, b) => `<section class="card"><h3>${esc(h)}</h3>${b}</section>`;
const kv = r => `<dl class="kv">${r.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
const stat = (l, v, p) => `<section class="card"><h3>${esc(l)}</h3><div class="big">${esc(v)}</div>${p != null ? `<progress value="${Math.round(p)}" max="100"></progress>` : ''}</section>`;

// ---- Tweak list ----
function row(t) {
  const on = t.status === 'applied' || t.status === 'restart', open = S.open.has(t.id);
  const det = open ? `<div class="det"><b>What it changes</b><ul>${t.changes.map(c => `<li>${esc(c)}</li>`).join('')}</ul><p><b>Benefit:</b> ${esc(t.benefit)}</p><p><b>Drawback:</b> ${esc(t.drawback)}</p><p><b>Compatibility:</b> ${esc(t.compat)}</p>${t.error ? `<p class="err">${esc(t.error)}</p>` : ''}</div>` : '';
  return `<article class="tw" data-id="${esc(t.id)}"><div class="tw-h"><button class="tw-t" data-act="toggle" aria-expanded="${open}">${esc(t.name)}<span class="cat">${esc(t.cat)}</span></button><span class="pill ${t.status}">${LBL[t.status]}</span><button class="btn ${on ? '' : 'pri'}" data-act="${on ? 'revert' : 'apply'}">${on ? 'Undo' : 'Apply'}</button></div><p class="desc">${esc(t.desc)}</p>${det}</article>`;
}
function listHTML() {
  const q = S.q.toLowerCase();
  const r = S.tweaks.filter(S.filter).filter(t => (S.cat === 'all' || t.cat === S.cat) && (!q || (t.name + t.desc + t.cat).toLowerCase().includes(q)));
  return r.length ? r.map(row).join('') : '<p class="empty">No tweaks match. Clear the search or choose another category.</p>';
}
function listShell(filter, top = '') {
  S.filter = filter;
  const cats = [...new Set(S.tweaks.filter(filter).map(t => t.cat))].sort();
  return `${top}<div class="bar-row"><input id="q" type="search" placeholder="Search tweaks" aria-label="Search tweaks"><select id="cat" aria-label="Category"><option value="all">All categories</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></div><div id="list">${listHTML()}</div>`;
}
const refreshList = () => { const l = $('#list'); if (l) l.innerHTML = listHTML(); };

// ---- Pages ----
const PAGES = {
  async dashboard() {
    const i = await call('sys:info'), v = await call('app:version'), log = await call('log');
    const applied = S.tweaks.filter(t => t.status === 'applied' || t.status === 'restart').length;
    const rec = S.tweaks.filter(t => t.rec && t.status === 'not-applied').slice(0, 4);
    const disk = i.disks.slice().sort((a, b) => b.size - a.size)[0];
    const gpu = i.gpus.map(g => g.model).filter(Boolean).join(', ') || 'Not detected';
    return head('Dashboard', `${i.os.distro} ${i.os.release}`) +
      `<div class="grid g3">${stat('Tweaks available', S.tweaks.length)}${stat('Tweaks applied', applied)}${stat('Version', v)}</div>` +
      card('Your system', kv([['Device', [i.system.manufacturer, i.system.model].filter(Boolean).join(' ') || 'Unknown'], ['Processor', `${i.cpu.manufacturer} ${i.cpu.brand}, ${i.cpu.cores} cores`], ['Graphics', gpu], ['Memory', GB(i.mem.total)], ['Storage', disk ? `${GB(disk.available)} free of ${GB(disk.size)}` : 'Unknown']])) +
      card('Recommended', rec.length ? rec.map(t => `<div class="tw-h" data-id="${esc(t.id)}"><span class="tw-t">${esc(t.name)}</span><button class="btn pri" data-act="apply">Apply</button></div>`).join('') : '<p class="mute">Nothing left to recommend. Every suggested tweak is already applied.</p>') +
      card('Recent activity', log.length ? `<table>${log.slice(0, 8).map(l => `<tr><td>${esc(l.m)}</td><td class="mute">${new Date(l.t).toLocaleString()}</td></tr>`).join('')}</table>` : '<p class="mute">No changes made yet.</p>');
  },
  async all() { return head('All tweaks', 'Every tweak shows what it changes and can be undone.') + listShell(() => true); },
  async windows() { return head('Windows optimization') + listShell(() => true); },
  async macos() { return head('macOS optimization') + listShell(() => true); },
  async gaming() { return head('Gaming optimization', 'Settings that affect game performance and input.') + listShell(t => t.tags.includes('gaming')); },
  async fortnite() {
    const f = await call('fn:info'); let top;
    if (!f.supported) top = card('Fortnite', '<p>Fortnite tools are available on Windows only. Epic does not publish Fortnite for macOS.</p>');
    else if (!f.found) top = card('Fortnite', `<p>No settings file found. Start Fortnite once so it creates one, then reopen this page.</p><p class="mute">Looked in ${esc(f.path)}</p>`);
    else top = card('Fortnite settings', kv(f.values.length ? f.values : [['Settings', 'No known keys found']]) + `<p class="mute">Axle reads and backs up this file. It never edits game files. ${f.backups} backup${f.backups === 1 ? '' : 's'} saved.</p><div class="row"><button class="btn pri" data-act="fn-backup">Back up settings</button><button class="btn" data-act="fn-restore">Restore latest backup</button></div><p class="mute">Close Fortnite before restoring.</p>`);
    return head('Fortnite optimization', 'System settings that help Fortnite run smoothly.') + listShell(t => t.tags.includes('fortnite'), top);
  },
  async gpu() {
    const i = await call('sys:info');
    const g = i.gpus.map(x => card(x.model || 'Graphics adapter', kv([['Vendor', x.vendor || 'Unknown'], ['Memory', x.vram ? x.vram + ' MB' : 'Shared or unknown'], ['Driver', x.driverVersion || 'Not reported']]))).join('') || card('Graphics', '<p>No GPU detected.</p>');
    return head('GPU', 'Detected graphics hardware and driver version.') + g + card('Tweaks', '<p class="mute">No GPU tweaks are included yet. Axle only lists settings with a verified effect and an undo path.</p>');
  },
  async cpuram() {
    const i = await call('sys:info');
    return head('CPU and RAM') + card('Processor', kv([['Model', `${i.cpu.manufacturer} ${i.cpu.brand}`], ['Cores', `${i.cpu.physicalCores} physical, ${i.cpu.cores} threads`], ['Memory', GB(i.mem.total)]])) + '<div id="live"></div>' + listShell(t => t.tags.includes('cpu'));
  },
  async network() { return head('Network', 'Measure latency and clear the DNS cache. Results are measurements, not guarantees.') + card('Latency test', '<div class="row"><button class="btn pri" data-act="ping">Run test</button>' + (S.os === 'win' ? '<button class="btn" data-act="flush">Flush DNS cache</button>' : '') + '</div><div id="net-out" class="mute"></div>'); },
  async cleaner() { return head('System cleaner', 'Removes temporary files older than one day. Files in use are skipped.') + card('Temporary files', '<div class="row"><button class="btn" data-act="clean-scan">Scan</button><button class="btn pri" data-act="clean-run">Clean now</button></div><p id="clean-out" class="mute"></p>'); },
  async monitor() { return head('Performance monitor', 'Live readings, updated every two seconds.') + '<div id="live"></div>'; },
  async profiles() {
    return head('Optimization profiles', 'Preview every change before it is applied.') + `<div class="grid g2">${S.presets.map(p => `<section class="card" data-id="${esc(p.id)}"><h3>${esc(p.name)}</h3><p>${esc(p.desc)}</p><p class="mute">${p.ids.length} tweaks</p><button class="btn pri" data-act="preset-open">Preview</button></section>`).join('')}</div>`;
  },
  async settings() {
    const v = await call('app:version');
    return head('Settings') + card('About', kv([['Version', v], ['Platform', S.os === 'win' ? 'Windows' : 'macOS']])) +
      card('Backups and restore', '<p>Axle saves each setting\u2019s original value before changing it. Undo restores that value.</p><div class="row"><button class="btn" data-act="open-data">Open backup folder</button><button class="btn" data-act="revert-all">Restore all defaults</button></div>') +
      card('Updates', '<div class="row"><button class="btn" data-act="update">Check for updates</button></div><p id="upd" class="mute"></p>');
  }
};

// ---- Live monitor ----
const liveHTML = d => `<div class="grid g3">${stat('CPU', d.cpu.toFixed(0) + '%', d.cpu)}${stat('Memory', `${GB(d.mem.used)} of ${GB(d.mem.total)}`, d.mem.used / d.mem.total * 100)}${stat('Network', `${MB(d.net.rx)}/s down, ${MB(d.net.tx)}/s up`)}</div><div class="grid g2">${stat('Temperature', d.temp ? d.temp.toFixed(0) + ' \u00b0C' : 'Not available on this hardware')}${stat('Battery', d.battery ? `${Math.round(d.battery.pct)}%${d.battery.charging ? ', charging' : ''}${d.battery.health ? `, health ${d.battery.health}%` : ''}` : 'No battery', d.battery ? d.battery.pct : null)}</div>${card('Top processes', `<table><tr><th>Name</th><th>CPU</th><th>Memory</th></tr>${d.procs.map(p => `<tr><td>${esc(p.name)}</td><td>${p.cpu.toFixed(1)}%</td><td>${MB(p.mem)}</td></tr>`).join('')}</table>`)}`;
function startLive() {
  const tick = async () => { const el = $('#live'); if (!el) return; try { el.innerHTML = liveHTML(await call('sys:live')); } catch {} };
  tick(); S.timer = setInterval(tick, 2000);
}

// ---- Navigation ----
function renderNav() {
  $('#nav').innerHTML = '<div class="logo">Axle</div>' + NAV.filter(n => !n[2] || n[2] === S.os).map(n => `<button data-page="${n[0]}" class="${S.page === n[0] ? 'on' : ''}">${n[1]}</button>`).join('');
}
async function go(p) {
  S.page = p; S.q = ''; S.cat = 'all'; clearInterval(S.timer); renderNav();
  try { await reload(); $('#main').innerHTML = await PAGES[p](); } catch (e) { $('#main').innerHTML = `<p class="err">Could not load this page: ${esc(e.message)}</p>`; return; }
  $('#main').scrollTop = 0;
  if (p === 'monitor' || p === 'cpuram') startLive();
}

// ---- Presets ----
function openPreset(id) {
  const p = S.presets.find(x => x.id === id); if (!p) return; S.pid = id;
  const ts = p.ids.map(i => S.tweaks.find(t => t.id === i)).filter(Boolean);
  const todo = ts.filter(t => t.status === 'not-applied' || t.status === 'error').length;
  $('#dlg').innerHTML = `<h1>${esc(p.name)}</h1><p class="mute">${esc(p.desc)}</p><ul>${ts.map(t => `<li><b>${esc(t.name)}</b> <span class="pill ${t.status}">${LBL[t.status]}</span><br><span class="mute">${esc(t.changes.join('; '))}</span></li>`).join('')}</ul><div class="row"><button class="btn pri" data-act="preset-apply" ${todo ? '' : 'disabled'}>Apply ${todo} change${todo === 1 ? '' : 's'}</button><button class="btn" data-act="preset-undo">Undo profile</button><button class="btn" data-act="close">Close</button></div>`;
  $('#dlg').showModal();
}
async function runSet(ids, act) {
  let ok = 0, bad = '';
  for (const id of ids) { const r = await call('tweak:' + act, id); if (r.ok) ok++; else bad = r.error; }
  await reload(); return { ok, bad };
}

// ---- Events ----
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-page]'); if (!b) return;
  if (b.dataset.page) return go(b.dataset.page);
  const a = b.dataset.act, host = b.closest('[data-id]'), id = host && host.dataset.id;
  const after = () => S.page === 'dashboard' ? go('dashboard') : refreshList();
  if (a === 'toggle') { S.open.has(id) ? S.open.delete(id) : S.open.add(id); return refreshList(); }
  if (a === 'apply' || a === 'revert') {
    b.disabled = true; const r = await call('tweak:' + a, id); await reload(); await after();
    return toast(r.ok ? (a === 'apply' ? 'Applied. Undo restores the original value.' : 'Undone. Original value restored.') : 'Could not complete: ' + r.error);
  }
  if (a === 'close') return $('#dlg').close();
  if (a === 'preset-open') return openPreset(id);
  if (a === 'preset-apply' || a === 'preset-undo') {
    const p = S.presets.find(x => x.id === S.pid), act = a === 'preset-apply' ? 'apply' : 'revert';
    const ids = p.ids.filter(i => { const t = S.tweaks.find(x => x.id === i); return t && (act === 'apply' ? t.status !== 'applied' && t.status !== 'restart' : t.status === 'applied' || t.status === 'restart'); });
    b.disabled = true; const r = await runSet(ids, act); $('#dlg').close();
    return toast(r.bad ? `${r.ok} done. One failed: ${r.bad}` : `${r.ok} change${r.ok === 1 ? '' : 's'} ${act === 'apply' ? 'applied' : 'undone'}.`);
  }
  if (a === 'fn-backup') { const r = await call('fn:backup'); toast(r.ok ? 'Fortnite settings backed up.' : r.error); return go('fortnite'); }
  if (a === 'fn-restore') { const r = await call('fn:restore'); return toast(r.ok ? 'Latest backup restored.' : r.error); }
  if (a === 'clean-scan') { const r = await call('clean:scan'); $('#clean-out').textContent = `${r.count} files, ${MB(r.size)} can be removed from ${r.path}.`; return; }
  if (a === 'clean-run') { b.disabled = true; const r = await call('clean:run'); b.disabled = false; $('#clean-out').textContent = `Freed ${MB(r.freed)}.`; return; }
  if (a === 'ping') { b.disabled = true; $('#net-out').textContent = 'Testing, about 10 seconds'; const r = await call('net:ping'); b.disabled = false; $('#net-out').textContent = r.map(x => `${x.host}: ${x.ms == null ? 'no reply' : x.ms + ' ms average'}`).join('   '); return; }
  if (a === 'flush') { const r = await call('net:flush'); return toast(r.ok ? 'DNS cache flushed.' : r.err); }
  if (a === 'open-data') return call('app:openData');
  if (a === 'update') { $('#upd').textContent = 'Checking'; $('#upd').textContent = await call('app:update'); return; }
  if (a === 'revert-all' && confirm('Restore every tweak Axle has changed to its original value?')) { const r = await call('revert:all'); await reload(); return toast(`${r.count} tweak${r.count === 1 ? '' : 's'} restored.`); }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; refreshList(); } });
document.addEventListener('change', e => { if (e.target.id === 'cat') { S.cat = e.target.value; refreshList(); } });

(async function boot() {
  try {
    S.os = await call('os'); S.presets = await call('presets:list');
    if (S.os === 'other') { $('#splash').innerHTML = '<div class="logo">Axle</div><p>Axle supports Windows and macOS only.</p>'; return; }
    await go('dashboard');
    $('#app').hidden = false; $('#splash').hidden = true;
  } catch (e) { $('#splash').innerHTML = `<div class="logo">Axle</div><p class="err">Startup failed: ${esc(e.message)}</p>`; }
})();
