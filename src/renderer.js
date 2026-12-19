const $ = s => document.querySelector(s), call = window.api.call;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mb = n => (n / 1048576).toFixed(1);
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(t._t); t._t = setTimeout(() => t.className = '', 4000); }
const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
let MODAL_Y = null;
const showModal = () => { if (MODAL_Y === null) MODAL_Y = document.querySelector('main').scrollTop; $('#modal').hidden = false; };
const openModal = html => { $('#mbox').className = 'box'; $('#mbox').innerHTML = html; showModal(); };
let CHARS = [], CHBY = {};
const charsReady = call('chars:list').then(l => { CHARS = l; CHBY = Object.fromEntries(l.map(c => [c.key, c])); }).catch(() => {});
const charImg = k => (CHBY[k] && CHBY[k].img) || '';
const tagRow = kindHtml => `<div class="tagrow">${kindHtml}</div>`;
const emoji = k => charImg(k) ? `<img class="emoji" src="${charImg(k)}" alt="" title="${esc(CHBY[k].name)}">` : '';
const charBadge = k => charImg(k) ? `<img class="cbadge" src="${charImg(k)}" title="${esc(CHBY[k].name)}" alt="">` : '';
const phFor = (k, extra = '') => `<div class="ph ${extra}"`;
const NAV = [];
const closeModal = () => { $('#modal').hidden = true; $('#mbox').className = 'box'; NAV.length = 0; if (MODAL_Y !== null) { const m = document.querySelector('main'); if (m.scrollTop !== MODAL_Y) m.scrollTop = MODAL_Y; MODAL_Y = null; } };

// ================= Navegación tipo menú de Strive =================
const mainEl = document.querySelector('main');
const SCROLL = {}; let curTab = 'explore';
const tabHint = t => (document.querySelector(`[data-tab="${t}"]`) || {}).dataset.hint || '';
const setHint = t => { $('#hudtext').textContent = t; };
function restoreScroll(y) {
  mainEl.scrollTop = y; if (!y) return; let n = 0;
  const t = () => { if (mainEl.scrollHeight - mainEl.clientHeight >= y - 2) mainEl.scrollTop = y; if (++n < 14 && Math.abs(mainEl.scrollTop - y) > 2) setTimeout(t, 60); };
  setTimeout(t, 40);
}
function goTab(tab) {
  SCROLL[curTab] = mainEl.scrollTop; curTab = tab;   // cada pestaña recuerda dónde ibas
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
  document.querySelectorAll('main section').forEach(s => s.hidden = s.id !== tab);
  $('#wm').textContent = document.querySelector(`[data-tab="${tab}"]`).dataset.wm; setHint(tabHint(tab));
  ({ explore: loadExplore, library: loadLibrary, profiles: loadProfiles, settings: loadSettings })[tab]();
  restoreScroll(SCROLL[tab] || 0);
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => goTab(b.dataset.tab));
const stepTab = d => { const c = ['explore', 'library', 'profiles'], i = c.indexOf(curTab); goTab(i < 0 ? c[0] : c[(i + d + c.length) % c.length]); };
$('#navprev').onclick = () => stepTab(-1); $('#navnext').onclick = () => stepTab(1);
document.addEventListener('mouseover', e => { const t = e.target.closest('[data-hint]'); if (t) setHint(t.dataset.hint); });
document.addEventListener('mouseout', e => { const t = e.target.closest('[data-hint]'); if (t && !t.contains(e.relatedTarget)) setHint(tabHint(curTab)); });
// barra de búsqueda: se oculta al bajar y reaparece en cuanto subes un poco
let lastY = 0;
mainEl.addEventListener('scroll', () => {
  const y = mainEl.scrollTop, d = y - lastY; if (Math.abs(d) < 6) return; lastY = y;
  const tb = mainEl.querySelector('section:not([hidden]) .autohide'); if (!tb) return;
  if (y < 140 || d < 0) tb.classList.remove('hid');
  else if (!tb.contains(document.activeElement)) tb.classList.add('hid');
}, { passive: true });
const setStats = (t, a) => { $('#hudstats').innerHTML = `<span class="hs"><b>${t}</b> MODS</span><span class="hs on"><b>${a}</b> ACTIVOS</span>`; };
async function updateStats() { try { const c = await call('lib:count'); setStats(c.total, c.active); } catch {} }
const fmtN = n => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n); };

// ================= Explorar =================
const PER_PAGE = 50;
const S = { items: [], seen: new Set(), page: 0, loading: false, done: false, order: null, term: '', local: '', cat: null, char: null, clientChar: false, installed: new Set(), chain: 0, gen: 0 };
let FL = { words: '', adultMode: 'blur', installed: false, kinds: [] };
try { Object.assign(FL, JSON.parse(localStorage.getItem('ggmm-filters4') || '{}')); } catch {}
const saveFL = () => { try { localStorage.setItem('ggmm-filters4', JSON.stringify(FL)); } catch {} };
const revealed = new Set();

const isShown = r => {
  if (FL.kinds.length && !FL.kinds.includes(r.kind)) return false;
  if (S.char && r.char && r.char !== S.char.key) return false;
  if (S.char && S.clientChar && r.char !== S.char.key) return false;
  if (FL.adultMode === 'hide' && r.adult) return false;
  if (FL.adultMode === 'only' && !r.adult) return false;
  if (FL.installed && S.installed.has(r.id)) return false;
  const txt = (r.name + ' ' + (r.author || '') + ' ' + r.cat).toLowerCase();
  if (FL.words.split(',').map(w => w.trim().toLowerCase()).filter(Boolean).some(w => txt.includes(w))) return false;
  if (S.local && !r.name.toLowerCase().includes(S.local)) return false;
  return true;
};
const KIND = { SKIN: 'SKIN', STAGE: 'STAGE', GAMEPLAY: 'GAMEPLAY', GUIS: 'GUIs', OTHER: 'OTHER' };
const KINDS = Object.keys(KIND);
function kindTag(k, id, editable) {
  return `<span class="kind k-${k.toLowerCase()} ${editable ? 'edit' : ''}" ${editable ? `data-kind="${id}" title="Clic para cambiar la categoría"` : ''}><i>${KIND[k] || k}</i></span>`;
}
const censoredFor = (adult, gbId) => !!adult && ['blur', 'hide'].includes(FL.adultMode) && !revealed.has(gbId);
const censorBlock = (gbId, thumb, ck) => `<div class="censor" data-reveal="${gbId}">${thumb ? `<img class="cfog" src="${esc(thumb)}" alt="" draggable="false">` : ''}<span class="fog"></span><span class="plus18w"><span class="plus18">+18</span>${charImg(ck) ? `<img class="cplus" src="${charImg(ck)}" alt="">` : ''}</span><small>Clic para ver</small></div>`;
document.addEventListener('click', e => {
  const d = e.target.closest('[data-reveal]'); if (!d) return;
  e.stopPropagation(); revealed.add(Number(d.dataset.reveal));
  renderCards(); if (!$('#library').hidden) loadLibrary(); if (!$('#profiles').hidden) loadProfiles(); if (!$('#modal').hidden && NAV.length) { const b = $('#mbox .ibody'); curView().keepY = b ? b.scrollTop : 0; renderNav(); }
}, true);
// Con 5 o menos mods por fila las tarjetas son grandes: se usa una imagen de más resolución
const fullRes = u => u.replace(/\/(?:100|220)-\d+_([^/]+)$/, '/$1');
const picture = (thumb, hd, cols) => cols <= 5 ? { src: hd || fullRes(thumb), back: thumb } : { src: thumb, back: '' };
const imgAttrs = p => `src="${esc(p.src)}" ${p.back ? `data-back="${esc(p.back)}"` : ''}`;
document.addEventListener('error', e => { const i = e.target; if (i.dataset && i.dataset.back) { i.src = i.dataset.back; delete i.dataset.back; } }, true);
const CARDS = new Map();   // id -> { sig, el }: las tarjetas no se vuelven a crear al filtrar
function renderExpKinds() {
  const cnt = {}; S.items.forEach(x => { cnt[x.kind] = (cnt[x.kind] || 0) + 1; });
  $('#expkinds').innerHTML = KINDS.map(k => `<button class="kchip k-${k.toLowerCase()} ${FL.kinds.includes(k) ? 'on' : ''}" data-k="${k}"><i>${KIND[k]}</i><em>${cnt[k] || 0}</em></button>`).join('') + (FL.kinds.length ? '<button class="kchip clear" data-k="">✕ Todas</button>' : '');
}
$('#expkinds').addEventListener('click', e => {
  const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k;
  FL.kinds = !k ? [] : FL.kinds.includes(k) ? FL.kinds.filter(x => x !== k) : [...FL.kinds, k];
  applyFilters();
});
function cardEl(c) {
  const cens = censoredFor(c.adult, c.id), inst = S.installed.has(c.id), sig = (cens ? 1 : 0) + '' + (inst ? 1 : 0) + (UI.colsE <= 5 ? 1 : 0);
  const old = CARDS.get(c.id); if (old && old.sig === sig) return old.el;
  const el = document.createElement('div'); el.className = 'card' + (inst ? ' has' : '');
  el.innerHTML = `<div class="cimgwrap">${tagRow(kindTag(c.kind || 'OTHER'))}${cens ? censorBlock(c.id, c.thumb, c.char)
      : c.thumb ? `<img class="clk" data-info="${c.id}" loading="lazy" decoding="async" ${imgAttrs(picture(c.thumb, c.hd, UI.colsE))}>` : `${phFor(c.char, 'clk')} data-info="${c.id}"></div>`}</div>
    <div class="cinfo"><b class="cname clk" data-info="${c.id}" title="${esc(c.name)}">${esc(c.name)}</b><span class="cby">por ${esc(c.author || 'Desconocido')}</span>
      <span class="cmeta">${cens ? '' : emoji(c.char)}<span class="st"><span>♥ ${fmtN(c.likes)}</span><span>👁 ${fmtN(c.views)}</span></span></span>
      <span class="cact">${inst ? '<button disabled>🔒 Descargado</button>' : `<button data-id="${c.id}">Descargar</button>`}</span></div>`;
  CARDS.set(c.id, { sig, el }); return el;
}
$('#grid').addEventListener('click', e => {
  const b = e.target.closest('button[data-id]'); if (b) return startInstall(S.items.find(c => c.id == b.dataset.id));
  const i = e.target.closest('[data-info]'); if (i) openInfo(S.items.find(c => c.id == i.dataset.info));
});
function renderCards() {
  const shown = S.items.filter(isShown), grid = $('#grid'), keep = mainEl.scrollTop;
  const els = shown.map(cardEl), wanted = new Set(els);
  for (const n of [...grid.children]) if (!wanted.has(n)) n.remove();
  els.forEach((el, i) => { if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] || null); });
  if (mainEl.scrollTop !== keep) mainEl.scrollTop = keep; renderExpKinds();
  const hidden = S.items.length - shown.length;
  $('#status').textContent = S.loading ? 'Cargando más mods…' : S.done ? `No hay más resultados. ${shown.length} mostrados${hidden ? `, ${hidden} ocultos por filtros` : ''}.` : `${shown.length} mostrados${hidden ? `, ${hidden} ocultos por filtros` : ''}. Sigue bajando para ver más.`;
  if (S.char && S.clientChar) $('#status').textContent = S.done ? (shown.length ? `${shown.length} skin(s) de ${S.char.name} encontradas.` : `No se encontraron skins de ${S.char.name}.`) : `Buscando skins de ${S.char.name} entre todos los mods… (${shown.length} encontradas)`;
  else if (S.char && S.done && !shown.length) $('#status').textContent = `No hay skins de ${S.char.name} en GameBanana.`;
  if (FL.adultMode === 'only' && !(S.char && S.clientChar)) $('#status').textContent = S.done ? `${shown.length} mod(s) +18 encontrados.` : `Buscando mods +18… (${shown.length} encontrados)`;
  if (FL.kinds.length && !(S.char && S.clientChar) && FL.adultMode !== 'only') $('#status').textContent = S.done ? `${shown.length} mod(s) en las categorías elegidas.` : `Buscando en ${FL.kinds.map(k => KIND[k]).join(' + ')}… (${shown.length} encontrados)`;
  $('#more').hidden = S.done || S.loading;
}
const nearBottom = () => { const m = document.querySelector('main'); return m.scrollTop + m.clientHeight > m.scrollHeight - 500; };
function fillScreen() {
  if (S.done || S.loading || $('#explore').hidden) return;
  // buscando un personaje entre todos los mods: seguir solo hasta juntar suficientes resultados
  const need = ((S.char && S.clientChar) || FL.adultMode === 'only' || FL.kinds.length) && S.items.filter(isShown).length < 24;
  if ((nearBottom() || need) && S.chain < (need ? 60 : 12)) { S.chain++; loadMore(); }
}
function applyFilters() { saveFL(); renderCards(); S.chain = 0; fillScreen(); }

