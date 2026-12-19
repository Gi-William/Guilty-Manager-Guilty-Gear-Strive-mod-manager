const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const { execFileSync, execFile } = require('child_process');

// Carpeta de datos: "Guilty Manager". Si existe la de versiones anteriores (ggst-mod-manager) se mueve para no perder biblioteca ni perfiles.
(() => {
  const base = app.getPath('appData'), nw = path.join(base, 'Guilty Manager'), old = path.join(base, 'ggst-mod-manager');
  try { if (!fs.existsSync(nw) && fs.existsSync(old)) fs.renameSync(old, nw); }
  catch { if (fs.existsSync(old)) { app.setPath('userData', old); return; } }
  app.setPath('userData', nw);
})();
const APPID = '1384160';
const U = () => app.getPath('userData');
const F = { cfg: () => path.join(U(), 'config.json'), lib: () => path.join(U(), 'library'), prof: () => path.join(U(), 'profiles.json') };
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2)); };
const cfg = () => { const c = { gamePath: '', gbGameId: '', activeProfile: '', loadMode: 'last', ...readJSON(F.cfg(), {}) }; if (!c.gbGameId) c.gbGameId = '11534'; return c; };
const setCfg = o => writeJSON(F.cfg(), { ...cfg(), ...o });
const modsDir = () => cfg().gamePath ? path.join(cfg().gamePath, 'RED', 'Content', 'Paks', '~mods') : '';
const EXT = ['.pak', '.sig', '.utoc', '.ucas'];
let win = null;
const emit = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