async function fetchPage() {
  const cat = S.char && !S.clientChar ? S.char.id : 0, sort = $('#sort').value;
  if (S.term) { const r = await call('gb:search', S.term, S.page + 1); S.page++; return { records: r.records, last: !r.raw || S.page * 30 >= r.total }; }
  if (sort === 'random') {
    if (!S.order) {
      const first = await call('gb:list', 1, 'default', cat);
      const pages = Math.max(1, Math.ceil(first.total / PER_PAGE));
      S.order = Array.from({ length: pages - 1 }, (_, i) => i + 2).sort(() => Math.random() - 0.5);
      first.records.sort(() => Math.random() - 0.5);
      return { records: first.records, last: !S.order.length };
    }
    const r = await call('gb:list', S.order.shift(), 'default', cat); r.records.sort(() => Math.random() - 0.5);
    return { records: r.records, last: !S.order.length };
  }
  // buscando entre todos los mods (personaje sin filtro del servidor, o solo +18): 3 páginas a la vez
  const par = (S.clientChar || FL.adultMode === 'only' || FL.kinds.length) ? 3 : 1, first = S.page + 1; S.page += par;
  const rs = await Promise.all(Array.from({ length: par }, (_, i) => call('gb:list', first + i, sort, cat)));
  return { records: rs.flatMap(x => x.records), last: rs.some(x => !x.raw) || S.page * PER_PAGE >= rs[0].total };
}
async function loadMore() {
  if (S.loading || S.done) return;
  const gen = S.gen; S.loading = true; renderCards();
  try {
    const { records, last } = await fetchPage();
    if (gen !== S.gen) return;   // el usuario cambió de búsqueda o filtro mientras cargaba: se descarta
    if (S.char && !S.clientChar && !S.items.length && !S.term) {
      const known = records.filter(x => x.char);
      if (!records.length || known.some(x => x.char !== S.char.key)) {
        Object.assign(S, { clientChar: true, items: [], seen: new Set(), page: 0, order: null, done: false, loading: false, chain: 0, gen: S.gen + 1 }); CARDS.clear();
        toast(`GameBanana no filtró por categoría; busco las skins de ${S.char.name} entre todos los mods…`);
        return loadMore();
      }
    }
    for (const x of records) if (!S.seen.has(x.id)) { S.seen.add(x.id); S.items.push(x); }
    if (last) S.done = true;
    else if (!S.clientChar && FL.adultMode !== 'only' && !FL.kinds.length && $('#sort').value !== 'random') {   // precarga la página siguiente
      (S.term ? call('gb:search', S.term, S.page + 1) : call('gb:list', S.page + 1, $('#sort').value, S.char ? S.char.id : 0)).catch(() => {});
    }
  } catch (e) {
    if (gen !== S.gen) return;
    if (S.char && !S.clientChar && !S.term) {
      Object.assign(S, { clientChar: true, items: [], seen: new Set(), page: 0, order: null, done: false, loading: false, chain: 0, gen: S.gen + 1 }); CARDS.clear();
      toast(`GameBanana respondió con un error al filtrar (${e.message}); busco las skins de ${S.char.name} entre todos los mods…`);
      return loadMore();
    }
    if (S.term) { toast('La búsqueda de GameBanana falló (' + e.message + '). Filtrando lo ya cargado.', true); S.local = S.term.toLowerCase(); S.term = ''; }
    else toast(e.message, true);
    S.done = true;
  }
  S.loading = false; renderCards(); setTimeout(fillScreen, 60);
}
async function resetExplore() {
  const t = $('#q').value.trim(), useTerm = t.length >= 2;
  Object.assign(S, { items: [], seen: new Set(), page: 0, loading: false, done: false, order: null, chain: 0, gen: S.gen + 1,
    term: useTerm && !S.char ? t : '', local: useTerm && S.char ? t.toLowerCase() : '' });
  CARDS.clear(); $('#grid').replaceChildren();
  loadMore(); refreshInstalled().then(renderCards);    // no se espera la lista de instalados para empezar a cargar
}
async function refreshInstalled() { try { S.installed = new Set(await call('lib:gbids')); } catch {} }
const loadExplore = safe(async () => {
  if (S.items.length || S.loading) { await refreshInstalled(); renderCards(); return; }
  const cfg = await call('cfg:get');
  if (!cfg.gbGameId) await call('gb:resolveGame');
  await charsReady; restoreChar(); await resetExplore();
});
document.querySelector('main').addEventListener('scroll', () => { S.chain = 0; if (nearBottom()) fillScreen(); });
$('#more').onclick = () => { S.chain = 0; loadMore(); };
$('#sort').onchange = resetExplore;
let qTimer;
$('#q').oninput = () => { clearTimeout(qTimer); qTimer = setTimeout(resetExplore, 450); };
$('#q').onkeydown = e => { if (e.key === 'Enter') { clearTimeout(qTimer); resetExplore(); } };

function renderCharSel() {
  $('#charsel').innerHTML = S.char ? `<span class="sel">${S.char.img ? `<img class="selimg" src="${S.char.img}" alt="">` : ''}Solo skins de: ${esc(S.char.name)} <span id="charx" title="Quitar">✕</span></span>` : '<span class="tag">Todos los personajes.</span>';
  $('#charbtn').textContent = S.char ? 'Cambiar personaje' : 'Filtrar personaje';
  const x = $('#charx'); if (x) x.onclick = () => setChar(null);
}
function setChar(c) {
  S.char = c ? { key: c.key, name: c.name, id: c.id, img: c.img } : null; S.clientChar = false;
  try { localStorage.setItem('ggmm-char', JSON.stringify(c ? { key: c.key } : null)); } catch {}
  renderCharSel(); closeModal(); resetExplore();
}
function restoreChar() {
  try { const k = (JSON.parse(localStorage.getItem('ggmm-char') || 'null') || {}).key; if (k && CHBY[k]) S.char = { key: k, name: CHBY[k].name, id: CHBY[k].id, img: CHBY[k].img }; } catch {}
  renderCharSel();
}
async function openCharPicker(current, onPick, hint) {
  await charsReady;
  const list = [...CHARS].sort((a, b) => (a.key === 'varios') - (b.key === 'varios') || a.name.localeCompare(b.name));
  openModal(`<h3>Elige un personaje</h3><span class="tag">${hint}</span>
    <div class="chargrid">${list.map(c => `<button class="charsq ${current && current.key === c.key ? 'on' : ''}" data-k="${c.key}" title="${esc(c.name)}"><span class="sqimg">${c.img ? `<img src="${c.img}" alt="">` : `<em>${c.key === 'varios' ? '★' : esc(c.name[0])}</em>`}</span><b>${esc(c.name)}</b></button>`).join('')}</div>
    <div class="modal-actions"><button id="mall">Mostrar todos</button><button id="mcancel">Cerrar</button></div>`);
  $('#mbox').classList.add('chars');
  $('#mbox').querySelectorAll('.charsq').forEach(b => b.onclick = () => onPick(CHBY[b.dataset.k]));
  $('#mall').onclick = () => onPick(null); $('#mcancel').onclick = closeModal;
}
$('#charbtn').onclick = () => openCharPicker(S.char, c => setChar(c), 'En la tienda verás solo las skins de ese personaje.');
$('#ftoggle').onclick = () => { $('#fpanel').hidden = !$('#fpanel').hidden; };
$('#fwords').value = FL.words; $('#fadult').value = FL.adultMode; $('#finst').checked = FL.installed;
let fwTimer; $('#fwords').oninput = () => { FL.words = $('#fwords').value; clearTimeout(fwTimer); fwTimer = setTimeout(applyFilters, 200); };
$('#fadult').onchange = () => { FL.adultMode = $('#fadult').value; applyFilters(); };
$('#finst').onchange = () => { FL.installed = $('#finst').checked; applyFilters(); };
$('#freset').onclick = () => { FL = { words: '', adultMode: 'blur', installed: false, kinds: [] }; $('#fwords').value = ''; $('#fadult').value = 'blur'; $('#finst').checked = false; $('#q').value = ''; saveFL(); S.char = null; S.clientChar = false; try { localStorage.setItem('ggmm-char', 'null'); } catch {} renderCharSel(); resetExplore(); };

// ---- Descargar: elegir archivos y perfil
const profileOptions = (profs, active) => `
  <div class="proflist">${Object.keys(profs).map(n => `<label class="opt"><input type="checkbox" class="pchk" value="${esc(n)}" ${active === n ? 'checked' : ''}> ${esc(n)} <span class="tag">(${profs[n].length} mods)</span></label>`).join('') || '<span class="tag">Aún no tienes perfiles.</span>'}</div>
  <label class="opt">➕ Perfil nuevo: <input type="text" id="newprof" placeholder="Nombre (opcional)"></label>`;
const fmtFile = f => `${esc(f.name)}${f.desc ? ` <span class="tag">· ${esc(f.desc)}</span>` : ''} <span class="tag">${f.size ? '· ' + mb(f.size) + ' MB' : ''}${f.date ? ' · ' + fmtDate(f.date) : ''}</span>`;
const startInstall = safe(async card => {
  const [files0, pl] = await Promise.all([call('gb:files', card.id, card.model), call('prof:list')]);
  const files = files0.filter(f => !f.external);
  if (!files.length) throw new Error(files0.length ? 'Los archivos de este mod están fuera de GameBanana; ábrelo en "Ver en GameBanana".' : 'Este mod no tiene archivos descargables.');
  openModal(`<h3>${esc(card.name)}</h3>
    ${files.length > 1 ? `<b>Versiones disponibles</b> <span class="tag">marca una o varias</span>
      <div class="selbar"><button id="selall">Marcar todas</button><button id="selnone">Ninguna</button></div>
      <div id="dfiles">${files.map((f, i) => `<label class="opt"><input type="checkbox" data-i="${i}" ${i === 0 ? 'checked' : ''}> <span>${fmtFile(f)}</span></label>`).join('')}</div>` : `<span class="tag">${esc(files[0].name)} ${files[0].size ? '· ' + mb(files[0].size) + ' MB' : ''}</span>`}
    <b>¿En qué perfiles quieres ponerlo?</b> <span class="tag">marca uno o varios · sin marcar = sin perfil</span>${profileOptions(pl.profiles, pl.active)}
    <div class="modal-actions"><button id="mcancel">Cancelar</button><button id="mgo" class="big">Descargar</button></div>`);
  $('#mcancel').onclick = closeModal;
  const picked = () => files.length > 1 ? [...document.querySelectorAll('#dfiles input:checked')].map(c => files[c.dataset.i]) : [files[0]];
  const upd = () => { $('#mgo').textContent = files.length > 1 ? `Descargar (${picked().length})` : 'Descargar'; };
  if (files.length > 1) {
    document.querySelectorAll('#dfiles input').forEach(c => c.onchange = upd);
    $('#selall').onclick = () => { document.querySelectorAll('#dfiles input').forEach(c => c.checked = true); upd(); };
    $('#selnone').onclick = () => { document.querySelectorAll('#dfiles input').forEach(c => c.checked = false); upd(); };
  }
  $('#mgo').onclick = () => {
    const sel = picked(); if (!sel.length) return toast('Marca al menos una versión.', true);
    const profs = [...document.querySelectorAll('.pchk:checked')].map(c => c.value), np = $('#newprof').value.trim();
    if (np && !profs.includes(np)) profs.push(np);
    closeModal();
    sel.forEach(f => doInstall(card, f, profs, files.length > 1));
  };
});
const doInstall = async (card, file, profile, multi, opts = {}) => {
  const id = 'd' + Date.now() + Math.random().toString(36).slice(2, 6);
  const label = multi ? `${card.name} — ${file.name}` : card.name;
  DL.set(id, { id, name: label, phase: 'queued', received: 0, total: file.size || 0 }); renderDl();
  try {
    const res = await call('gb:install', id, label, card.thumb, file, card.id, profile, card.kind || 'OTHER', card.cat || '', { prio: opts.prio, adult: !!card.adult, char: card.char || null });
    if (res === 'external') { DL.delete(id); renderDl(); return toast('Este archivo está alojado fuera de GameBanana: lo abrí en tu navegador.'); }
    S.installed.add(card.id); renderCards(); updateStats(); if (!$('#library').hidden) loadLibrary();
    const pn = [].concat(profile || []).filter(Boolean); toast('✔ ' + label + ' instalado' + (pn.length ? ' en ' + (pn.length > 1 ? 'los perfiles ' : 'el perfil ') + pn.map(x => '"' + x + '"').join(', ') : '') + '.');
  } catch (e) { if (!DL.has(id) || ['queued'].includes(DL.get(id).phase)) { DL.delete(id); renderDl(); } if (!/cancelada/i.test(e.message)) toast(e.message, true); }
};

// ---- Panel de progreso de descargas
const DL = new Map();
window.api.on('dl:progress', d => { const cur = DL.get(d.id) || {}; DL.set(d.id, { ...cur, ...d }); renderDl(); });
let QN = 0;
window.api.on('dl:queue', d => { QN = d.pending; renderDl(); });
function renderDl() {
  const all = [...DL.values()];
  $('#dlpanel').hidden = !all.length;
  const active = all.filter(d => ['download', 'extract', 'retry'].includes(d.phase)).length;
  $('#dltitle').textContent = active ? `DOWNLOADING (${active})` : 'DOWNLOADS';
  $('#dlq').textContent = QN ? `Cola: ${QN} pendiente${QN > 1 ? 's' : ''}` : '';
  $('#dllist').innerHTML = all.map(d => {
    const pct = d.total ? Math.min(100, Math.round(d.received / d.total * 100)) : 0;
    const cls = d.phase === 'done' ? 'ok' : (d.phase === 'error' || d.phase === 'cancelled') ? 'err' : d.phase === 'queued' ? 'queued' : (d.phase === 'extract' || d.phase === 'retry' || !d.total) ? 'ind' : '';
    const txt = { queued: `En cola · posición ${d.pos || '…'}`, retry: `Reintentando (${d.attempt}/${d.max})...`, download: d.total ? `${mb(d.received)} / ${mb(d.total)} MB · ${pct}%` : `${mb(d.received || 0)} MB…`, extract: 'Instalando…', done: '✔ Listo', error: '✖ ' + (d.error || 'Error'), cancelled: 'Cancelada' }[d.phase];
    return `<div class="dl"><div class="t"><b title="${esc(d.name)}">${esc(d.name)}</b>${['download', 'queued', 'retry'].includes(d.phase) ? `<button data-c="${d.id}">Cancelar</button>` : ''}</div>
      <div class="bar2 ${cls}"><i style="width:${cls === 'ok' ? 100 : cls === 'err' ? 100 : pct}%"></i></div><small class="tag">${esc(txt)}</small></div>`;
  }).join('');
  $('#dllist').querySelectorAll('[data-c]').forEach(b => b.onclick = () => call('dl:cancel', b.dataset.c));
}
$('#dlclear').onclick = () => { for (const [k, d] of DL) if (!['download', 'extract', 'queued', 'retry'].includes(d.phase)) DL.delete(k); renderDl(); };
$('#dlmin').onclick = () => $('#dlpanel').classList.toggle('min');