// ---------- Juego / archivos
function detectGame() {
  let steam = null;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8' });
    const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/); if (m) steam = m[1].trim();
  } catch {}
  const libs = [];
  if (steam) {
    libs.push(steam);
    try {
      const v = fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of v.matchAll(/"path"\s+"([^"]+)"/g)) libs.push(m[1].replace(/\\\\/g, '\\'));
    } catch {}
  }
  for (const l of libs) for (const n of ['GUILTY GEAR -STRIVE-', 'GUILTY GEAR STRIVE']) {
    const p = path.join(l, 'steamapps', 'common', n);
    if (fs.existsSync(p)) return p;
  }
  return '';
}
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
function sevenZip() {
  for (const c of ['C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe']) if (fs.existsSync(c)) return c;
  return require('7zip-bin').path7za;
}
function sniff(file) {
  const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(8); fs.readSync(fd, b, 0, 8, 0); fs.closeSync(fd);
  if (b.slice(0, 4).toString('latin1') === 'Rar!') return 'rar';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'zip';
  if (b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc && b[3] === 0xaf) return '7z';
  if (b[0] === 0x1f && b[1] === 0x8b) return '7z';
  if (b[0] === 0xfd && b[1] === 0x37) return '7z';
  if (b.slice(0, 3).toString('latin1') === 'BZh') return '7z';
  if (b[0] === 0x3c) return 'html';
  return 'other';
}
async function extract(archive, dest, kind) {
  fs.mkdirSync(dest, { recursive: true });
  if (kind === 'rar') {
    const { createExtractorFromFile } = require('node-unrar-js');
    const ex = await createExtractorFromFile({ filepath: archive, targetPath: dest });
    [...ex.extract().files];
  } else {
    try { execFileSync(sevenZip(), ['x', archive, '-o' + dest, '-y'], { stdio: 'pipe' }); }
    catch (e) { throw new Error('No pude abrir el archivo comprimido: ' + (String(e.stderr || e.message).split('\n').find(l => /error/i.test(l)) || 'error desconocido')); }
  }
}
// ---------- Archivos .sig
// GGST solo carga un .pak de ~mods si al lado hay un .sig con el mismo nombre. Muchos mods vienen sin él.
// Se copia el .sig del propio juego; si no se encuentra, el de cualquier mod de la biblioteca.
const sigStem = f => path.basename(f, path.extname(f)).toLowerCase().replace(/_p$/, '');
function sigSource() {
  const list = d => { try { return fs.readdirSync(d).filter(f => f.toLowerCase().endsWith('.sig')).map(f => path.join(d, f)); } catch { return []; } };
  const game = cfg().gamePath ? list(path.join(cfg().gamePath, 'RED', 'Content', 'Paks')) : [];
  const base = game.find(f => path.basename(f).toLowerCase() === 'pakchunk0-windowsnoeditor.sig') || game[0];
  if (base) return base;
  for (const id of libIds()) { const f = list(path.join(F.lib(), id, 'files'))[0]; if (f) return f; }
  return '';
}
// Crea los .sig que falten en una carpeta de mod. Devuelve cuántos creó.
function ensureSigs(dir) {
  let files; try { files = fs.readdirSync(dir); } catch { return 0; }
  const have = new Set(files.filter(f => f.toLowerCase().endsWith('.sig')).map(sigStem));
  const missing = files.filter(f => f.toLowerCase().endsWith('.pak') && !have.has(sigStem(f)));
  if (!missing.length) return 0;
  const src = sigSource() || files.filter(f => f.toLowerCase().endsWith('.sig')).map(f => path.join(dir, f))[0];
  if (!src) return 0;   // aún no hay de dónde copiarlo: se vuelve a intentar al activar o al abrir el programa
  for (const f of missing) fs.copyFileSync(src, path.join(dir, path.basename(f, path.extname(f)) + '.sig'));
  return missing.length;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function stageMod(srcPath, origName, destDir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ggmm-'));
  try {
    const kind = sniff(srcPath);
    let files;
    if (kind === 'html') throw new Error('GameBanana devolvió una página web en vez del archivo del mod (probablemente la descarga fue rechazada).');
    if (['rar', 'zip', '7z'].includes(kind)) { await extract(srcPath, tmp, kind); files = walk(tmp); }
    else if (path.extname(origName || srcPath).toLowerCase() === '.pak') {
      const named = path.join(tmp, path.basename(origName || srcPath)); fs.copyFileSync(srcPath, named); files = [named];
    }
    else throw new Error('El archivo descargado no es un formato que reconozca (' + (origName || srcPath) + ').');
    const keep = files.filter(f => EXT.includes(path.extname(f).toLowerCase()));
    if (!keep.some(f => f.toLowerCase().endsWith('.pak'))) throw fatal('No encontré ningún archivo .pak dentro de ese mod. Puede que no sea un mod de este tipo.');
    fs.rmSync(destDir, { recursive: true, force: true }); fs.mkdirSync(destDir, { recursive: true });
    for (const f of keep) fs.copyFileSync(f, path.join(destDir, path.basename(f)));
    ensureSigs(destDir);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function commitMod(stageDir, meta) {
  const id = newId(), dest = path.join(F.lib(), id, 'files');
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.cpSync(stageDir, dest, { recursive: true });
    writeJSON(path.join(F.lib(), id, 'meta.json'), { id, thumb: '', source: 'local', gbId: null, gbFileId: null, added: Date.now(), kind: 'OTHER', cat: '', ...meta });
    indexMod(id); return id;
  } catch (e) { fs.rmSync(path.join(F.lib(), id), { recursive: true, force: true }); throw e; }
}
async function addToLibrary(srcPath, name, thumb, source, gbId, origName, gbFileId, extra = {}) {
  const st = fs.mkdtempSync(path.join(os.tmpdir(), 'ggmm-add-'));
  try { await stageMod(srcPath, origName, st); return commitMod(st, { name, thumb: thumb || '', source, gbId: gbId || null, gbFileId: gbFileId || null, ...extra }); }
  finally { fs.rmSync(st, { recursive: true, force: true }); }
}

// ---------- Lectura del indice de un .pak (para detectar archivos en conflicto)
// Formato de Unreal Engine 4 (versiones 3 a 9, indice sin cifrar). Si algo no cuadra devuelve null.
function pakPaths(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r'); const size = fs.fstatSync(fd).size;
    const tail = Math.min(size, 320), tb = Buffer.alloc(tail); fs.readSync(fd, tb, 0, tail, size - tail);
    const m = tb.lastIndexOf(Buffer.from([0xE1, 0x12, 0x6F, 0x5A])); if (m < 0) return null;
    const ver = tb.readUInt32LE(m + 4), off = Number(tb.readBigUInt64LE(m + 8)), isz = Number(tb.readBigUInt64LE(m + 16));
    if (ver < 3 || ver > 9 || (ver >= 4 && m >= 1 && tb[m - 1] !== 0) || isz <= 0 || isz > 192 * 1024 * 1024 || off + isz > size) return null;
    const buf = Buffer.alloc(isz); fs.readSync(fd, buf, 0, isz, off);
    let p = 0;
    const str = () => { const n = buf.readInt32LE(p); p += 4; if (n === 0) return ''; if (n > 0) { const t = buf.toString('latin1', p, p + n - 1); p += n; return t; } const c = -n; const t = buf.toString('utf16le', p, p + (c - 1) * 2); p += c * 2; return t; };
    const mount = str(), count = buf.readInt32LE(p); p += 4;
    if (count < 0 || count > 2000000) return null;
    const out = [];
    for (let i = 0; i < count; i++) {
      const name = str(); out.push((mount + name).toLowerCase().replace(/^(\.\.\/)+/, ''));
      p += 24; const comp = buf.readInt32LE(p); p += 4; p += 20;
      if (comp !== 0) { const nb = buf.readUInt32LE(p); p += 4 + nb * 16; }
      p += 5;
    }
    return out;
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}
const modFiles = id => { try { return fs.readdirSync(path.join(F.lib(), id, 'files')).sort(); } catch { return []; } };
const baseKey = f => path.basename(f, path.extname(f)).toLowerCase().replace(/^\d{3}_/, '').replace(/_p$/, '');
const IDX = new Map(); let IDXV = 0, CONFMEMO = { key: '', val: null };
function indexMod(id) {
  const paks = modFiles(id).filter(f => f.toLowerCase().endsWith('.pak'));
  const set = new Set(); let ok = true;
  for (const f of paks) { const r = pakPaths(path.join(F.lib(), id, 'files', f)); if (r) r.forEach(x => set.add(x)); else ok = false; }
  const data = { parsed: ok && paks.length > 0, paths: [...set], names: paks.map(baseKey) };
  writeJSON(path.join(F.lib(), id, 'paths.json'), data); IDX.set(id, data); IDXV++; return data;
}
const loadIndex = id => IDX.get(id) || (() => { const d = readJSON(path.join(F.lib(), id, 'paths.json'), null) || indexMod(id); IDX.set(id, d); return d; })();

// ---------- Estado (orden de prioridad y mods activos) y carpeta ~mods
const ST = () => path.join(U(), 'state.json'), MAN = () => path.join(U(), 'manifest.json');
const libIds = () => { try { return fs.readdirSync(F.lib()).filter(d => fs.existsSync(path.join(F.lib(), d, 'meta.json'))); } catch { return []; } };
const metaOf = id => readJSON(path.join(F.lib(), id, 'meta.json'), null);
function state() {
  const s = { order: [], active: [], ...readJSON(ST(), {}) }, ids = libIds();
  s.order = s.order.filter(x => ids.includes(x)); for (const id of ids) if (!s.order.includes(id)) s.order.push(id);
  s.active = s.active.filter(x => ids.includes(x)); return s;
}
const saveState = s => writeJSON(ST(), s);

function gameProcessRegex() { return /ggst-win64-shipping\.exe|guilty gear -strive-/i; }
function isGameRunning() {
  if (process.env.GGMM_FAKEGAME) return fs.existsSync(process.env.GGMM_FAKEGAME);
  if (process.platform !== 'win32') return false;
  try { return gameProcessRegex().test(execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 })); } catch { return false; }
}
// Nombre en ~mods: NNN_nombre_P.ext  (el prefijo fija el orden de carga; _P.pak es el sufijo de parche de Unreal)
function targetNames(id, pos, total) {
  const mode = cfg().loadMode === 'first' ? 'first' : 'last';
  const num = mode === 'first' ? pos : total - pos + 1;
  const pre = String(Math.max(1, Math.min(999, num))).padStart(3, '0');
  const used = new Set();
  return modFiles(id).map(f => {
    const ext = path.extname(f), base = path.basename(f, ext).replace(/_P$/i, '');
    let dest = `${pre}_${base}_P${ext.toLowerCase()}`, n = 1;
    while (used.has(dest)) dest = `${pre}_${base}_${n++}_P${ext.toLowerCase()}`;
    used.add(dest); return { src: path.join(F.lib(), id, 'files', f), dest };
  });
}
function syncMods(force = []) {
  const md = modsDir();
  if (!md) throw new Error('Primero configura la ruta del juego en Ajustes.');
  if (isGameRunning()) throw new Error('El juego está abierto. Ciérralo para activar, desactivar u ordenar mods.');
  fs.mkdirSync(md, { recursive: true });
  const st = state(), act = st.order.filter(id => st.active.includes(id)), man = readJSON(MAN(), {}), newMan = {};
  for (const id of libIds()) { const d = path.join(md, id); if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true }); } // formato antiguo (carpetas)
  for (const id of Object.keys(man)) if (!act.includes(id) || force.includes(id)) { for (const f of man[id]) fs.rmSync(path.join(md, f), { force: true }); delete man[id]; }
  const moves = [];
  for (const id of act) ensureSigs(path.join(F.lib(), id, 'files'));
  act.forEach((id, i) => {
    const want = targetNames(id, i + 1, act.length), have = man[id];
    if (have && have.length === want.length) { want.forEach((w, k) => { if (have[k] !== w.dest) moves.push({ from: have[k], to: w.dest }); }); }
    else { if (have) for (const f of have) fs.rmSync(path.join(md, f), { force: true }); }
    newMan[id] = want;
  });
  for (const m of moves) { try { fs.renameSync(path.join(md, m.from), path.join(md, m.from + '.ggmm')); } catch {} }
  for (const m of moves) { try { fs.renameSync(path.join(md, m.from + '.ggmm'), path.join(md, m.to)); } catch {} }
  for (const id of act) for (const w of newMan[id]) if (!fs.existsSync(path.join(md, w.dest))) fs.copyFileSync(w.src, path.join(md, w.dest));
  const out = {}; for (const id of act) out[id] = newMan[id].map(w => w.dest);
  writeJSON(MAN(), out);
}
// Cambia el estado y sincroniza ~mods; si falla (p. ej. juego abierto) deja todo como estaba
function mutate(fn, force) {
  const prev = state(), s = state(); fn(s); saveState(s);
  try { syncMods(force || []); } catch (e) { saveState(prev); throw e; }
}
const setActive = (id, on) => mutate(s => { s.active = s.active.filter(x => x !== id); if (on) s.active.push(id); });
const setActiveSet = ids => mutate(s => { s.active = ids.filter(x => s.order.includes(x)); });
function migrateLegacy() {
  if (fs.existsSync(ST()) || !modsDir() || !fs.existsSync(modsDir())) return;
  const ids = libIds().filter(id => fs.existsSync(path.join(modsDir(), id)));
  const s = state(); s.active = ids; saveState(s);
  try { syncMods(); } catch {}
}

// Al abrir: arregla los mods que se instalaron antes sin .sig y vuelve a copiar los activos
function repairLibrary() {
  let fixed = 0;
  for (const id of libIds()) { try { fixed += ensureSigs(path.join(F.lib(), id, 'files')); } catch {} }
  if (fixed && state().active.length) { try { syncMods(); } catch {} }   // con el juego abierto se hará en el próximo cambio
  return fixed;
}

// ---------- Perfiles y listado
const PMETA = () => path.join(U(), 'profile_meta.json'), pmeta = () => readJSON(PMETA(), {}), savePmeta = m => writeJSON(PMETA(), m);
const profiles = () => readJSON(F.prof(), {});
const saveProfiles = p => writeJSON(F.prof(), p);
function conflictsFor(actives) {
  const memoKey = IDXV + '|' + actives.map(m => `${m.id}:${m.kind}:${m.cat}:${m.pos}`).join(';');
  if (CONFMEMO.key === memoKey) return CONFMEMO.val;
  const result = conflictsCompute(actives); CONFMEMO = { key: memoKey, val: result }; return result;
}
function conflictsCompute(actives) {
  const idx = {}; for (const m of actives) idx[m.id] = loadIndex(m.id);
  const res = {}; const add = (a, b, reason, count) => { (res[a.id] = res[a.id] || []).push({ id: b.id, name: b.name, reason, count }); };
  for (let i = 0; i < actives.length; i++) for (let j = i + 1; j < actives.length; j++) {
    const a = actives[i], b = actives[j], A = idx[a.id], B = idx[b.id];
    let reason = null, count = 0;
    if (A.parsed && B.parsed) {
      const [small, big] = A.paths.length <= B.paths.length ? [A.paths, new Set(B.paths)] : [B.paths, new Set(A.paths)];
      for (const p of small) if (big.has(p)) count++;
      if (count) reason = 'files';
    } else {
      count = A.names.filter(n => B.names.includes(n)).length;
      if (count) reason = 'names';
      else if (a.kind === 'SKIN' && b.kind === 'SKIN' && a.cat && a.cat === b.cat && a.cat !== 'Sin categoría') reason = 'character';
    }
    if (reason) { add(a, b, reason, count); add(b, a, reason, count); }
  }
  return res;
}
function listMods(withConflicts = true) {
  const st = state(), p = profiles(), md = modsDir(), act = st.order.filter(id => st.active.includes(id));
  const mods = libIds().map(id => { const m = metaOf(id);
    return { ...m, kind: m.kind || 'OTHER', char: m.char || charFromName(m.cat), active: !!md && st.active.includes(id), pos: act.indexOf(id) + 1, profiles: Object.keys(p).filter(n => p[n].includes(id)), conflicts: [] }; });
  if (withConflicts) { const c = conflictsFor(mods.filter(m => m.active).sort((a, b) => a.pos - b.pos)); mods.forEach(m => { m.conflicts = c[m.id] || []; }); }
  return mods.sort((a, b) => a.active !== b.active ? (a.active ? -1 : 1) : a.active ? a.pos - b.pos : b.added - a.added);
}
function applyProfile(name) {
  const ids = profiles()[name] || [], have = new Set(libIds()), use = ids.filter(id => have.has(id));
  // el orden del perfil es su orden de prioridad (el primero gana)
  mutate(s => { s.active = use.slice(); s.order = [...use, ...s.order.filter(x => !use.includes(x))]; });
  return ids.length - use.length;
}
function addToProfile(name, id, prio) {
  const p = profiles(), arr = (p[name] = p[name] || []);
  if (!arr.includes(id)) { if (prio >= 1) arr.splice(Math.min(prio - 1, arr.length), 0, id); else arr.push(id); }
  saveProfiles(p);
  if (cfg().activeProfile === name) { try { applyProfile(name); } catch {} }
}
const isDup = (gbId, fileId, fileName) => !!gbId && libIds().map(metaOf).some(m => m.gbId === gbId && ((m.gbFileId != null && fileId != null && m.gbFileId === fileId) || (m.gbFileId == null && fileName && m.gbFileName === fileName)));