// ================= Informacion del mod / creador =================
const CACHE = { mod: new Map(), posts: new Map(), member: new Map() };
const fmtDate = ts => ts ? new Date(ts * 1000).toLocaleDateString('es') : '';
const num = n => Number(n || 0).toLocaleString('es');
// Limpia el HTML que escriben los usuarios: solo etiquetas simples, sin imagenes ni scripts
function clean(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const OK = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'CODE', 'PRE', 'HR']);
  const walk = node => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += esc(n.textContent); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (['SCRIPT', 'STYLE', 'IFRAME', 'IMG', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON'].includes(t)) continue;
      const inner = walk(n);
      if (t === 'A') { const href = n.getAttribute('href') || ''; out += /^https?:\/\//i.test(href) ? `<a data-ext="${esc(href)}">${inner}</a>` : inner; }
      else if (/^H[1-6]$/.test(t)) out += `<p><b>${inner}</b></p>`;
      else if (t === 'DIV') out += `<p>${inner}</p>`;
      else if (OK.has(t)) { const k = t.toLowerCase(); out += k === 'br' || k === 'hr' ? `<${k}>` : `<${k}>${inner}</${k}>`; }
      else out += inner;
    }
    return out;
  };
  return walk(doc.body);
}
$('#mbox').addEventListener('click', e => {
  const a = e.target.closest('[data-ext]'); if (a) { e.preventDefault(); call('open:url', a.dataset.ext).catch(err => toast(err.message, true)); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#lightbox').hidden) $('#lightbox').hidden = true; else if (!$('#modal').hidden) closeModal(); } });
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal' && $('#mbox').classList.contains('info')) closeModal(); });
$('#lightbox').onclick = () => { $('#lightbox').hidden = true; };

const curView = () => NAV[NAV.length - 1];
function openInfo(card) { NAV.length = 0; NAV.push({ t: 'mod', card }); renderNav(); }
function pushNav(v) { NAV.push(v); renderNav(); }
function backNav() { NAV.pop(); NAV.length ? renderNav() : closeModal(); }
function renderNav() { const v = curView(); v.t === 'mod' ? viewMod(v) : viewCreator(v); }
function head(title, sub, extra = '') {
  $('#mbox').className = 'box info'; showModal();
  return `<div class="ihead"><div><h3>${title}</h3><span class="tag">${sub}</span></div><div class="iact">${extra}${NAV.length > 1 ? '<button id="iback">← Volver</button>' : ''}<button id="iclose">✕ Cerrar</button></div></div>`;
}
function wireHead() { $('#iclose').onclick = closeModal; if ($('#iback')) $('#iback').onclick = backNav; }

async function viewMod(v) {
  const card = v.card;
  $('#mbox').innerHTML = head(esc(card.name), 'Cargando información…') + '<div class="ibody single"><p class="hint">Cargando…</p></div>'; wireHead();
  let m;
  try { m = CACHE.mod.get(card.id) || await call('gb:mod', card.id, card.model); CACHE.mod.set(card.id, m); }
  catch (e) { if (curView() !== v) return; $('#mbox').innerHTML = head(esc(card.name), 'No se pudo cargar') + `<div class="ibody single"><p class="hint">GameBanana no entregó la información (${esc(e.message)}).</p></div>`; wireHead(); return; }
  if (curView() !== v) return;
  const adult = !!(card.adult || m.adult);
  const dl = { id: m.id, model: m.model, name: m.name, kind: m.kind, cat: m.cat, char: card.char || m.char, adult, thumb: card.thumb || (m.images[0] && m.images[0].thumb) || '' };
  const have = S.installed.has(m.id), s = m.submitter;
  $('#mbox').innerHTML = head(esc(m.name),
    `${esc(m.cat)}${m.version ? ' · v' + esc(m.version) : ''}${m.date ? ' · ' + fmtDate(m.date) : ''}`,
    `${have ? '<button disabled>🔒 Ya descargado</button><button id="iver" class="big">⟳ Versiones</button>' : '<button id="idl" class="big">Descargar</button>'}<button data-ext="${esc(m.url)}">Ver en GameBanana</button>`) +
    `<div class="ibody">
      <div class="icol">
        <b class="lbl">Descripción</b>
        <div class="stats"><i>♥ ${num(m.likes)}</i> · 👁 ${num(m.views)}${m.downloads ? ' · ⬇ ' + num(m.downloads) : ''} · 💬 ${num(m.posts)}</div>
        <div class="desc">${clean(m.text) || '<span class="tag">Este mod no tiene descripción.</span>'}</div>
        <b class="lbl">Subido por</b>
        <div class="creator clk" id="icreator">${s.avatar ? `<img src="${esc(s.avatar)}">` : '<div class="ph"></div>'}<div><span class="who">${esc(s.name)}</span><br><span class="tag">Ver perfil y todos sus mods de GGST ›</span></div></div>
        ${m.credits.length ? `<b class="lbl">Créditos</b><div class="desc">${m.credits.map(g => `<p><b>${esc(g.group)}</b>: ${esc(g.authors.join(', '))}</p>`).join('')}</div>` : ''}
      </div>
      <div class="icol">
        <b class="lbl">Imágenes (${m.images.length})</b>
        <div class="imgs">${censoredFor(adult, m.id) ? censorBlock(m.id, (m.images[0] || {}).thumb || card.thumb, card.char || m.char) : m.images.map(i => `<img src="${esc(i.thumb)}" data-full="${esc(i.full)}">`).join('') || '<span class="tag">Sin imágenes.</span>'}</div>
        <b class="lbl">Comentarios</b><div id="cmts"><p class="tag">Cargando comentarios…</p></div>
      </div></div>`;
  wireHead();
  if (v.keepY) $('#mbox .ibody').scrollTop = v.keepY;
  if (m.char && charImg(m.char)) $('#mbox .ihead h3').insertAdjacentHTML('afterbegin', `<img class="hico" src="${charImg(m.char)}" alt="">`);
  if ($('#idl')) $('#idl').onclick = () => startInstall(dl);
  if ($('#iver')) $('#iver').onclick = () => openVersions(m.id, dl);
  $('#icreator').onclick = () => s.id ? pushNav({ t: 'creator', member: s, gameId: m.gameId }) : toast('GameBanana no entregó el perfil del creador.', true);
  $('#mbox').querySelectorAll('.imgs img').forEach(i => i.onclick = () => { $('#lightbox img').src = i.dataset.full; $('#lightbox').hidden = false; });
  try {
    const r = CACHE.posts.get(m.id) || await call('gb:posts', m.id, m.model, 1); CACHE.posts.set(m.id, r);
    if (curView() !== v) return;
    $('#cmts').innerHTML = r.items.length ? r.items.map(c => `<div class="cmt">${c.avatar ? `<img src="${esc(c.avatar)}">` : '<div class="ph"></div>'}<div><span class="who">${esc(c.name)}</span> <span class="tag">${fmtDate(c.date)}</span><div class="txt">${clean(c.text)}</div></div></div>`).join('')
      + (r.total > r.items.length ? `<p class="tag">Mostrando ${r.items.length} de ${r.total}. <a data-ext="${esc(m.url)}">Ver todos en GameBanana</a></p>` : '')
      : '<p class="tag">Aún no hay comentarios.</p>';
  } catch (e) {
    if (curView() === v) $('#cmts').innerHTML = `<p class="tag">No pude cargar los comentarios (${esc(e.message)}). <a data-ext="${esc(m.url)}">Verlos en GameBanana</a></p>`;
  }
}

async function viewCreator(v) {
  const s = v.member, url = s.url || 'https://gamebanana.com/members/' + s.id;
  $('#mbox').innerHTML = head(esc(s.name), 'Creador en GameBanana', `<button id="iopen" class="big">Abrir perfil en GameBanana</button>`) +
    `<div class="ibody single">
      <div class="creator">${s.avatar ? `<img src="${esc(s.avatar)}">` : '<div class="ph"></div>'}<div><span class="who">${esc(s.name)}</span><br><a data-ext="${esc(url)}" class="tag">${esc(url)}</a></div></div>
      <b class="lbl">Mods de Guilty Gear -Strive- por ${esc(s.name)}</b>
      <div id="mmods"><p class="hint">Buscando sus mods… (puede tardar unos segundos)</p></div></div>`;
  wireHead(); $('#iopen').onclick = () => call('open:url', url).catch(e => toast(e.message, true));
  try {
    const key = s.id + ':' + (v.gameId || ''); const r = CACHE.member.get(key) || await call('gb:memberMods', s.id, v.gameId || ''); CACHE.member.set(key, r);
    if (curView() !== v) return;
    $('#mmods').innerHTML = (r.mods.length ? `<div class="mgrid">${r.mods.map(c => `<div class="mini clk" data-mid="${c.id}">${censoredFor(c.adult, c.id) ? censorBlock(c.id, c.thumb, c.char) : c.thumb ? `<img src="${esc(c.thumb)}">` : '<div class="ph"></div>'}<div class="mb"><b>${censoredFor(c.adult, c.id) ? '' : emoji(c.char)}${esc(c.name)}</b><span class="stats">${esc(c.cat)} · <i>♥ ${num(c.likes)}</i>${S.installed.has(c.id) ? ' · 🔒' : ''}</span></div></div>`).join('')}</div>` : '<p class="hint">No encontré mods de este creador para Guilty Gear -Strive-.</p>')
      + `<p class="tag">${r.mods.length} mod(s) encontrados${r.partial ? ' — revisé solo parte del catálogo, puede haber más' : ''}. <a data-ext="https://gamebanana.com/members/submissions/mods/${esc(s.id)}">Ver todos sus mods en GameBanana</a></p>`;
    if (v.keepY) $('#mbox .ibody').scrollTop = v.keepY;
    $('#mmods').querySelectorAll('[data-mid]').forEach(e => e.onclick = () => pushNav({ t: 'mod', card: r.mods.find(c => c.id == e.dataset.mid) }));
  } catch (e) { if (curView() === v) $('#mmods').innerHTML = `<p class="hint">No pude obtener sus mods (${esc(e.message)}). <a data-ext="https://gamebanana.com/members/submissions/mods/${esc(s.id)}">Verlos en GameBanana</a></p>`; }
}

// ================= Descargas (biblioteca) =================
const GAME = { running: false, launching: 0 };
const REASON = { files: n => `Modifican ${n} archivo(s) internos en común`, names: () => 'Tienen un .pak con el mismo nombre', character: () => 'Son dos skins del mismo personaje (posible solapamiento)' };
function libCard(m, N, colors = {}, locked = false) {
  const local = m.source !== 'gamebanana', clk = m.gbId ? 'clk' : '';
  return `<div class="lcard ${m.active ? 'on' : ''} ${m.conflicts.length ? 'bad' : ''}" data-mid="${m.id}" ${m.active && !locked ? 'draggable="true"' : ''}>${tagRow(kindTag(m.kind, m.id, local))}
    ${m.conflicts.length ? `<span class="conf" data-conf="${m.id}" title="Clic para ver el detalle">⚠ CONFLICTO</span>` : ''}
    ${censoredFor(m.adult, m.gbId) ? censorBlock(m.gbId, m.thumb, m.char) : m.thumb ? `<img class="${clk}" ${m.gbId ? `data-linfo="${m.id}"` : ''} loading="lazy" decoding="async" ${imgAttrs(picture(m.thumb, '', UI.colsL))}>` : `${phFor(m.char, clk)} ${m.gbId ? `data-linfo="${m.id}"` : ''}></div>`}
    <div class="lb"><b class="nm ${clk}" ${m.gbId ? `data-linfo="${m.id}"` : ''}>${censoredFor(m.adult, m.gbId) ? '' : emoji(m.char)}${esc(m.name)}</b><span class="tag" title="${esc(m.gbFileName || '')}">${local ? 'Importado' : 'GameBanana'}${m.gbFileName ? ' · ' + esc(m.gbFileName) : m.gbVersion ? ' · v' + esc(m.gbVersion) : ''}</span>
    <div>${m.profiles.map(p => `<span class="ptag" ${colors[p] ? `style="border-left:3px solid ${colors[p]}"` : ''}><i>📁 ${esc(p)}</i></span>`).join('') || '<span class="tag">Sin perfil</span>'}</div>
    ${m.active ? `<div class="prio"><span class="pn">PRIORIDAD #${m.pos}</span><span class="grip" title="Agarra la tarjeta y suéltala donde quieras">⠿ ARRASTRA</span></div>` : ''}
    <div class="lrow"><button data-prof="${m.id}" title="Poner en perfiles">📁</button>${m.gbId ? `<button data-redl="${m.id}" title="Versiones / Redescargar">⟳</button>` : ''}<button data-del="${m.id}" title="Borrar">🗑</button>
    <div class="sw ${m.active ? 'on' : ''}" data-id="${m.id}" title="Activar / desactivar"></div></div></div></div>`;
}
const LF = { q: '', char: null, kinds: new Set() };
function renderLibSel() {
  $('#libcharsel').innerHTML = LF.char ? `<span class="sel">${LF.char.img ? `<img class="selimg" src="${LF.char.img}" alt="">` : ''}${esc(LF.char.name)} <span id="libcharx" title="Quitar">✕</span></span>` : '';
  $('#libchar').textContent = LF.char ? 'Cambiar personaje' : 'Filtrar personaje';
  const x = $('#libcharx'); if (x) x.onclick = () => { LF.char = null; renderLibSel(); renderLibrary(); };
}
$('#libchar').onclick = () => openCharPicker(LF.char, c => { LF.char = c ? { key: c.key, name: c.name, img: c.img } : null; closeModal(); renderLibSel(); renderLibrary(); }, 'En Descargas verás solo tus mods de ese personaje.');
let libTimer; $('#libq').oninput = () => { LF.q = $('#libq').value; clearTimeout(libTimer); libTimer = setTimeout(renderLibrary, 120); };
const libMatch = (m, withKinds = true) => {
  if (LF.char && m.char !== LF.char.key) return false;
  if (withKinds && LF.kinds.size && !LF.kinds.has(m.kind)) return false;
  const words = LF.q.trim().toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return true;
  const hay = [m.name, m.gbFileName, m.cat, (CHBY[m.char] || {}).name, KIND[m.kind], ...m.profiles].filter(Boolean).join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
};
$('#libkinds').addEventListener('click', e => {
  const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k;
  if (!k) LF.kinds.clear(); else LF.kinds.has(k) ? LF.kinds.delete(k) : LF.kinds.add(k);
  renderLibrary();
});
let LIBD = null;
const loadLibrary = safe(async () => { const [mods, pl] = await Promise.all([call('lib:list'), call('prof:list')]); LIBD = { mods, pl }; renderLibrary(); });
function renderLibrary() {
  if (!LIBD) return loadLibrary();
  const { mods, pl } = LIBD; const keepY = mainEl.scrollTop;
  const allAct = mods.filter(m => m.active); setStats(mods.length, allAct.length);
  const conflicts = allAct.filter(m => m.conflicts.length).length;
  const view = mods.filter(libMatch), act = view.filter(m => m.active), off = view.filter(m => !m.active), filtering = !!(LF.q.trim() || LF.char || LF.kinds.size);
  const kc = {}; mods.filter(m => libMatch(m, false)).forEach(m => { kc[m.kind] = (kc[m.kind] || 0) + 1; });
  $('#libkinds').innerHTML = KINDS.map(k => `<button class="kchip k-${k.toLowerCase()} ${LF.kinds.has(k) ? 'on' : ''}" data-k="${k}"><i>${KIND[k]}</i><em>${kc[k] || 0}</em></button>`).join('') + (LF.kinds.size ? '<button class="kchip clear" data-k="">✕ Todas</button>' : '');
  $('#libcount').textContent = filtering ? `${view.length} de ${mods.length} mods` : '';
  $('#library').classList.toggle('locked', GAME.running);
  $('#libNote').innerHTML = (GAME.running ? '<p class="hint">🔒 El juego está abierto: no se puede activar, desactivar ni reordenar mods hasta que lo cierres.</p>' : '')
    + (pl.active ? `<p class="hint">Perfil en uso: <b>${esc(pl.active)}</b>. Si cambias un interruptor o la prioridad, pasarás a "Sin perfil" y tus mods activos quedan como los dejes.</p>` : '<p class="hint">Modo "Sin perfil": los interruptores controlan qué mods se usan en el juego.</p>')
    + (conflicts ? `<p class="hint">⚠ ${conflicts} mod(s) activos tienen conflictos. Gana el que tenga la prioridad #1 más alta (número menor).</p>` : '');
  $('#actHead').textContent = `MODS ACTIVOS (${act.length}${filtering ? ' de ' + allAct.length : ''})`; $('#offHead').textContent = `MODS INACTIVOS (${off.length}${filtering ? ' de ' + (mods.length - allAct.length) : ''})`;
  $('#libActive').innerHTML = act.map(m => libCard(m, act.length, pl.colors, GAME.running)).join('') || `<p class="hint empty">${filtering ? 'Ningún mod activo coincide con tu búsqueda.' : 'No tienes mods activos. Activa uno con su interruptor.'}</p>`;
  $('#libInactive').innerHTML = off.map(m => libCard(m, act.length, pl.colors, true)).join('') || '<p class="hint empty">' + (filtering ? 'Ningún mod inactivo coincide con tu búsqueda.' : mods.length ? 'Todos tus mods están activos.' : 'Aún no tienes mods. Descarga desde Explorar o importa uno.') + '</p>';
  const root = $('#library');
  root.querySelectorAll('[data-linfo]').forEach(e => e.onclick = () => { const m = mods.find(x => x.id === e.dataset.linfo); openInfo({ id: m.gbId, model: 'Mod', name: m.name, thumb: m.thumb, kind: m.kind, cat: m.cat }); });
  root.querySelectorAll('.sw').forEach(s => s.onclick = safe(async () => {
    const r = await call('lib:toggle', s.dataset.id, !s.classList.contains('on'));
    if (r.left) toast('Pasaste a "Sin perfil": ahora controlas los mods a mano.');
    loadLibrary();
  }));
  root.querySelectorAll('[data-redl]').forEach(b => b.onclick = () => { const m = mods.find(x => x.id === b.dataset.redl); openVersions(m.gbId, m); });
  // Prioridad: agarrar y soltar una tarjeta activa donde se quiera
  const grid = $('#libActive'); let dragId = null;
  const clearMarks = () => grid.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  const dropAt = safe(async (targetId, before) => {
    if (!dragId) return; const ids = allAct.map(x => x.id).filter(x => x !== dragId);
    let i = targetId ? ids.indexOf(targetId) : ids.length; if (targetId && !before) i++;
    ids.splice(i, 0, dragId); clearMarks(); dragId = null;
    const res = await call('lib:reorder', ids);
    if (res.left) toast('Pasaste a "Sin perfil": ahora controlas los mods a mano.');
    loadLibrary();
  });
  grid.querySelectorAll('img').forEach(i => { i.draggable = false; });
  grid.querySelectorAll('.lcard[draggable="true"]').forEach(c => {
    c.addEventListener('dragstart', e => { dragId = c.dataset.mid; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); setTimeout(() => c.classList.add('dragging'), 0); });
    c.addEventListener('dragend', () => { dragId = null; clearMarks(); c.classList.remove('dragging'); });
    c.addEventListener('dragover', e => { if (!dragId || dragId === c.dataset.mid) return; e.preventDefault(); const b = c.getBoundingClientRect(); clearMarks(); c.classList.add(e.clientX < b.left + b.width / 2 ? 'drop-before' : 'drop-after'); });
    c.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); const b = c.getBoundingClientRect(); dropAt(c.dataset.mid, e.clientX < b.left + b.width / 2); });
  });
  grid.addEventListener('dragover', e => { if (dragId && e.target === grid) e.preventDefault(); });
  grid.addEventListener('drop', e => { if (dragId && e.target === grid) { e.preventDefault(); dropAt(null, false); } });
  root.querySelectorAll('[data-kind]').forEach(e => e.onclick = safe(async () => { const m = mods.find(x => x.id === e.dataset.kind); await call('lib:setKind', m.id, KINDS[(KINDS.indexOf(m.kind) + 1) % KINDS.length]); loadLibrary(); }));
  root.querySelectorAll('[data-conf]').forEach(e => e.onclick = () => {
    const m = mods.find(x => x.id === e.dataset.conf);
    openModal(`<h3>⚠ Conflicto en "${esc(m.name)}"</h3><span class="tag">Prioridad actual: #${m.pos}. Si dos mods tocan lo mismo, gana el de prioridad más alta (número menor).</span>
      ${m.conflicts.map(c => { const o = mods.find(x => x.id === c.id); const wins = m.pos < o.pos ? m : o;
        return `<div class="opt" style="display:block"><b>${esc(c.name)}</b> <span class="tag">(prioridad #${o.pos})</span><br><span class="tag">${REASON[c.reason](c.count)}.<br>Gana: ${esc(wins.name)}</span></div>`; }).join('')}
      <div class="modal-actions"><button id="mcancel" class="big">Entendido</button></div>`);
    $('#mcancel').onclick = closeModal;
  });
  root.querySelectorAll('[data-del]').forEach(b => b.onclick = safe(async () => { if (confirm('¿Borrar este mod del programa?')) { await call('lib:delete', b.dataset.del); S.installed.clear(); await refreshInstalled(); loadLibrary(); } }));
  root.querySelectorAll('[data-prof]').forEach(b => b.onclick = () => {
    const m = mods.find(x => x.id === b.dataset.prof);
    openModal(`<h3>Perfiles de "${esc(m.name)}"</h3><span class="tag">Marca los perfiles donde quieres que esté este mod.</span>
      ${Object.keys(pl.profiles).map(n => `<label class="opt"><input type="checkbox" class="pc" value="${esc(n)}" ${m.profiles.includes(n) ? 'checked' : ''}> ${esc(n)}</label>`).join('') || '<p class="hint">Aún no hay perfiles.</p>'}
      <label class="opt">➕ Perfil nuevo: <input type="text" id="np" placeholder="Nombre (opcional)"></label>
      <div class="modal-actions"><button id="mcancel">Cancelar</button><button id="mgo" class="big">Guardar</button></div>`);
    $('#mcancel').onclick = closeModal;
    $('#mgo').onclick = safe(async () => {
      const names = [...document.querySelectorAll('.pc:checked')].map(c => c.value), np = $('#np').value.trim();
      if (np) { await call('prof:create', np, false); names.push(np); }
      await call('prof:membership', m.id, names); closeModal(); loadLibrary();
    });
  });
  if (mainEl.scrollTop !== keepY) mainEl.scrollTop = keepY;
}

// ---- Versiones de un mod: descargar varias, volver a bajar una, borrar una o todas
const openVersions = safe(async (gbId, hint = {}) => {
  openModal(`<h3>Versiones</h3><p class="hint">Consultando los archivos de "${esc(hint.name || 'este mod')}" en GameBanana…</p>`); $('#mbox').classList.add('wide');
  const [files0, mods] = await Promise.all([call('gb:files', gbId, 'Mod'), call('lib:list')]);
  const files = files0.filter(f => !f.external), mine = mods.filter(m => m.gbId === gbId);
  const instOf = f => mine.find(m => m.gbFileId === f.id) || mine.find(m => m.gbFileId == null && m.gbFileName === f.name);
  const fileOf = m => files.find(f => f.id === m.gbFileId) || files.find(f => m.gbFileId == null && f.name === m.gbFileName);
  const free = files.filter(f => !instOf(f));
  const base = ((mine[0] && mine[0].name) || hint.name || 'Mod').split(' — ')[0];
  const ref = mine[0] || hint, card = { id: gbId, model: 'Mod', name: base, thumb: ref.thumb || '', kind: ref.kind || 'OTHER', cat: ref.cat || '', char: ref.char || null, adult: !!ref.adult };
  openModal(`<h3>Versiones de «${esc(base)}»</h3><span class="tag">Puedes tener varias versiones a la vez, volver a descargar una o borrar la que quieras.</span>
    <b>Instaladas (${mine.length})</b>
    ${mine.map(m => `<div class="item urow"><div class="n"><b>${esc(m.gbFileName || m.name)}</b> <span class="cur">${m.active ? 'ACTIVA' : 'INACTIVA'}</span><br><span class="tag">${esc(m.name)}${m.gbVersion ? ' · v' + esc(m.gbVersion) : ''}${fileOf(m) && fileOf(m).desc ? ' · ' + esc(fileOf(m).desc) : ''}</span></div>
      ${fileOf(m) ? `<button data-vre="${m.id}">Volver a descargar</button>` : ''}<button data-vdel="${m.id}" title="Borrar solo esta versión">🗑 Borrar</button></div>`).join('') || '<p class="hint">No tienes ninguna versión instalada.</p>'}
    <b>Disponibles en GameBanana (${free.length})</b>
    ${free.length ? `<div class="selbar"><button id="vall">Marcar todas</button><button id="vnone">Ninguna</button></div><div id="vfree">${free.map((f, i) => `<label class="opt"><input type="checkbox" data-i="${i}"> <span>${fmtFile(f)}</span></label>`).join('')}</div>` : '<p class="hint">Ya tienes instaladas todas las versiones disponibles.</p>'}
    <div class="modal-actions"><button id="mcancel">Cerrar</button>${mine.length ? `<button id="vdelall">🗑 Borrar todas (${mine.length})</button>` : ''}${free.length ? '<button id="vget" class="big">Descargar seleccionadas (0)</button>' : ''}</div>`);
  $('#mbox').classList.add('wide'); $('#mcancel').onclick = closeModal;
  const refresh = async () => { S.installed.clear(); await refreshInstalled(); renderCards(); if (!$('#library').hidden) loadLibrary(); };
  const picked = () => [...document.querySelectorAll('#vfree input:checked')].map(c => free[c.dataset.i]);
  const upd = () => { if ($('#vget')) $('#vget').textContent = `Descargar seleccionadas (${picked().length})`; };
  document.querySelectorAll('#vfree input').forEach(c => c.onchange = upd);
  if ($('#vall')) { $('#vall').onclick = () => { document.querySelectorAll('#vfree input').forEach(c => c.checked = true); upd(); }; $('#vnone').onclick = () => { document.querySelectorAll('#vfree input').forEach(c => c.checked = false); upd(); }; }
  if ($('#vget')) $('#vget').onclick = () => { const sel = picked(); if (!sel.length) return toast('Marca al menos una versión.', true); closeModal(); sel.forEach(f => doInstall(card, f, '', true)); };
  document.querySelectorAll('[data-vre]').forEach(b => b.onclick = () => { const m = mine.find(x => x.id === b.dataset.vre); closeModal(); startReplace(m, fileOf(m)); });
  document.querySelectorAll('[data-vdel]').forEach(b => b.onclick = safe(async () => {
    const m = mine.find(x => x.id === b.dataset.vdel);
    if (!confirm(`¿Borrar la versión "${m.gbFileName || m.name}"? Las demás versiones no se tocan.`)) return;
    await call('lib:delete', m.id); await refresh(); toast('Versión borrada.');
    mine.length > 1 ? openVersions(gbId, hint) : closeModal();
  }));
  if ($('#vdelall')) $('#vdelall').onclick = safe(async () => {
    if (!confirm(`¿Borrar TODAS las versiones instaladas de "${base}" (${mine.length})?`)) return;
    const n = await call('lib:deleteMod', gbId); closeModal(); await refresh(); toast(`${n} versión(es) borrada(s).`);
  });
});
async function startReplace(m, f) {
  const id = 'r' + Date.now() + Math.random().toString(36).slice(2, 5);
  DL.set(id, { id, name: 'Redescargando: ' + m.name, phase: 'queued', received: 0, total: f.size || 0 }); renderDl();
  try { await call('gb:redownload', m.id, f, id); toast(`✔ "${m.name}" reemplazado (${f.name}).`); }
  catch (e) { if (!/cancelada/i.test(e.message)) toast(e.message, true); }
  if (!$('#library').hidden) loadLibrary();
}

// ---- Actualizaciones
let UPD = [];
function setUpdBadge() { $('#updn').textContent = UPD.length ? ` (${UPD.length})` : ''; }
function renderUpd(info) {
  const rows = UPD.map(u => `<div class="item urow" data-u="${u.id}">${u.thumb ? `<img src="${esc(u.thumb)}">` : '<div class="ph"></div>'}
    <div class="n"><b>${esc(u.name)}</b><br><span class="tag">${u.curVersion || u.newVersion ? `v${esc(u.curVersion || '?')} → v${esc(u.newVersion || '?')}` : 'Actualizado el ' + fmtDate(u.newDate)}${u.active ? ' · activo' : ''}</span></div>
    <button data-uone="${u.id}" class="big">Actualizar</button></div>`).join('');
  openModal(`<h3>Actualizaciones disponibles</h3><span class="tag">${info.checked} mod(s) de GameBanana revisados${info.failed ? `, ${info.failed} no se pudieron comprobar` : ''}. Se conservan su estado activo, su prioridad y sus perfiles.</span>
    ${rows || '<p class="hint">✔ Todos tus mods de GameBanana están al día.</p>'}
    <div class="modal-actions"><button id="mcancel">Cerrar</button>${UPD.length ? '<button id="uall" class="big">Actualizar todos</button>' : ''}</div>`);
  $('#mbox').classList.add('wide'); $('#mcancel').onclick = closeModal;
  document.querySelectorAll('[data-uone]').forEach(b => b.onclick = () => updateOne(b.dataset.uone));
  if ($('#uall')) $('#uall').onclick = async () => { for (const u of [...UPD]) await updateOne(u.id); };
}
async function updateOne(libId) {
  const u = UPD.find(x => x.id === libId); if (!u) return;
  const btn = document.querySelector(`[data-uone="${libId}"]`); if (btn) { btn.disabled = true; btn.textContent = 'Actualizando…'; }
  const id = 'u' + Date.now() + Math.random().toString(36).slice(2, 5);
  DL.set(id, { id, name: 'Actualizando: ' + u.name, phase: 'download', received: 0, total: 0 }); renderDl();
  try {
    await call('gb:update', libId, id);
    UPD = UPD.filter(x => x.id !== libId); setUpdBadge();
    const row = document.querySelector(`[data-u="${libId}"]`); if (row) row.innerHTML = `<div class="n"><b>${esc(u.name)}</b><br><span class="tag">✔ Actualizado</span></div>`;
    if (!$('#library').hidden) loadLibrary();
  } catch (e) { toast(e.message, true); if (btn) { btn.disabled = false; btn.textContent = 'Reintentar'; } }
}
$('#upd').onclick = safe(async () => {
  openModal('<h3>Buscando actualizaciones…</h3><p class="hint">Comparando tus mods de GameBanana con la versión más reciente. Puede tardar unos segundos.</p>');
  const r = await call('gb:checkUpdates'); UPD = r.outdated; setUpdBadge(); renderUpd(r); loadLibrary();
});

$('#import').onclick = safe(async () => { const n = await call('lib:import'); if (n) { toast(n + ' mod(s) importado(s)'); loadLibrary(); } });

// ================= Perfiles =================
const loadProfiles = safe(async () => {
  const [pl, mods] = await Promise.all([call('prof:list'), call('lib:list')]);
  const name = id => (mods.find(m => m.id === id) || {}).name;
  const row = (title, sub, on, key, extra = '') => `<div class="pcard ${on ? 'on' : ''}" data-k="${esc(key)}"><div class="item"><div class="n">${on ? '<span class="abtn">A</span>' : ''}<b>${title}</b> ${on ? '<span class="badge"><i>EN USO</i></span>' : ''}<br><span class="tag">${sub}</span></div>${extra}
    ${on ? '' : `<button data-use="${esc(key)}" class="big">Usar</button>`}</div></div>`;
  const keepY = mainEl.scrollTop, opened = new Map([...document.querySelectorAll('#plist .pcard')].map(p => [p.dataset.k, p.classList.contains('open')]));
  $('#plist').innerHTML = row('Sin perfil', 'Usas los mods que tengas activados a mano en la sección Descargas.', !pl.active, '')
    + Object.keys(pl.profiles).map(n => {
      const ids = pl.profiles[n].filter(name);
      const col = pl.colors[n] || '';
      return `<div class="pcard ${pl.active === n ? 'on open' : ''}" data-k="${esc(n)}" ${col ? `style="border-left-color:${col}"` : ''}><div class="item"><div class="n">${pl.active === n ? '<span class="abtn">A</span>' : ''}${col ? `<i class="pdot" style="background:${col}"></i>` : ''}<b>${esc(n)}</b> ${pl.active === n ? '<span class="badge"><i>EN USO</i></span>' : ''}<br><span class="tag">${ids.length} mod(s)</span></div>
        <div class="row-actions"><button data-toggle="${esc(n)}">Ver mods</button><button data-gear="${esc(n)}" title="Ajustes del perfil">⚙</button>${pl.active === n ? '' : `<button data-use="${esc(n)}" class="big">Usar</button>`}<button data-del="${esc(n)}">🗑</button></div></div>
        <div class="pmods">${ids.map((id, i) => { const m = mods.find(x => x.id === id); return `<div class="mini"><span class="rank">#${i + 1}</span>${censoredFor(m.adult, m.gbId) ? censorBlock(m.gbId, m.thumb, m.char) : m.thumb ? `<img src="${esc(m.thumb)}">` : '<div class="ph"></div>'}<div class="mb"><b>${censoredFor(m.adult, m.gbId) ? '' : emoji(m.char)}${esc(m.name)}</b><button data-rm="${esc(n)}|${id}">Quitar</button></div></div>`; }).join('') || '<span class="tag">Vacío. Añade mods desde Descargas con el botón 📁.</span>'}</div></div>`;
    }).join('');
  document.querySelectorAll('#plist .pcard').forEach(p => { if (opened.has(p.dataset.k)) p.classList.toggle('open', opened.get(p.dataset.k)); });
  mainEl.scrollTop = keepY;
  $('#plist').querySelectorAll('[data-use]').forEach(b => b.onclick = safe(async () => {
    const miss = await call('prof:use', b.dataset.use);
    toast((b.dataset.use ? 'Perfil activado.' : 'Modo sin perfil.') + (miss ? ` (${miss} mod(s) ya no existen)` : '')); loadProfiles();
  }));
  $('#plist').querySelectorAll('[data-gear]').forEach(b => b.onclick = () => openProfSettings(b.dataset.gear, pl.colors));
  $('#plist').querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => b.closest('.pcard').classList.toggle('open'));
  $('#plist').querySelectorAll('[data-del]').forEach(b => b.onclick = safe(async () => { if (confirm('¿Borrar el perfil? (los mods no se borran)')) { await call('prof:delete', b.dataset.del); loadProfiles(); } }));
  $('#plist').querySelectorAll('[data-rm]').forEach(b => b.onclick = safe(async () => { const [n, id] = b.dataset.rm.split('|'); await call('prof:removeMod', n, id); loadProfiles(); }));
});
// ---- Ajustes de un perfil (engranaje)
const PCOLORS = ['#D91E2A', '#F2B705', '#17A8C9', '#2ECC71', '#9B59B6', '#F08A12', '#E84393', '#ECF0F1'];
function openProfSettings(name, colors = {}) {
  const cur = colors[name] || '';
  openModal(`<h3>⚙ Ajustes del perfil</h3><span class="tag">${esc(name)}</span>
    <b>Nombre</b><div class="row"><input type="text" id="pn" value="${esc(name)}"><button id="pnsave">Guardar nombre</button></div>
    <b>Color</b><div class="swatches">${PCOLORS.map(c => `<button class="sw2 ${c.toLowerCase() === cur.toLowerCase() ? 'on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}<button class="sw2 none ${cur ? '' : 'on'}" data-c="" title="Sin color">✕</button><input type="color" id="pcol" value="${cur || '#D91E2A'}" title="Otro color"></div>
    <b>Acciones</b><div class="row"><button id="pdup">Duplicar perfil</button><button id="pexp">Exportar perfil</button></div>
    <button id="porg" class="big">Organizar mods del perfil</button>
    <div class="modal-actions"><button id="mcancel">Cerrar</button></div>`);
  $('#mcancel').onclick = () => { closeModal(); loadProfiles(); };
  $('#pnsave').onclick = safe(async () => { const n = await call('prof:rename', name, $('#pn').value); toast(n === name ? 'El nombre no cambió.' : `Perfil renombrado a "${n}".`); closeModal(); loadProfiles(); });
  const setColor = safe(async c => { await call('prof:setColor', name, c); colors[name] = c; toast(c ? 'Color cambiado.' : 'Color quitado.'); openProfSettings(name, colors); loadProfiles(); });
  document.querySelectorAll('.sw2').forEach(b => b.onclick = () => setColor(b.dataset.c));
  $('#pcol').onchange = () => setColor($('#pcol').value);
  $('#pdup').onclick = safe(async () => { const n = await call('prof:duplicate', name); toast(`Perfil duplicado: "${n}"`); closeModal(); loadProfiles(); });
  $('#pexp').onclick = safe(async () => { const x = await call('prof:export', name); if (x) toast(`Perfil exportado (${x.count} mods): ${x.path}`); });
  $('#porg').onclick = () => openOrganize(name);
}
// ---- Modo organización: añadir mods ya descargados y quitar mods del perfil
let ORGQ = '';
const openOrganize = safe(async name => {
  const [pl, mods] = await Promise.all([call('prof:list'), call('lib:list')]);
  const ids = pl.profiles[name] || [], inP = ids.map(id => mods.find(m => m.id === id)).filter(Boolean), q = ORGQ.toLowerCase();
  const out = mods.filter(m => !ids.includes(m.id) && (!q || m.name.toLowerCase().includes(q)));
  const thumb = m => censoredFor(m.adult, m.gbId) ? censorBlock(m.gbId, m.thumb, m.char) : m.thumb ? `<img src="${esc(m.thumb)}">` : `${phFor(m.char)}></div>`;
  const row = (m, btn) => `<div class="orgrow"><div class="orgth">${thumb(m)}</div><div class="n"><span class="who">${censoredFor(m.adult, m.gbId) ? '' : emoji(m.char)}${esc(m.name)}</span><br><span class="tag">${esc(m.gbFileName || (m.source === 'gamebanana' ? 'GameBanana' : 'Importado'))}</span></div>${btn}</div>`;
  openModal(`<h3>Organizar «${esc(name)}»</h3><span class="tag">Quita mods del perfil o añade los que ya tienes descargados. Los mods no se borran.${pl.active === name ? ' Este perfil está en uso: los cambios se aplican a tus mods activos.' : ''}</span>
    <div class="org"><div class="orgcol"><b>En el perfil (${inP.length})</b>${inP.map((m, i) => row(m, `<button data-orm="${m.id}">Quitar</button>`).replace('<div class="orgrow">', `<div class="orgrow"><span class="rank" style="position:static;margin-right:6px">#${i + 1}</span>`)).join('') || '<p class="hint">Este perfil está vacío.</p>'}</div>
    <div class="orgcol"><b>Descargados (${out.length})</b><input type="text" id="orgq" placeholder="Buscar en mis mods…" value="${esc(ORGQ)}">${out.map(m => row(m, `<button data-oadd="${m.id}" class="big">Añadir</button>`)).join('') || '<p class="hint">No hay más mods para añadir.</p>'}</div></div>
    <div class="modal-actions"><button id="mcancel" class="big">Listo</button></div>`);
  $('#mbox').classList.add('orgbox');
  $('#mcancel').onclick = () => { ORGQ = ''; closeModal(); loadProfiles(); };
  $('#orgq').oninput = () => { ORGQ = $('#orgq').value; clearTimeout(openOrganize._t); openOrganize._t = setTimeout(async () => { await openOrganize(name); const i = $('#orgq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); };
  document.querySelectorAll('[data-orm]').forEach(b => b.onclick = safe(async () => { await call('prof:removeMod', name, b.dataset.orm); openOrganize(name); }));
  document.querySelectorAll('[data-oadd]').forEach(b => b.onclick = safe(async () => { await call('prof:addMods', name, [b.dataset.oadd]); openOrganize(name); }));
});

async function downloadMissing(name, missing) {
  closeModal(); let n = 0;
  for (const m of missing.filter(x => x.gbId).sort((a, b) => a.priority - b.priority)) {
    try {
      const files = await call('gb:files', m.gbId, 'Mod');
      const f = files.find(x => x.id === m.gbFileId) || files.find(x => x.name === m.gbFileName) || files.find(x => !x.external);
      if (!f || f.external) { toast(`"${m.name}": no tiene archivo descargable.`, true); continue; }
      doInstall({ id: m.gbId, model: 'Mod', name: m.name, thumb: '', kind: m.kind, cat: m.cat }, f, name, false, { prio: m.priority }); n++;
    } catch (e) { toast(`"${m.name}": ${e.message}`, true); }
  }
  if (n) toast(`${n} descarga(s) agregadas a la cola.`);
}
$('#pimport').onclick = safe(async () => {
  const r = await call('prof:import'); if (!r) return;
  const dlable = r.missing.filter(m => m.gbId).length;
  openModal(`<h3>Perfil importado: ${esc(r.name)}</h3><span class="tag">${r.installed.length} ya instalado(s) · ${r.missing.length} falta(n) por descargar</span>
    ${r.installed.length ? `<b>Ya instalados</b>${r.installed.map(i => `<div class="tag">✔ #${i.priority} ${esc(i.name)}</div>`).join('')}` : ''}
    ${r.missing.length ? `<b>Faltan</b>${r.missing.map(m => `<div class="tag">✖ #${m.priority} ${esc(m.name)} ${m.gbId ? `· <a data-ext="${esc(m.url || 'https://gamebanana.com/mods/' + m.gbId)}">GameBanana</a>` : '· mod local: impórtalo tú manualmente'}</div>`).join('')}` : '<p class="hint">✔ Tienes todos los mods de este perfil.</p>'}
    <div class="modal-actions"><button id="mcancel">Cerrar</button>${dlable ? `<button id="mdl" class="big">Descargar faltantes (${dlable})</button>` : ''}</div>`);
  $('#mbox').classList.add('wide'); $('#mcancel').onclick = closeModal;
  if ($('#mdl')) $('#mdl').onclick = () => downloadMissing(r.name, r.missing);
  loadProfiles();
});
const newProf = fromActive => safe(async () => { await call('prof:create', $('#pname').value, fromActive); $('#pname').value = ''; toast('Perfil creado'); loadProfiles(); });
$('#pnew').onclick = newProf(false); $('#pfrom').onclick = newProf(true);

// ================= Ajustes / Jugar =================
const loadSettings = safe(async () => { const c = await call('cfg:get'); $('#gpath').value = c.gamePath; $('#gbid').value = c.gbGameId; $('#loadmode').value = c.loadMode || 'last'; });
$('#gdetect').onclick = safe(async () => { const p = await call('game:detect'); if (!p) throw new Error('No encontré el juego. Usa "Buscar…".'); $('#gpath').value = p; });
$('#gbrowse').onclick = safe(async () => { const p = await call('game:browse'); if (p) $('#gpath').value = p; });
$('#gbfind').onclick = safe(async () => { $('#gbid').value = await call('gb:resolveGame'); });
$('#save').onclick = safe(async () => { await call('cfg:set', { gamePath: $('#gpath').value.trim(), gbGameId: $('#gbid').value.trim(), loadMode: $('#loadmode').value }); toast('Guardado'); });
function renderGame() {
  const live = GAME.running, boot = !live && GAME.launching > Date.now();
  $('#playVanilla').hidden = $('#playMods').hidden = live || boot;
  $('#gamestate').hidden = !(live || boot);
  $('#gsText').textContent = live ? 'JUEGO ABIERTO' : 'ABRIENDO JUEGO…';
  $('#killGame').hidden = !live;
  if (!$('#library').hidden) loadLibrary();
}
window.api.on('game:state', d => { GAME.running = d.running; if (d.running) GAME.launching = 0; renderGame(); });
call('game:state').then(d => { GAME.running = d.running; renderGame(); }).catch(() => {});
const launch = withMods => safe(async () => {
  await call('play', withMods);
  GAME.launching = Date.now() + 60000; renderGame(); setTimeout(renderGame, 60500);
  if (!withMods) toast('Mods desactivados. Abriendo el juego…');
});
$('#playMods').onclick = launch(true); $('#playVanilla').onclick = launch(false);
$('#killGame').onclick = safe(async () => {
  if (!confirm('¿Cerrar Guilty Gear -Strive-? Se perderá lo que no esté guardado.')) return;
  await call('game:kill'); toast('Juego cerrado.');
});

// ================= Apariencia: diseño del sistema y mods por fila =================
const UI = { layout: 'bottom', colsE: 5, colsL: 6 };
try { Object.assign(UI, JSON.parse(localStorage.getItem('ggmm-ui') || '{}')); } catch {}
const FSCALE = { 3: 1.18, 4: 1.1, 5: 1, 6: 0.94, 7: 0.88, 8: 0.82 };
let hdKey = null;
function applyUI() {
  document.body.classList.remove('layout-top', 'layout-side', 'layout-bottom'); document.body.classList.add('layout-' + UI.layout);
  const w = document.querySelector('main').clientWidth - 56, eff = n => Math.max(1, Math.min(n, Math.floor(w / 150))), st = document.documentElement.style;
  st.setProperty('--colsE', eff(UI.colsE)); st.setProperty('--colsL', eff(UI.colsL));
  st.setProperty('--fsE', FSCALE[UI.colsE] || 1); st.setProperty('--fsL', FSCALE[UI.colsL] || 1);
  document.querySelectorAll('.layopt').forEach(b => b.classList.toggle('on', b.dataset.l === UI.layout));
  $('#colsE').value = UI.colsE; $('#colsEv').textContent = UI.colsE; $('#colsL').value = UI.colsL; $('#colsLv').textContent = UI.colsL;
  const key = `${UI.colsE <= 5}|${UI.colsL <= 5}`;
  if (hdKey !== null && key !== hdKey) { if (S.items.length) renderCards(); if (LIBD) renderLibrary(); }
  hdKey = key;
}
const saveUI = () => { try { localStorage.setItem('ggmm-ui', JSON.stringify(UI)); } catch {} applyUI(); };
document.querySelectorAll('.layopt').forEach(b => b.onclick = () => { UI.layout = b.dataset.l; saveUI(); });
$('#colsE').oninput = () => { UI.colsE = +$('#colsE').value; saveUI(); };
$('#colsL').oninput = () => { UI.colsL = +$('#colsL').value; saveUI(); };
let rzT; window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(applyUI, 120); });
applyUI();
setHint(tabHint('explore')); updateStats();

loadExplore();

call('app:version').then(v => { const e = document.getElementById('appver'); if (e) e.textContent = v; }).catch(() => {});