// ---------- GameBanana
const h = (n, fn) => ipcMain.handle(n, async (_e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: e.message }; } });
const HEAD = { 'User-Agent': `Mozilla/5.0 (compatible; GuiltyManager/${app.getVersion()}; +https://github.com/Gi-William)`, 'Accept': 'application/json, */*', 'Referer': 'https://gamebanana.com/' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gbRaw(url) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: HEAD });
      if (r.status === 429 || r.status >= 500) { last = new Error('GameBanana respondió ' + r.status); await sleep(800); continue; }
      if (!r.ok) throw new Error('GameBanana respondió ' + r.status + ' en ' + url.replace('https://gamebanana.com/apiv11/', ''));
      return await r.json();
    } catch (e) { last = e; if (/respondió 4/.test(e.message)) throw e; await sleep(500); }
  }
  throw last;
}
// Cache en memoria: repetir una búsqueda, cambiar de filtro o volver atrás ya no vuelve a pedir lo mismo a GameBanana
const GBC = new Map();
async function gb(url, opts = {}) {
  const hit = GBC.get(url);
  if (!opts.fresh && hit && Date.now() - hit.t < 180000) return hit.d;
  const d = await gbRaw(url);
  GBC.set(url, { t: Date.now(), d }); if (GBC.size > 400) GBC.delete(GBC.keys().next().value);
  return d;
}
const controllers = new Map(), cancelled = new Set();
const cancelErr = () => Object.assign(new Error('Descarga cancelada'), { cancelled: true });
const fatal = msg => Object.assign(new Error(msg), { fatal: true });   // errores que no se arreglan reintentando
// Cola estricta: una descarga activa a la vez
const Q = { waiting: [], active: null };
function qBroadcast() {
  Q.waiting.forEach((j, i) => emit('dl:progress', { id: j.id, name: j.name, phase: 'queued', pos: i + 1 }));
  emit('dl:queue', { pending: Q.waiting.length, active: !!Q.active });
}
async function pump() {
  if (Q.active || !Q.waiting.length) return;
  const j = Q.waiting.shift(); Q.active = j; qBroadcast();
  try { j.resolve(await j.run()); } catch (e) { j.reject(e); }
  finally { Q.active = null; qBroadcast(); pump(); }
}
function enqueue(id, name, run, key) {
  return new Promise((resolve, reject) => { Q.waiting.push({ id, name, run, resolve, reject, key }); pump(); qBroadcast(); });
}
const queuedKey = key => !!key && (Q.waiting.some(j => j.key === key) || (Q.active && Q.active.key === key));
async function pause(dlId, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (cancelled.has(dlId)) throw cancelErr(); await sleep(200); } }
// Hasta 3 reintentos extra ante red, timeout, error HTTP, archivo incompleto o corrupto
async function withRetries(dlId, name, fn) {
  let last;
  for (let attempt = 0; attempt <= 3; attempt++) {
    if (cancelled.has(dlId)) throw cancelErr();
    if (attempt > 0) { emit('dl:progress', { id: dlId, name, phase: 'retry', attempt, max: 3 }); await pause(dlId, 1500 * attempt); }
    try { return await fn(attempt); }
    catch (e) { if (e.cancelled || cancelled.has(dlId)) throw cancelErr(); if (e.fatal) throw e; last = e; }
  }
  throw new Error('La descarga falló después de 3 reintentos. Último error: ' + (last && last.message));
}
async function download(urls, dest, dlId, name) {
  const errs = [];
  for (const url of urls.filter(Boolean)) {
    if (cancelled.has(dlId)) throw cancelErr();
    const ac = new AbortController(); controllers.set(dlId, ac);
    let stall; const arm = () => { clearTimeout(stall); stall = setTimeout(() => ac.abort(new Error('tiempo de espera agotado')), 30000); };
    try {
      arm();
      const r = await fetch(url, { redirect: 'follow', headers: { ...HEAD, Accept: '*/*' }, signal: ac.signal });
      if (!r.ok) { errs.push('HTTP ' + r.status + ' (' + new URL(url).pathname.slice(0, 40) + ')'); clearTimeout(stall); continue; }
      const total = Number(r.headers.get('content-length')) || 0;
      let got = 0, last = 0;
      const out = fs.createWriteStream(dest), reader = r.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          arm(); out.write(value); got += value.length;
          if (Date.now() - last > 120) { last = Date.now(); emit('dl:progress', { id: dlId, name, phase: 'download', received: got, total }); }
        }
      } finally { clearTimeout(stall); await new Promise(res => out.end(res)); }
      if (total && got < total) throw new Error(`archivo incompleto (${got} de ${total} bytes)`);
      emit('dl:progress', { id: dlId, name, phase: 'download', received: got, total: total || got });
      return;
    } catch (e) {
      clearTimeout(stall);
      if (cancelled.has(dlId)) throw cancelErr();
      errs.push(e.cause && e.cause.message ? e.cause.message : e.message);
    }
  }
  throw new Error('GameBanana rechazó o cortó la descarga: ' + errs.join(', '));
}

const PER = 50;
const CHARS = require('./characters.json').map(c => ({ ...c, re: new RegExp(c.rx, 'i') }));
const CHAR_BY_ID = new Map(CHARS.map(c => [c.id, c]));
const catId = o => o ? Number(o._idRow || (String(o._sProfileUrl || '').match(/cats\/(\d+)/) || [])[1] || 0) : 0;
// A qué personaje pertenece una skin: primero por el ID de su categoría, luego por el nombre de la categoría
function charOf(root, sub, cat) {
  const objs = [sub, cat, root].filter(Boolean);
  for (const o of objs) { const c = CHAR_BY_ID.get(catId(o)); if (c) return c.key; }
  const names = objs.map(o => o._sName || '').join(' | ');
  const hit = CHARS.find(c => c.re.test(names)); return hit ? hit.key : null;
}
const charFromName = name => { const hit = name && CHARS.find(c => c.re.test(name)); return hit ? hit.key : null; };
function kindOf(root, sub, cat) {
  const t = [root, sub, cat].filter(Boolean).map(o => o._sName || '').join(' | ').toLowerCase();
  if (/skin|costume|outfit|palette|colou?r|recolou?r|model swap/.test(t)) return 'SKIN';
  if (/\bstages?\b|background|arena/.test(t)) return 'STAGE';
  if (/gameplay|\bmoves?\b|frame data|balance|mechanic|training/.test(t)) return 'GAMEPLAY';
  if (/\bguis?\b|\buis?\b|\bhuds?\b|menu|interface|font|icon|logo|cursor/.test(t)) return 'GUIS';
  if (charOf(root, sub, cat)) return 'SKIN';
  return 'OTHER';
}
// Solo mods reales con archivos: se descartan Requests, WiPs y publicaciones sin archivos
const isMod = r => (r._sModelName || 'Mod') === 'Mod' && r._bHasFiles !== false;
const mapRec = r => {
  const im = r._aPreviewMedia && r._aPreviewMedia._aImages && r._aPreviewMedia._aImages[0];
  const o = r._aSubCategory || r._aCategory || r._aRootCategory;
  return { id: r._idRow, model: r._sModelName || 'Mod', name: r._sName, author: r._aSubmitter && r._aSubmitter._sName, authorId: r._aSubmitter && r._aSubmitter._idRow,
    likes: r._nLikeCount || 0, views: r._nViewCount || 0, cat: (o && o._sName) || 'Sin categoría', kind: kindOf(r._aRootCategory, r._aSubCategory, r._aCategory), char: charOf(r._aRootCategory, r._aSubCategory, r._aCategory),
    adult: !!r._bHasContentRatings || ['hide', 'warn'].includes(r._sInitialVisibility),
    thumb: im ? im._sBaseUrl + '/' + (im._sFile220 || im._sFile) : '',
    hd: im ? im._sBaseUrl + '/' + (im._sFile530 || im._sFile) : '' };
};
const pack = d => { const raw = d._aRecords || []; return { raw: raw.length, records: raw.filter(isMod).map(mapRec), total: (d._aMetadata && d._aMetadata._nRecordCount) || 0 }; };

h('gb:resolveGame', async () => {
  const d = await gb('https://gamebanana.com/apiv11/Util/Game/NameMatch?_sName=' + encodeURIComponent('Guilty Gear Strive'));
  const rec = (d._aRecords || [])[0];
  if (!rec) throw new Error('No pude encontrar el juego. Pon el ID a mano en Ajustes.');
  setCfg({ gbGameId: String(rec._idRow) }); return String(rec._idRow);
});
h('gb:list', async (page, sort, cat) => {
  const id = cfg().gbGameId, B = 'https://gamebanana.com/apiv11/';
  const q = `${B}Mod/Index?_nPage=${page}&_nPerpage=${PER}`;
  const fC = v => `&_aFilters%5BGeneric_Category%5D=${v}`, fG = v => `&_aFilters%5BGeneric_Game%5D=${v}`;
  // Con categoría se pide SOLO la categoría (el ID ya pertenece a un juego); es la forma que usan otros programas que funcionan.
  const tries = cat ? [q + fC(cat) + `&_sSort=${sort}`, q + fC(cat), q + fC(cat) + fG(id)]
    : [q + fG(id) + `&_sSort=${sort}`, q + fG(id), `${B}Game/${id}/Subfeed?_nPage=${page}&_sSort=default`];
  let lastErr;
  for (const u of tries) {
    try {
      const d = await gb(u);
      if (!d._aRecords) continue;
      if (cat) { // si todas las skins vienen del mismo juego, ese es el ID real del juego: se corrige solo
        const gs = d._aRecords.map(r => r._aGame && r._aGame._idRow).filter(Boolean);
        if (gs.length >= 5 && new Set(gs).size === 1 && String(gs[0]) !== String(id)) setCfg({ gbGameId: String(gs[0]) });
      }
      return pack(d);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('GameBanana no devolvió mods.');
});
h('gb:search', async (term, page) => {
  const id = cfg().gbGameId;
  return pack(await gb(`https://gamebanana.com/apiv11/Util/Search/Results?_sModelName=Mod&_idGameRow=${id}&_sSearchString=${encodeURIComponent(term)}&_nPage=${page}&_nPerpage=30`));
});
async function getFiles(modId, model) {
  model = model || 'Mod';
  let files = [], alt = [], err;
  for (const u of [`https://gamebanana.com/apiv11/${model}/${modId}/DownloadPage`, `https://gamebanana.com/apiv11/${model}/${modId}?_csvProperties=_aFiles,_aAlternateFileSources`]) {
    try { const d = await gb(u, { fresh: true }); files = d._aFiles || []; alt = d._aAlternateFileSources || []; if (files.length || alt.length) break; } catch (e) { err = e; }
  }
  if (!files.length && !alt.length) throw err || new Error('Este mod no tiene archivos descargables en GameBanana.');
  const out = files.map(f => ({ id: f._idRow, name: f._sFile, size: f._nFilesize, desc: f._sDescription || '', date: f._tsDateAdded || 0, url: f._sDownloadUrl, alt: `https://gamebanana.com/mmdl/${f._idRow},${model},${modId}` }));
  for (const a of alt) out.push({ id: 'ext', name: (a._sDescription || 'Enlace externo') + ' (se abre en el navegador)', size: 0, url: a._sUrl, external: true });
  return out;
}
h('gb:files', (modId, model) => getFiles(modId, model));
h('gb:install', (dlId, name, thumb, file, gbId, profile, kind, cat, opts) => {
  opts = opts || {};
  if (file.external) return shell.openExternal(file.url).then(() => 'external');
  const key = gbId + ':' + file.id;
  if (isDup(gbId, file.id, file.name) || queuedKey(key)) throw new Error('Ya tienes este mod descargado (o ya está en la cola).');
  return enqueue(dlId, name, async () => {
    const tmp = path.join(os.tmpdir(), 'ggmm-dl-' + dlId), stage = path.join(os.tmpdir(), 'ggmm-st-' + dlId);
    try {
      if (isDup(gbId, file.id, file.name)) throw fatal('Ya tienes esta versión del mod descargada.');
      await withRetries(dlId, name, async () => {
        emit('dl:progress', { id: dlId, name, phase: 'download', received: 0, total: file.size || 0 });
        await download([file.url, file.alt], tmp, dlId, name);
        if (cancelled.has(dlId)) throw cancelErr();
        emit('dl:progress', { id: dlId, name, phase: 'extract' });
        await stageMod(tmp, file.name, stage);   // si el archivo está corrupto falla aquí y se reintenta
      });
      let info = {};
      try { const d = await gb(`https://gamebanana.com/apiv11/Mod/${gbId}/ProfilePage`, { fresh: true }); info = { gbUpdated: d._tsDateUpdated || d._tsDateModified || d._tsDateAdded || 0, gbVersion: d._sVersion || '' }; } catch {}
      const id = commitMod(stage, { name, thumb: thumb || '', source: 'gamebanana', gbId, gbFileId: file.id, gbFileName: file.name, kind: kind || 'OTHER', cat: cat || '', char: opts.char || charFromName(cat) || null, adult: !!opts.adult, ...info });
      for (const pn of [].concat(profile || []).filter(Boolean)) addToProfile(pn, id, opts.prio);
      emit('dl:progress', { id: dlId, name, phase: 'done' });
      return id;
    } catch (e) { emit('dl:progress', { id: dlId, name, phase: e.cancelled ? 'cancelled' : 'error', error: e.message }); throw e; }
    finally { fs.rmSync(tmp, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); controllers.delete(dlId); cancelled.delete(dlId); }
  }, key);
});
// ---- Actualizaciones
h('gb:checkUpdates', async () => {
  const mods = libIds().map(metaOf).filter(m => m.source === 'gamebanana' && m.gbId);
  const out = []; let i = 0, failed = 0;
  const worker = async () => {
    while (i < mods.length) {
      const m = mods[i++];
      try {
        const d = await gb(`https://gamebanana.com/apiv11/Mod/${m.gbId}/ProfilePage`, { fresh: true });
        const upd = d._tsDateUpdated || d._tsDateModified || 0, ver = d._sVersion || '';
        const mp = path.join(F.lib(), m.id, 'meta.json'), meta = readJSON(mp, m);
        const newer = meta.gbUpdated ? upd > meta.gbUpdated : upd * 1000 > (meta.added || 0);
        const verDiff = !!(meta.gbVersion && ver && meta.gbVersion !== ver);
        let dirty = false;
        if (!meta.kind || meta.kind === 'OTHER') { const k = kindOf(d._aRootCategory, d._aSubCategory, d._aCategory); if (k !== 'OTHER') { meta.kind = k; dirty = true; } }
        if (meta.adult === undefined) { meta.adult = !!d._bHasContentRatings || ['hide', 'warn'].includes(d._sInitialVisibility); dirty = true; }
        if (!meta.char) { const ch = charOf(d._aRootCategory, d._aSubCategory, d._aCategory); if (ch) { meta.char = ch; dirty = true; } }
        if (!meta.cat) { const o = d._aSubCategory || d._aCategory || d._aRootCategory; if (o && o._sName) { meta.cat = o._sName; dirty = true; } }
        if (!newer && !verDiff && !meta.gbUpdated && upd) { meta.gbUpdated = upd; meta.gbVersion = meta.gbVersion || ver; dirty = true; }
        if (dirty) writeJSON(mp, meta);
        if (newer || verDiff) out.push({ id: m.id, gbId: m.gbId, name: m.name, thumb: m.thumb, active: state().active.includes(m.id), curVersion: meta.gbVersion || '', newVersion: ver, newDate: upd });
      } catch { failed++; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { outdated: out, checked: mods.length, failed };
});
// Reemplaza los archivos de un mod ya instalado conservando perfiles, prioridad y estado activo
async function replaceMod(libId, pick, dlId, label) {
  const mp = path.join(F.lib(), libId, 'meta.json'), meta = readJSON(mp, null);
  if (!meta || !meta.gbId) throw new Error('Este mod no viene de GameBanana.');
  const wasActive = state().active.includes(libId);
  if (wasActive && isGameRunning()) throw new Error('El juego está abierto. Ciérralo para reemplazar un mod activo.');
  const tmp = path.join(os.tmpdir(), 'ggmm-up-' + dlId), stage = tmp + '-st', dir = path.join(F.lib(), libId, 'files'), fresh = path.join(F.lib(), libId, 'files_new');
  let deactivated = false;
  try {
    const file = await pick();
    await withRetries(dlId, label, async () => {
      emit('dl:progress', { id: dlId, name: label, phase: 'download', received: 0, total: file.size || 0 });
      await download([file.url, file.alt], tmp, dlId, label);
      if (cancelled.has(dlId)) throw cancelErr();
      emit('dl:progress', { id: dlId, name: label, phase: 'extract' });
      await stageMod(tmp, file.name, stage);
    });
    fs.rmSync(fresh, { recursive: true, force: true }); fs.cpSync(stage, fresh, { recursive: true });
    if (wasActive) { mutate(s => { s.active = s.active.filter(x => x !== libId); }); deactivated = true; }
    fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(fresh, dir);
    let info = {};
    try { const d = await gb(`https://gamebanana.com/apiv11/Mod/${meta.gbId}/ProfilePage`, { fresh: true }); info = { gbUpdated: d._tsDateUpdated || d._tsDateModified || 0, gbVersion: d._sVersion || '' }; } catch {}
    writeJSON(mp, { ...meta, ...info, gbFileId: file.id, gbFileName: file.name, updatedAt: Date.now() });
    indexMod(libId);
    if (wasActive) { mutate(s => { if (!s.active.includes(libId)) s.active.push(libId); }); deactivated = false; }
    emit('dl:progress', { id: dlId, name: label, phase: 'done' });
    return true;
  } catch (e) {
    fs.rmSync(fresh, { recursive: true, force: true });
    if (deactivated && fs.existsSync(dir)) { try { mutate(s => { if (!s.active.includes(libId)) s.active.push(libId); }); } catch {} }
    emit('dl:progress', { id: dlId, name: label, phase: e.cancelled ? 'cancelled' : 'error', error: e.message }); throw e;
  } finally { fs.rmSync(tmp, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); controllers.delete(dlId); cancelled.delete(dlId); }
}
h('gb:update', (libId, dlId) => {
  const meta = metaOf(libId); if (!meta || !meta.gbId) throw new Error('Este mod no viene de GameBanana.');
  const label = 'Actualizando: ' + meta.name;
  return enqueue(dlId, label, () => replaceMod(libId, async () => {
    const files = (await getFiles(meta.gbId, 'Mod')).filter(f => !f.external);
    const f = files.find(x => x.id === meta.gbFileId) || files.find(x => x.name === meta.gbFileName) || files[0];
    if (!f) throw fatal('GameBanana no tiene archivos descargables para este mod.');
    return f;
  }, dlId, label));
});
h('gb:redownload', (libId, file, dlId) => {
  const meta = metaOf(libId); if (!meta || !meta.gbId) throw new Error('Este mod no viene de GameBanana.');
  if (file.external) throw new Error('Ese archivo está alojado fuera de GameBanana.');
  const label = 'Redescargando: ' + meta.name;
  return enqueue(dlId, label, () => replaceMod(libId, async () => file, dlId, label));
});
h('dl:cancel', id => {
  const wi = Q.waiting.findIndex(j => j.id === id);
  if (wi >= 0) { const [j] = Q.waiting.splice(wi, 1); emit('dl:progress', { id, name: j.name, phase: 'cancelled' }); j.reject(cancelErr()); qBroadcast(); return; }
  cancelled.add(id); const c = controllers.get(id); if (c) c.abort();
});


// ---------- Informacion de un mod, comentarios y mods de un autor
h('chars:list', () => CHARS.map(({ re, rx, ...c }) => c));
h('open:url', url => {
  if (!/^https?:\/\//i.test(String(url))) throw new Error('Enlace no permitido.');
  return shell.openExternal(url);
});
h('gb:mod', async (id, model) => {
  model = model || 'Mod';
  const d = await gb(`https://gamebanana.com/apiv11/${model}/${id}/ProfilePage`);
  const imgs = ((d._aPreviewMedia || {})._aImages || []).map(i => ({ thumb: i._sBaseUrl + '/' + (i._sFile530 || i._sFile220 || i._sFile), full: i._sBaseUrl + '/' + i._sFile }));
  const s = d._aSubmitter || {};
  return { id, model, name: d._sName, text: d._sText || d._sDescription || '', version: d._sVersion || '',
    url: d._sProfileUrl || `https://gamebanana.com/mods/${id}`, likes: d._nLikeCount || 0, views: d._nViewCount || 0,
    downloads: d._nDownloadCount || 0, posts: d._nPostCount || 0, date: d._tsDateAdded || 0,
    cat: ((d._aSubCategory || d._aCategory || d._aRootCategory || {})._sName) || '', kind: kindOf(d._aRootCategory, d._aSubCategory, d._aCategory), char: charOf(d._aRootCategory, d._aSubCategory, d._aCategory), gameId: d._aGame && d._aGame._idRow ? String(d._aGame._idRow) : '', adult: !!d._bHasContentRatings || ['hide', 'warn'].includes(d._sInitialVisibility), updated: d._tsDateUpdated || d._tsDateModified || 0, images: imgs,
    submitter: { id: s._idRow, name: s._sName || 'Desconocido', url: s._sProfileUrl || (s._idRow ? 'https://gamebanana.com/members/' + s._idRow : ''), avatar: s._sAvatarUrl || '' },
    credits: (d._aCredits || []).map(g => ({ group: g._sGroupName || '', authors: (g._aAuthors || []).map(a => a._sRole ? `${a._sName} (${a._sRole})` : a._sName) })) };
});
h('gb:posts', async (id, model, page) => {
  model = model || 'Mod'; page = page || 1;
  let d, err;
  for (const u of [`https://gamebanana.com/apiv11/${model}/${id}/Posts?_nPage=${page}&_nPerpage=15&_sSort=newest`, `https://gamebanana.com/apiv11/${model}/${id}/Posts?_nPage=${page}&_nPerpage=15`]) {
    try { d = await gb(u); if (d && d._aRecords) break; } catch (e) { err = e; }
  }
  if (!d || !d._aRecords) throw err || new Error('GameBanana no devolvió comentarios');
  return { total: (d._aMetadata && d._aMetadata._nRecordCount) || d._aRecords.length,
    items: d._aRecords.map(r => { const p = r._aPoster || r._aSubmitter || r._aMember || {};
      return { name: p._sName || 'Anónimo', avatar: p._sAvatarUrl || '', text: r._sText || '', date: r._tsDateAdded || 0 }; }) };
});
// Todos los mods de GGST de un autor. Si GameBanana no filtra por autor, se revisa el catalogo del juego por paginas.
h('gb:memberMods', async (mid, gameId) => {
  const gid = String(gameId || cfg().gbGameId || '');
  const B = `https://gamebanana.com/apiv11/Mod/Index?_nPerpage=${PER}`;
  const mine = r => r._aSubmitter && String(r._aSubmitter._idRow) === String(mid);
  const inGame = r => !r._aGame || !r._aGame._idRow || String(r._aGame._idRow) === gid;
  const out = new Map(); const add = recs => recs.filter(r => mine(r) && isMod(r) && inGame(r)).forEach(r => out.set(r._idRow, r));
  let ok = false, partial = false;
  // 1) Filtro SOLO por autor (la forma que usan otros programas que funcionan); después se deja lo del juego
  try {
    for (let p = 1; p <= 40; p++) {
      const d = await gb(`${B}&_nPage=${p}&_aFilters%5BGeneric_Submitter%5D=${mid}`);
      const recs = d._aRecords || [];
      if (p === 1) { if (!recs.length || !recs.every(mine)) break; ok = true; }   // si no son todas del autor, GameBanana ignoró el filtro
      add(recs);
      if (recs.length < PER || (d._aMetadata && d._aMetadata._bIsComplete)) break;
      if (p === 40) partial = true;
    }
  } catch { /* se prueba el siguiente método */ }
  // 2) Respaldo: revisar el catálogo del juego página por página
  if (!ok) {
    const base = `${B}&_aFilters%5BGeneric_Game%5D=${gid}&_sSort=default`; const MAXP = 30; let p = 1, end = false;
    while (!end && p <= MAXP) {
      const batch = [];
      for (let i = 0; i < 5 && p <= MAXP; i++, p++) batch.push(gb(`${base}&_nPage=${p}`).then(d => d._aRecords || []).catch(() => null));
      for (const recs of await Promise.all(batch)) { if (recs === null) continue; add(recs); if (recs.length < PER) end = true; }
    }
    partial = !end;
  }
  return { mods: [...out.values()].map(mapRec), partial };
});

// ---------- Config, juego, biblioteca, perfiles
h('app:version', () => app.getVersion());
h('cfg:get', () => cfg());
h('cfg:set', c => { const old = cfg().loadMode; setCfg(c); if (c.loadMode && c.loadMode !== old && state().active.length) { try { syncMods(); } catch (e) { setCfg({ loadMode: old }); throw e; } } return cfg(); });
h('game:detect', () => detectGame());
h('game:browse', async () => { const r = await dialog.showOpenDialog({ properties: ['openDirectory'] }); return r.canceled ? '' : r.filePaths[0]; });
h('game:state', () => ({ running: isGameRunning() }));
h('game:kill', async () => {
  for (const n of ['GGST-Win64-Shipping.exe', 'GUILTY GEAR -STRIVE-.exe', 'GGST.exe']) { try { execFileSync('taskkill', ['/F', '/T', '/IM', n], { stdio: 'pipe', windowsHide: true }); } catch {} }
  if (process.env.GGMM_FAKEGAME) fs.rmSync(process.env.GGMM_FAKEGAME, { force: true });
  await sleep(800); watchTick(); return true;
});
h('play', withMods => {
  if (isGameRunning()) throw new Error('El juego ya está abierto.');
  if (!withMods && modsDir()) { setActiveSet([]); setCfg({ activeProfile: '' }); }
  return shell.openExternal('steam://rungameid/' + APPID);
});
h('lib:list', () => listMods());
h('lib:count', () => { const st = state(), ids = libIds(); return { total: ids.length, active: st.active.length }; });
h('lib:gbids', () => libIds().map(metaOf).map(m => m.gbId).filter(Boolean));
h('lib:toggle', (id, on) => {
  setActive(id, on);
  const left = !!cfg().activeProfile; if (left) setCfg({ activeProfile: '' });
  return { left };
});
h('lib:move', (id, dir) => {
  mutate(s => {
    const act = s.order.filter(x => s.active.includes(x)), i = act.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= act.length) return;
    [act[i], act[j]] = [act[j], act[i]]; let k = 0;
    s.order = s.order.map(x => s.active.includes(x) ? act[k++] : x);
  });
  const left = !!cfg().activeProfile; if (left) setCfg({ activeProfile: '' });
  return { left };
});
h('lib:setKind', (id, kind) => {
  if (!['SKIN', 'STAGE', 'GAMEPLAY', 'GUIS', 'OTHER'].includes(kind)) throw new Error('Categoría no válida.');
  const mp = path.join(F.lib(), id, 'meta.json'), m = readJSON(mp, null); if (m) writeJSON(mp, { ...m, kind });
});
function removeMods(ids) {
  ids.forEach(id => IDX.delete(id)); IDXV++;
  const st = state();
  if (ids.some(id => st.active.includes(id))) mutate(s => { s.active = s.active.filter(x => !ids.includes(x)); });
  for (const id of ids) fs.rmSync(path.join(F.lib(), id), { recursive: true, force: true });
  const p = profiles(); for (const n of Object.keys(p)) p[n] = p[n].filter(x => !ids.includes(x)); saveProfiles(p);
}
h('lib:delete', id => removeMods([id]));
// borra TODAS las versiones instaladas de un mod de GameBanana
h('lib:deleteMod', gbId => { const ids = libIds().filter(id => metaOf(id).gbId === gbId); removeMods(ids); return ids.length; });
// nuevo orden de prioridad de los mods activos (el primero gana)
h('lib:reorder', ids => {
  mutate(s => {
    const act = ids.filter(x => s.active.includes(x)); let k = 0;
    for (const x of s.order) if (s.active.includes(x) && !act.includes(x)) act.push(x);
    s.order = s.order.map(x => s.active.includes(x) ? act[k++] : x);
  });
  const left = !!cfg().activeProfile; if (left) setCfg({ activeProfile: '' });
  return { left };
});
h('lib:import', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Mods', extensions: ['zip', 'rar', '7z', 'pak'] }] });
  if (r.canceled) return 0;
  for (const f of r.filePaths) await addToLibrary(f, path.basename(f, path.extname(f)), '', 'local', null, f);
  return r.filePaths.length;
});

h('prof:list', () => { const m = pmeta(); return { profiles: profiles(), active: cfg().activeProfile, colors: Object.fromEntries(Object.keys(m).filter(k => m[k] && m[k].color).map(k => [k, m[k].color])) }; });
h('prof:create', (name, fromActive) => {
  name = String(name || '').trim(); if (!name) throw new Error('Escribe un nombre para el perfil.');
  const p = profiles(); if (p[name]) throw new Error('Ya existe un perfil con ese nombre.');
  p[name] = fromActive ? listMods(false).filter(m => m.active).sort((a, b) => a.pos - b.pos).map(m => m.id) : []; saveProfiles(p);
});
h('prof:duplicate', name => {
  const p = profiles(); if (!p[name]) throw new Error('Ese perfil no existe.');
  let n = `${name} (Copia)`, i = 2; while (p[n]) n = `${name} (Copia ${i++})`;
  p[n] = [...p[name]]; saveProfiles(p);
  const pm = pmeta(); if (pm[name]) { pm[n] = { ...pm[name] }; savePmeta(pm); }
  return n;
});
h('prof:export', async name => {
  const ids = profiles()[name]; if (!ids) throw new Error('Ese perfil no existe.');
  const mods = ids.map((id, i) => { const m = metaOf(id); if (!m) return null;
    return { priority: i + 1, name: m.name, source: m.source, gbId: m.gbId || null, gbFileId: m.gbFileId || null, gbFileName: m.gbFileName || '', gbVersion: m.gbVersion || '',
      url: m.gbId ? `https://gamebanana.com/mods/${m.gbId}` : '', kind: m.kind || 'OTHER', cat: m.cat || '', files: modFiles(id) }; }).filter(Boolean);
  const r = await dialog.showSaveDialog(win, { title: 'Exportar perfil', defaultPath: name.replace(/[\\/:*?"<>|]/g, '_') + '.json', filters: [{ name: 'Perfil de mods (JSON)', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  writeJSON(r.filePath, { format: 'ggst-mod-manager-profile', version: 1, game: 'Guilty Gear -Strive-', name, color: (pmeta()[name] || {}).color || '', exportedAt: new Date().toISOString(), mods });
  return { path: r.filePath, count: mods.length };
});
h('prof:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar perfil', properties: ['openFile'], filters: [{ name: 'Perfil de mods (JSON)', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  let data; try { data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch { throw new Error('El archivo no es un JSON válido.'); }
  if (!data || data.format !== 'ggst-mod-manager-profile' || !Array.isArray(data.mods)) throw new Error('Ese archivo no es un perfil exportado por Guilty Manager.');
  const metas = libIds().map(metaOf), used = new Set(), installed = [], missing = [];
  for (const e of [...data.mods].sort((a, b) => (a.priority || 0) - (b.priority || 0))) {
    const norm = x => String(x || '').trim().toLowerCase();
    const m = metas.find(x => !used.has(x.id) && e.gbId && x.gbId === e.gbId && (!e.gbFileId || !x.gbFileId || x.gbFileId === e.gbFileId))
      || metas.find(x => !used.has(x.id) && e.gbId && x.gbId === e.gbId)
      || metas.find(x => !used.has(x.id) && !e.gbId && norm(x.name) === norm(e.name));
    if (m) { used.add(m.id); installed.push({ id: m.id, priority: e.priority, name: m.name }); }
    else missing.push({ priority: e.priority, name: e.name, gbId: e.gbId || null, gbFileId: e.gbFileId || null, gbFileName: e.gbFileName || '', url: e.url || '', kind: e.kind || 'OTHER', cat: e.cat || '' });
  }
  const p = profiles(); let base = String(data.name || 'Perfil importado').trim() || 'Perfil importado', n = base, i = 2;
  while (p[n]) n = `${base} (Importado${i > 2 ? ' ' + (i - 1) : ''})`, i++;
  p[n] = installed.map(x => x.id); saveProfiles(p);
  if (/^#[0-9a-fA-F]{6}$/.test(data.color || '')) { const pm = pmeta(); pm[n] = { color: data.color }; savePmeta(pm); }
  return { name: n, installed: installed.map(({ priority, name }) => ({ priority, name })), missing };
});
h('prof:use', name => {
  if (!name) { setCfg({ activeProfile: '' }); return 0; }
  if (!profiles()[name]) throw new Error('Ese perfil no existe.');
  const missing = applyProfile(name); setCfg({ activeProfile: name }); return missing;
});
h('prof:delete', name => { const p = profiles(); delete p[name]; saveProfiles(p); const pm = pmeta(); delete pm[name]; savePmeta(pm); if (cfg().activeProfile === name) setCfg({ activeProfile: '' }); });
h('prof:rename', (name, newName) => {
  newName = String(newName || '').trim(); const p = profiles();
  if (!p[name]) throw new Error('Ese perfil no existe.');
  if (!newName) throw new Error('Escribe un nombre para el perfil.');
  if (newName === name) return name;
  if (p[newName]) throw new Error('Ya existe un perfil con ese nombre.');
  const np = {}; for (const k of Object.keys(p)) np[k === name ? newName : k] = p[k];   // conserva la posición
  saveProfiles(np);
  const pm = pmeta(); if (pm[name]) { pm[newName] = pm[name]; delete pm[name]; savePmeta(pm); }
  if (cfg().activeProfile === name) setCfg({ activeProfile: newName });
  return newName;
});
h('prof:setColor', (name, color) => {
  if (!profiles()[name]) throw new Error('Ese perfil no existe.');
  if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('Color no válido.');
  const pm = pmeta(); pm[name] = { ...(pm[name] || {}), color: color || '' }; savePmeta(pm);
});
// modo organización: añadir mods ya descargados al perfil
h('prof:addMods', (name, ids) => {
  const p = profiles(); if (!p[name]) throw new Error('Ese perfil no existe.');
  const have = new Set(libIds()); p[name] = p[name] || [];
  for (const id of ids) if (have.has(id) && !p[name].includes(id)) p[name].push(id);
  if (cfg().activeProfile === name) { saveProfiles(p); try { applyProfile(name); } catch (e) { p[name] = p[name].filter(x => !ids.includes(x)); saveProfiles(p); throw e; } }
  else saveProfiles(p);
});
h('prof:removeMod', (name, id) => {
  if (cfg().activeProfile === name && state().active.includes(id)) setActive(id, false);   // si el juego está abierto falla antes de guardar
  const p = profiles(); p[name] = (p[name] || []).filter(x => x !== id); saveProfiles(p);
});
h('prof:membership', (id, names) => {
  const p = profiles(), act = cfg().activeProfile, was = !!(act && (p[act] || []).includes(id));
  for (const n of Object.keys(p)) p[n] = p[n].filter(x => x !== id);
  for (const n of names) { p[n] = p[n] || []; p[n].push(id); }
  const now = !!(act && names.includes(act));
  if (act && was !== now) setActive(id, now);   // si falla (juego abierto) no se guarda nada
  saveProfiles(p);
});

// ---------- Vigilante del juego
let lastRunning = null;
function watchTick() {
  if (process.env.GGMM_FAKEGAME || process.platform !== 'win32') { const r = isGameRunning(); if (r !== lastRunning) { lastRunning = r; emit('game:state', { running: r }); } return; }
  execFile('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (e, out) => {
    const r = !e && gameProcessRegex().test(out || '');
    if (r !== lastRunning) { lastRunning = r; emit('game:state', { running: r }); }
  });
}

app.whenReady().then(() => {
  if (!cfg().gamePath) { const g = detectGame(); if (g) setCfg({ gamePath: g }); }
  win = new BrowserWindow({ width: 1320, height: 820, minWidth: 1100, minHeight: 640, backgroundColor: '#0B0B0D', autoHideMenuBar: true, icon: path.join(__dirname, '..', 'assets', 'icon.ico'), title: 'Guilty Manager',
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
  migrateLegacy(); try { repairLibrary(); } catch {} setInterval(watchTick, 2500); setTimeout(watchTick, 1500);
});
app.on('window-all-closed', () => app.quit());
