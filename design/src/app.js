/* Isobath: живой макет. Обычный JS без библиотек, кроме d3-contour и d3-hierarchy. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';
/* h('div.cls', {attrs}, ...children): текст всегда попадает через textContent */
function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div');
  if (cls.length) e.className = cls.join(' ');
  if (t === 'button') e.type = 'button';
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('aria-') && v != null) { e.setAttribute(k, String(v)); continue; }
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
function icon(n, cls) { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i ' + (cls || '')); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICONS[n] || ''; return s; }
const gb = x => (x >= 100 ? Math.round(x).toString() : x.toFixed(1).replace('.', ',')) + ' ГБ';
const n1 = x => (x >= 100 ? Math.round(x).toString() : x.toFixed(1).replace('.', ',').replace(',0', ''));
const Q = new URLSearchParams(location.search);
const EASE = 'cubic-bezier(.2,.7,.2,1)';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const anim = (el, frames, ms, opt) => calm.matches ? { finished: Promise.resolve(), cancel() {} } : el.animate(frames, { duration: ms, easing: EASE, ...opt });
if (Q.has('clean')) document.documentElement.classList.add('clean');

/* ---------- карта глубин из ключа сервера ---------- */
const BANDS = ['#DDE7ED', '#D2DEE6', '#C6D4DD', '#BCCCD7', '#B1C3D0', '#A6B9C8'];
function rng(str) { let a = 2166136261; for (const c of str) a = Math.imul(a ^ c.charCodeAt(0), 16777619); return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const chartCache = {};
function seaPaths(key) {
  if (chartCache[key]) return chartCache[key];
  const r = rng(key), W = 160, H = 100, G = 24, grid = Array.from({ length: G * G }, r), off = r() * 6, tilt = r() * 6.28;
  const at = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), s = t => t * t * t * (t * (t * 6 - 15) + 10), u = s(x - xi), v = s(y - yi), g = (a, b) => grid[((b % G + G) % G) * G + ((a % G + G) % G)]; return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v; };
  const val = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = x / 34 + off, b = y / 30 + off;
    val[y * W + x] = at(a, b) * .62 + at(a * 2.1 + 7, b * 2.1 + 3) * .26 + at(a * 4.3, b * 4.3) * .07 + .16 * ((x / W - .5) * Math.cos(tilt) + (y / H - .5) * Math.sin(tilt));
  }
  const sorted = [...val].sort((p, q) => p - q), qn = p => sorted[Math.floor(p * (sorted.length - 1))];
  const th = [.12, .22, .32, .43, .54, .64, .74, .83, .91, .97].map(qn), sx = 1440 / W, sy = 900 / H;
  const paths = d3.contours().size([W, H]).thresholds(th)(val).map(c => c.coordinates.map(p => p.map(l => 'M' + l.map(q => (q[0] * sx).toFixed(1) + ',' + (q[1] * sy).toFixed(1)).join('L') + 'Z').join('')).join(''));
  const nums = [];
  for (let y = 0; y < 7; y++) for (let x = 0; x < 11; x++) { if (r() < .35) continue; const px = (x + .2 + r() * .6) * 131, py = (y + .2 + r() * .6) * 128, v = val[Math.min(H - 1, Math.floor(py / sy)) * W + Math.min(W - 1, Math.floor(px / sx))]; nums.push([px, py, Math.round(2 + (v - sorted[0]) / (sorted.at(-1) - sorted[0]) * 46)]); }
  return chartCache[key] = { paths, nums };
}
function sea(key, small) {
  const { paths, nums } = seaPaths(key), s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 1440 900'); s.setAttribute('preserveAspectRatio', 'xMidYMid slice'); s.setAttribute('class', 'chart'); s.setAttribute('aria-hidden', 'true');
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', 1440); bg.setAttribute('height', 900); bg.setAttribute('fill', BANDS[0]); s.append(bg);
  paths.forEach((d, i) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', BANDS[Math.min(5, Math.floor((i + 1) / 2))]); if (small) p.style.strokeWidth = 5; s.append(p); });
  if (!small) for (const [x, y, v] of nums) { const t = document.createElementNS(NS, 'text'); t.setAttribute('x', x); t.setAttribute('y', y); t.textContent = v; s.append(t); }
  return s;
}

function seaBitmap(key) {
  const { paths, nums } = seaPaths(key), k = Math.max(1.5, devicePixelRatio), cv = h('canvas', { width: 1440 * k, height: 900 * k, 'aria-hidden': 'true' }), g = cv.getContext('2d'); g.scale(k, k);
  g.fillStyle = BANDS[0]; g.fillRect(0, 0, 1440, 900); g.strokeStyle = 'rgba(23,64,95,.2)'; g.lineWidth = .8;
  paths.forEach((d, i) => { const p = new Path2D(d); g.fillStyle = BANDS[Math.min(5, Math.floor((i + 1) / 2))]; g.fill(p); g.stroke(p); });
  g.font = '400 10px "IBM Plex Mono"'; g.fillStyle = 'rgba(23,64,95,.55)'; for (const [x, y, v] of nums) g.fillText(v, x, y);
  g.getImageData(0, 0, 1, 1); /* рисуем сейчас, а не в первом кадре анимации */ return cv;
}

/* ---------- полоса диска ---------- */
function segbar(d, total, label) {
  const used = Object.values(d).reduce((a, b) => a + b, 0), parts = [...Object.entries(d).filter(([, v]) => v > 0).map(([k, v]) => [CATS[k].name, v, CATS[k].color]), ['Свободно', total - used, 'var(--c-free)']];
  return h('div.seg', { role: 'img', 'aria-label': label || parts.map(p => `${p[0]} ${gb(p[1])}`).join(', ') }, parts.map(([n, v, c]) => h('i', { title: `${n}: ${gb(v)}`, style: { flex: `${v} 0 0`, background: c } })));
}
const legendRow = (names) => h('div.legend', {}, names.map(([n, c, v]) => h('span', {}, h('i', { style: { background: c } }), n, v && h('b.num', {}, v))));

/* ---------- 2. список серверов ---------- */
function renderServers() {
  const list = h('div', {}), inp = h('input.input', { type: 'search', placeholder: 'Поиск по названию или адресу', 'aria-label': 'Поиск серверов', oninput: () => draw(inp.value.trim().toLowerCase()) });
  const draw = q => {
    list.replaceChildren(); let last;
    const hit = SERVERS.filter(s => !q || (s.id + s.note + s.addr).toLowerCase().includes(q));
    if (!hit.length) list.append(h('div.empty', {}, h('h2', {}, `«${q}» не найден`), h('p', {}, 'Проверьте название или адрес. Искать можно по любой их части.')));
    for (const s of hit) {
      if (s.group !== last) list.append(h('h2.grp', {}, last = s.group));
      const used = Object.values(s.d).reduce((a, b) => a + b, 0), free = s.total - used, tight = free / s.total < .12;
      const state = s.on === 'ok' ? [h('div.state', {}, h('i.st'), 'На связи'), h('small.num', {}, `Ответ за ${s.ping} мс`)]
        : s.on === 'off' ? [h('div.state', {}, h('i.st.off'), s.since), h('small', {}, s.last)]
        : [h('div.state.hot', {}, h('i.st.lost'), 'Связь потеряна'), h('small.num', { 'data-count': 8 }, 'Новая попытка через 8 с')];
      list.append(h('button.srow.srv-grid' + (s.on === 'ok' ? '' : '.old'), { 'data-id': s.id, onclick: e => openServer(s, e.currentTarget) },
        h('span.thumb', {}, sea(s.key, true)),
        h('span', {}, h('strong', {}, s.id), h('span.muted', {}, s.note), h('br'), h('span.mono.muted', {}, s.addr)),
        h('span', {}, state),
        h('span.r.big.num' + (s.cpu > 85 ? '.hot' : ''), {}, s.cpu + ' %'), h('span.r.big.num', {}, s.mem + ' %'),
        h('span', {}, h('span.dline.num', {}, h('span', {}, 'Занято ', h('b', {}, n1(used)), ` из ${s.total} ГБ`), h('span' + (tight ? '.hot' : ''), {}, tight ? `Мало места: ${gb(free)}` : `Свободно ${gb(free)}`)), segbar(s.d, s.total))));
    }
  };
  draw('');
  const cats = ['system', 'docker', 'data', 'logs', 'home'].map(k => [CATS[k].name, CATS[k].color]);
  $('.servers').append(h('div.sheet', {}, h('header', {}, h('h1', {}, 'Серверы'), h('div.search', {}, icon('search'), inp), h('button.btn.primary', { onclick: () => show('add') }, icon('plus'), 'Добавить сервер')),
    h('div.srv-head.srv-grid', {}, h('span'), h('span', {}, 'Сервер'), h('span', {}, 'Состояние'), h('span.r', {}, 'Процессор'), h('span.r', {}, 'Память'), legendRow([...cats, ['Свободно', 'var(--c-free)']])), list));
}
/* карта сервера из списка разворачивается в его рабочий стол */
async function openServer(s, from) {
  if (s.id !== 'web-01') return;
  const t = $('.thumb', from).getBoundingClientRect(); show('desk');
  const box = $('.sea').getBoundingClientRect(), wins = $$('.win:not([hidden])', $('.area'));
  anim($('.sea'), [{ transformOrigin: '0 0', transform: `translate(${t.x - box.x}px,${t.y - box.y}px) scale(${t.width / box.width},${t.height / box.height})` }, { transformOrigin: '0 0', transform: 'none' }], 240);
  wins.forEach((w, i) => anim(w, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 200, { delay: 140 + i * 30, fill: 'backwards' }));
}

/* ---------- 1. рабочий стол и окна ---------- */
const WINS = { explorer: ['folder-tree', 'Проводник'], term: ['terminal', 'PowerShell'], load: ['activity', 'Нагрузка'], disk: ['layout-dashboard', 'Карта диска'] };
const W = {}; let z = 10;
function homeRects() {
  const a = $('.area'), cw = a.clientWidth, ch = a.clientHeight, m = 24, g = 16, lw = Math.round((cw - 2 * m - g) * .585), rw = cw - 2 * m - g - lw, eh = Math.round((ch - 2 * m - g) * .56), dh = Math.round((ch - 2 * m - g) * .53);
  return { explorer: [m, m, lw, eh], term: [m, m + eh + g, lw, ch - 2 * m - g - eh], disk: [m + lw + g, m, rw, dh], load: [m + lw + g, m + dh + g, rw, ch - 2 * m - g - dh] };
}
function place(id, r) { const e = W[id].el; W[id].r = r; Object.assign(e.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' }); W[id].resize?.(); }
function focusWin(id) { for (const k in W) W[k].el.classList.toggle('active', k === id); if (id) W[id].el.style.zIndex = ++z; dockState(); }
function dockState() { for (const k in W) { const b = W[k].btn, open = !W[k].closed, min = open && W[k].el.hidden; b.classList.toggle('open', open); b.classList.toggle('min', min); b.classList.toggle('front', W[k].el.classList.contains('active') && !W[k].el.hidden); b.setAttribute('aria-pressed', !W[k].el.hidden); } }
const fromTo = (a, b) => `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.width / b.width},${a.height / b.height})`;
function openWin(id) {
  const w = W[id]; if (!w.el.hidden) return focusWin(id);
  w.closed = false; w.el.hidden = false; w.resize?.(); focusWin(id);
  anim(w.el, [{ transform: fromTo(w.btn.getBoundingClientRect(), w.el.getBoundingClientRect()), opacity: 0 }, { opacity: 1, offset: .5 }, { transform: 'none', opacity: 1 }], 220);
}
async function hideWin(id, close) {
  const w = W[id]; if (w.el.hidden) return; w.closed = close;
  const to = close ? 'scale(.97)' : fromTo(w.btn.getBoundingClientRect(), w.el.getBoundingClientRect());
  await anim(w.el, [{ transform: 'none', opacity: 1 }, { opacity: close ? 0 : 1, offset: .5 }, { transform: to, opacity: 0 }], close ? 120 : 180).finished;
  w.el.hidden = true; w.el.classList.remove('active');
  const top = Object.keys(W).filter(k => !W[k].el.hidden).sort((a, b) => W[b].el.style.zIndex - W[a].el.style.zIndex)[0]; focusWin(top);
}
function moveTo(id, r) { const e = W[id].el, a = e.getBoundingClientRect(); place(id, r); const b = e.getBoundingClientRect(); if (a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height) anim(e, [{ transform: fromTo(a, b) }, { transform: 'none' }], 220); }
function toggleMax(id) { const w = W[id], a = $('.area'); if (w.max) { moveTo(id, w.max); w.max = null; } else { w.max = w.r; moveTo(id, [8, 8, a.clientWidth - 16, a.clientHeight - 16]); } focusWin(id); }
function arrange() { const r = homeRects(); for (const k in W) { W[k].max = null; if (W[k].el.hidden) { place(k, r[k]); openWin(k); } else moveTo(k, r[k]); } focusWin('explorer'); }
function makeWin(id, body, tabs) {
  const [ic, name] = WINS[id];
  const bar = h('div.bar', { tabindex: 0, 'aria-label': `Окно «${name}». Стрелки двигают, Shift и стрелки меняют размер`, ondblclick: e => e.target.closest('button') || toggleMax(id) }, icon(ic), h('span.name', {}, name), tabs, h('span.grow'),
    h('button.icon-btn', { title: 'Свернуть', 'aria-label': 'Свернуть', onclick: () => hideWin(id) }, icon('minus')), h('button.icon-btn', { title: 'Во весь стол', 'aria-label': 'Развернуть', onclick: () => toggleMax(id) }, icon('square')), h('button.icon-btn', { title: 'Закрыть', 'aria-label': 'Закрыть', onclick: () => hideWin(id, true) }, icon('x')));
  const grip = h('div.grip'), el = h('section.win' + (id === 'term' ? '.term' : ''), { 'aria-label': name, onpointerdown: () => focusWin(id) }, bar, h('div.body', {}, body), grip);
  const drag = (node, f) => node.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || e.button) return; const s = [...W[id].r], x = e.clientX, y = e.clientY; node.setPointerCapture(e.pointerId);
    const mv = ev => { W[id].max = null; place(id, f(s, ev.clientX - x, ev.clientY - y)); }; node.addEventListener('pointermove', mv); node.addEventListener('pointerup', () => node.removeEventListener('pointermove', mv), { once: true });
  });
  const size = (s, x, y) => [s[0], s[1], Math.max(360, s[2] + x), Math.max(200, s[3] + y)];
  const move = (s, x, y) => [s[0] + x, Math.max(0, s[1] + y), s[2], s[3]];
  drag(bar, move); drag(grip, size);
  bar.addEventListener('keydown', e => { const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; if (d && e.target === bar) { e.preventDefault(); place(id, (e.shiftKey ? size : move)(W[id].r, ...d)); } });
  const btn = h('button.berth', { title: `${name}, Ctrl+${Object.keys(WINS).indexOf(id) + 1}`, onclick: () => W[id].el.hidden ? openWin(id) : W[id].el.classList.contains('active') ? hideWin(id) : focusWin(id) }, icon(ic), name);
  W[id] = { el, btn }; $('.area').append(el); $('.berths').append(btn);
}

/* ---------- 3. проводник ---------- */
const EX = { path: '/var/www/shop', file: null, open: new Set(['/', '/var', '/var/www', '/var/www/shop']), shown: new Set() };
const nodeAt = p => p.split('/').filter(Boolean).reduce((n, s) => n && n.kids.find(k => k.name === s), TREE);
const join = (p, n) => (p === '/' ? '' : p) + '/' + n;
function treeRow(node, path, depth) {
  const isOpen = EX.open.has(path), has = node.kids.length > 0;
  const row = h('button.row', { 'aria-current': EX.path === path, 'aria-expanded': has ? isOpen : null, style: { paddingInlineStart: 4 + depth * 16 + 'px' }, onclick: e => { if (has && (e.target.closest('.twist') || EX.path === path)) toggleTree(path, wrap, node, depth); else go(path); } },
    h('span.twist', {}, has ? icon('chevron-right') : ''), icon(node.lock ? 'lock' : isOpen && has ? 'folder-open' : 'folder'), h('span.ellipsis', {}, node.name), HINTS[path] && h('span.hint.ellipsis', {}, HINTS[path]));
  const wrap = h('div', {}, row); if (isOpen && has) wrap.append(kidsOf(node, path, depth)); return wrap;
}
const kidsOf = (node, path, depth) => h('div.kids', {}, node.kids.map(k => treeRow(k, join(path, k.name), depth + 1)));
function toggleTree(path, wrap, node, depth) {
  const row = wrap.firstChild, all = $$('.row', $('.tree')), before = new Map(all.map(r => [r, r.getBoundingClientRect().y]));
  if (EX.open.has(path)) { EX.open.delete(path); wrap.lastChild.remove(); row.setAttribute('aria-expanded', false); }
  else { EX.open.add(path); const k = kidsOf(node, path, depth); wrap.append(k); row.setAttribute('aria-expanded', true); $$('.row', k).forEach(r => anim(r, [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], 180)); }
  /* соседние строки съезжают с прежнего места, высота не анимируется */
  for (const [r, y] of before) if (r.isConnected) { const d = y - r.getBoundingClientRect().y; if (d) anim(r, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], 180); }
}
function go(path, file) { EX.path = path; EX.file = file || null; let p = ''; for (const s of path.split('/').filter(Boolean).slice(0, -1)) EX.open.add(p += '/' + s); drawExplorer(); }
function explorer() { return [h('div.exp-tools'), h('div.exp', {}, h('nav.side', { 'aria-label': 'Папки' }), h('div.main')), h('div.moves', { hidden: true })]; }
function drawExplorer() {
  const root = W.explorer.el, parts = EX.path.split('/').filter(Boolean), up = parts.length ? '/' + parts.slice(0, -1).join('/') : null;
  $('.exp-tools', root).replaceChildren(
    h('button.icon-btn', { title: 'Назад', 'aria-label': 'Назад', onclick: () => EX.file ? go(EX.path) : up && go(up) }, icon('arrow-left')), h('button.icon-btn', { title: 'На уровень выше', 'aria-label': 'На уровень выше', disabled: !up, onclick: () => go(up) }, icon('arrow-up')),
    h('div.crumbs', {}, h('button', { onclick: () => go('/') }, '/'), parts.flatMap((s, i) => [i ? h('i', {}, '/') : null, h('button', { onclick: () => go('/' + parts.slice(0, i + 1).join('/')) }, s)]), EX.file && [h('i', {}, '/'), h('button', {}, EX.file)]),
    h('button.btn.small.quiet', { onclick: () => { openWin('term'); termTab('srv'); } }, icon('terminal'), 'Терминал здесь'), h('button.btn.small.quiet', {}, icon('upload'), 'Загрузить'));
  const st = $('.side', root).scrollTop;
  $('.side', root).replaceChildren(h('h3', {}, 'Быстрые места'), ...PLACES.map(([i, n, p]) => h('button.row', { title: p, onclick: () => go(p) }, icon(i), n)), h('h3', {}, 'Все папки'), h('div.tree', {}, treeRow(TREE, '/', 0)));
  $('.side', root).scrollTop = st;
  $('.main', root).replaceChildren(...(EX.file ? viewer() : listing()));
}
function listing() {
  const node = nodeAt(EX.path), files = FILES[EX.path] || [];
  if (node?.lock) return [stateLock(EX.path)];
  if (!node || (!node.kids.length && !files.length)) return [h('div.empty', {}, icon('folder-open'), h('h2', {}, 'Папка пустая'), h('p', {}, 'Перетащите сюда файлы с компьютера, чтобы загрузить их на сервер.'), h('div.acts', {}, h('button.btn', {}, icon('upload'), 'Выбрать файлы')))];
  const pick = (e, fn) => { $$('.item', W.explorer.el).forEach(i => i.setAttribute('aria-selected', false)); e.currentTarget.setAttribute('aria-selected', true); if (e.detail === 2 || e.detail === 0) fn(); };
  const row = (ic, name, size, when, own, fn, dir) => h('button.item', { onclick: e => pick(e, fn) }, h('span.nm', {}, icon(ic, dir ? 'dir' : ''), h('span.ellipsis', {}, name)), h('span.num', {}, size), h('span.num.ellipsis', {}, when), h('span.own', {}, own));
  return [NOTES[EX.path] && h('p.note', {}, NOTES[EX.path]), h('div.list', {}, h('div.head', {}, h('span', {}, 'Имя'), h('span', {}, 'Размер'), h('span', {}, 'Изменён'), h('span.own', {}, 'Владелец')),
    node.kids.map(k => row(k.lock ? 'lock' : 'folder', k.name, '', WHEN[k.name] || '8 окт. 12:00', EX.path.startsWith('/var/www/') ? 'deploy' : 'root', () => go(join(EX.path, k.name)), !k.lock)),
    files.map(x => row(x.icon, x.name, x.size, x.when, x.own, () => TEXTS[x.name] ? go(EX.path, x.name) : download(x))))].filter(Boolean);
}
function paint(line, name) {
  const out = []; let m;
  const re = /(#.*$)|("[^"]*")|(^\s*-?\s*[\w.-]+(?=:))|(^\s*[a-z_]+(?=\s))|(\b\d[\d.]*(?:mb)?\b)/g; let i = 0;
  while (/\.(yml|conf)$/.test(name) && (m = re.exec(line))) { out.push(line.slice(i, m.index), h('span.' + (m[1] ? 't-com' : m[2] ? 't-str' : m[3] || m[4] ? 't-key' : 't-num'), {}, m[0])); i = m.index + m[0].length; }
  return [...out, line.slice(i)];
}
function viewer() {
  const x = FILES[EX.path]?.find(q => q.name === EX.file) || f(EX.file, '', ''), env = /^\.env/.test(EX.file), lines = TEXTS[EX.file].split('\n');
  return [h('div.view-head', {}, icon(x.icon), h('strong', {}, x.name), h('span.muted.num', {}, `${x.size}, изменён ${x.when}, владелец ${x.own}`), h('span.grow'), h('button.btn.small', { onclick: () => download(x) }, icon('download'), 'Скачать')),
    env && h('p.note', {}, 'В этом файле пароли и ключи, поэтому значения скрыты.'),
    h('div.code', { tabindex: 0 }, lines.map((l, i) => {
      const m = env && l.match(/^([A-Z_]+)=(.*)$/); if (!m) return h('div', {}, h('span.n', {}, i + 1), h('span' + (env ? '.t-com' : ''), {}, paint(l, EX.file)));
      const open = EX.shown.has(m[1]); return h('div', {}, h('span.n', {}, i + 1), h('span.t-key', {}, m[1]), '=', h('span' + (open ? '' : '.mask'), {}, open ? m[2] : '••••••••••••'), h('button.reveal', { onclick: () => { open ? EX.shown.delete(m[1]) : EX.shown.add(m[1]); drawExplorer(); } }, open ? 'Скрыть' : 'Показать'));
    }))].filter(Boolean);
}
function download(x, start = 0) {
  const box = $('.moves', W.explorer.el), total = x.size.includes('ГБ') ? 1228 : 86, bar = h('i', { style: { transform: `scaleX(${start})` } }), info = h('span.num.muted', {}), row = h('div.move', {}, icon('download'), h('span.ellipsis', {}, x.name), h('span.track', { role: 'progressbar', 'aria-label': 'Скачивание' }, bar), info, h('button.icon-btn', { title: 'Отменить', 'aria-label': 'Отменить скачивание', onclick: () => stop() }, icon('x')));
  box.hidden = false; box.append(row); let done = total * start; const speeds = [18.4, 21.7, 19.2, 16.8, 22.3, 20.1]; let k = 0;
  const stop = () => { clearInterval(t); row.remove(); box.hidden = !box.children.length; };
  const tick = () => { if (NET.lost) { info.textContent = 'Ждёт связи'; return; } const v = speeds[k++ % 6]; const was = done / total; done = Math.min(total, done + v / 2); bar.style.transform = `scaleX(${done / total})`; anim(bar, [{ transform: `scaleX(${was})` }, { transform: `scaleX(${done / total})` }], 240, { easing: 'linear' });
    if (done >= total) { clearInterval(t); info.textContent = 'Сохранён в «Загрузки»'; return; } const left = Math.ceil((total - done) / v); info.textContent = `${Math.round(done).toLocaleString('ru')} из ${total.toLocaleString('ru')} МБ, ${v.toFixed(1).replace('.', ',')} МБ/с, осталось ${left} с`; };
  const t = setInterval(tick, 500); tick();
}

/* ---------- терминал ---------- */
const TERM = {
  srv: [['u', 'deploy@web-01'], ':', ['p', '/var/www/shop'], '$ docker compose ps\n', ['d', 'NAME         IMAGE            STATUS          PORTS\n'], 'shop-web     shop-web:4.12    Up 12 days      0.0.0.0:8080->80/tcp\nshop-db      postgres:17      Up 12 days      5432/tcp\nshop-cache   redis:8          Up 12 days      6379/tcp\n', ['u', 'deploy@web-01'], ':', ['p', '/var/www/shop'], '$ df -h /\n', ['d', 'Filesystem   Size  Used Avail Use% Mounted on\n'], '/dev/vda1    100G   63G   38G  63% /\n', ['u', 'deploy@web-01'], ':', ['p', '/var/www/shop'], '$ '],
  loc: [['d', 'Windows PowerShell\n\n'], 'PS C:\\Users\\user> Get-ChildItem Downloads\n\n', ['d', '    Каталог: C:\\Users\\user\\Downloads\n\nMode         LastWriteTime         Length Name\n----         -------------         ------ ----\n'], '-a----  20.12.2026   09:12     1287651328 backup-2026-12-20.tar.gz\n-a----  19.12.2026   10:44          88064 Прайс «Зима» 2026.xlsx\n\n', 'PS C:\\Users\\user> '],
};
const termTabs = () => [h('button.tt.srv', { role: 'tab', onclick: () => termTab('srv') }, icon('server'), 'web-01'), h('button.tt.loc', { role: 'tab', onclick: () => termTab('loc') }, icon('monitor'), 'Этот компьютер')];
let curTab = 'srv';
function termTab(t) {
  const el = W.term.el, was = curTab; curTab = t; $$('.tt', el).forEach(b => b.setAttribute('aria-selected', b.classList.contains(t)));
  const lost = t === 'srv' && NET.lost;
  $('.where', el).className = 'where ' + (lost ? 'lost' : t);
  $('.where', el).replaceChildren(icon(lost ? 'unplug' : t === 'srv' ? 'server' : 'monitor'), lost ? 'Связь потеряна. Ввод остановлен, прошлые команды не повторятся' : t === 'srv' ? 'Команды выполняются на сервере web-01' : 'Команды выполняются на этом компьютере', h('span.mono', {}, t === 'srv' ? 'bash' : 'PowerShell 5.1'));
  $('.screen', el).replaceChildren(...TERM[t].map(p => typeof p === 'string' ? p : h('span.' + p[0], {}, p[1])), lost ? '' : h('i.caret'));
  if (was !== t) anim($('.screen', el), [{ opacity: 0 }, { opacity: 1 }], 120);
}

/* ---------- нагрузка ---------- */
const LOAD = { cpu: [], mem: [], i: 0 };
{ const r = rng('load'); let c = 16; for (let i = 0; i < 400; i++) { c += (17 - c) * .18 + (r() - .5) * 9 + (r() > .955 ? 26 : 0); LOAD.cpu.push(Math.max(3, Math.min(96, c))); LOAD.mem.push(61.5 + Math.sin(i / 23) * 1.8 + (r() - .5) * .8); } }
const N = 60;
function gauge(id, name, extra) { return h('div.gauge', { 'data-g': id }, h('header', {}, h('span', {}, name), h('span.grow'), h('b.num'), h('span.muted.num', {}, extra)), h('div.plot', {}, h('div.grid', { style: { top: '0' } }, '100 %'), h('div.grid', { style: { top: '50%' } }, '50 %')), h('div.axis', {}, h('span', {}, '2 минуты назад'), h('span', {}, 'сейчас'))); }
const loadBody = () => h('div.load', {}, h('div.gauges', {}, gauge('cpu', 'Процессор', '4 ядра'), gauge('mem', 'Память', 'из 8 ГБ')), h('div.procs', { 'aria-label': 'Что занимает процессор' }, [['postgres', 'база данных магазина', '8,1 %'], ['node', 'сайт магазина', '5,4 %'], ['nginx', 'отдаёт страницы посетителям', '1,2 %']].map(p => h('div', {}, h('span.mono', {}, p[0]), h('span.muted.ellipsis', {}, p[1]), h('span.num', {}, p[2])))));
function drawLoad(step) {
  for (const id of ['cpu', 'mem']) {
    const g = $(`[data-g=${id}]`), plot = $('.plot', g), w = plot.clientWidth, ht = plot.clientHeight; if (!w) return;
    const s = LOAD[id].slice(LOAD.i, LOAD.i + N + 1), dx = w / (N - 1), pts = s.map((v, i) => `${((i - 1) * dx).toFixed(1)},${(ht - v / 100 * ht).toFixed(1)}`);
    let svg = $('svg', plot); if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.innerHTML = '<path class="ar"/><path class="ln"/>'; plot.append(svg); }
    $('.ln', svg).setAttribute('d', 'M' + pts.join('L')); $('.ar', svg).setAttribute('d', `M${pts.join('L')}L${w},${ht}L${-dx},${ht}Z`);
    $('b', g).textContent = id === 'cpu' ? Math.round(s.at(-1)) + ' %' : (s.at(-1) / 100 * 8).toFixed(1).replace('.', ',') + ' ГБ';
    if (step) anim(svg, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], 240);
  }
}
setInterval(() => { if (!NET.lost && !Q.has('still')) { LOAD.i = (LOAD.i + 1) % (400 - N - 1); drawLoad(true); } }, 2000);

/* ---------- 5. карта диска ---------- */
const HATCH = 'repeating-linear-gradient(135deg,#BCCAD4 0 3px,#E4EAEE 3px 6px)';
const DM = { got: new Set(DU_ORDER), sel: '/var/lib/docker/overlay2', at: null, timer: 0 };
const folders = () => DISK.tree.flatMap(c => c.kids.map(k => ({ ...k, cat: c.cat })));
const sum = a => a.reduce((x, y) => x + y, 0);
function diskBody() { return h('div.disk', {}, h('div.disk-main', {}, h('div.disk-line'), h('div.barbox'), h('div.legbox'), h('div.map', { role: 'group', 'aria-label': 'Папки по размеру' })), h('aside.disk-side')); }
function drawDisk(opt = {}) {
  const el = W.disk.el, all = folders(), got = all.filter(x => DM.got.has(x.path)), counted = sum(got.map(x => x.gb)), busy = got.length < all.length, full = W.disk.r[2] >= 900;
  const cat = Object.fromEntries(DISK.tree.map(c => [c.cat, sum(got.filter(x => x.cat === c.cat).map(x => x.gb))])), rest = DISK.used - counted;
  const at = DM.at && all.find(x => x.path === DM.at);
  $('.disk-line', el).replaceChildren(h('div.crumbs', {}, h('button', { onclick: () => at && leave() }, at ? 'Весь диск' : h('b', {}, 'Весь диск')), at && [h('i', {}, '/'), h('b', {}, at.name)], !at && h('span.muted.num', {}, `занято ${n1(DISK.used)} из ${DISK.total} ГБ`)),
    ...(busy ? [h('span.num.muted', { role: 'status' }, `Подсчитано ${n1(counted)} из ${n1(DISK.used)} ГБ`), h('button.btn.small', { onclick: () => { clearInterval(DM.timer); DM.stopped = true; drawDisk(); } }, 'Остановить')] : [h('button.btn.small.quiet', { onclick: () => count() }, icon('refresh-cw'), full ? 'Посчитать заново' : 'Заново')]));
  if (busy && DM.stopped) $('.disk-line .btn', el).replaceWith(h('button.btn.small', { onclick: () => count(true) }, 'Продолжить'));
  const parts = [...['system', 'docker', 'data', 'logs', 'home'].filter(k => cat[k]).map(k => [CATS[k].name, CATS[k].color, cat[k]]), [busy ? 'Ещё не подсчитано' : 'Нет доступа', busy ? HATCH : CATS.unseen.color, rest], ['Свободно', 'var(--c-free)', DISK.total - DISK.used]];
  const old = $$('.seg i', el).map(i => [i.title.split(':')[0], i.getBoundingClientRect()]);
  $('.barbox', el).replaceChildren(h('div.seg', { role: 'img', 'aria-label': parts.map(p => p[0] + ' ' + gb(p[2])).join(', ') }, parts.map(([n, c, v]) => h('i', { title: `${n}: ${gb(v)}`, style: { flex: `${v} 0 0`, background: c } }))));
  if (opt.move) $$('.seg i', el).forEach(i => { const o = old.find(x => x[0] === i.title.split(':')[0])?.[1], b = i.getBoundingClientRect(); if (b.width) anim(i, [{ transform: o ? `translateX(${o.x - b.x}px) scaleX(${o.width / b.width})` : 'scaleX(0)' }, { transform: 'none' }], 240); });
  const lg = legendRow(parts.map(([n, c, v]) => full ? [n, c, gb(v)] : [n.replace('Домашние папки', 'Домашние').replace('Ещё не подсчитано', 'Не подсчитано'), c])); $('.legbox', el).replaceChildren(lg);
  drawMap(got, at, rest, busy, opt); drawSide(got.find(x => x.path === DM.sel), busy);
}
const pen = document.createElement('canvas').getContext('2d');
const wide = (t, font) => { pen.font = font || '500 13px "IBM Plex Sans"'; return pen.measureText(t).width; };
const fits = (t, w, lines) => lines > 1 ? Math.max(...t.split(' ').map(x => wide(x))) <= w && wide(t) <= w * 1.7 : wide(t) <= w;
function inside(x, bw, bh, c) {
  if (!x.kids?.length || bw < 150 || bh < 130) return null;
  const r = d3.hierarchy({ kids: x.kids.map(([n, g]) => ({ n, g })) }, d => d.kids).sum(d => d.g || 0); d3.treemap().size([bw - 12, bh - 54]).paddingInner(2).round(true)(r);
  const tint = c.ink === '#fff' ? 'rgba(255,255,255,.13)' : 'rgba(18,33,46,.08)';
  return h('span.kin', {}, r.leaves().map(k => { const w = k.x1 - k.x0, q = k.y1 - k.y0; return h('i', { style: { left: k.x0 + 'px', top: k.y0 + 'px', width: w + 'px', height: q + 'px', background: tint } }, wide(k.data.n, '400 12px "IBM Plex Sans"') < w - 14 && q > 24 ? k.data.n : ''); }));
}
function drawMap(got, at, rest, busy, opt) {
  const map = $('.map', W.disk.el), w = map.clientWidth, ht = map.clientHeight; if (!w || !ht) return;
  const old = new Map($$('[data-k]', map).map(t => [t.dataset.k, t.getBoundingClientRect()])), base = map.getBoundingClientRect(); map.replaceChildren();
  const data = at ? { kids: (at.kids.length ? at.kids : [[at.name, at.gb]]).map(([n, g]) => ({ path: at.path + '/' + n, name: n, gb: g, cat: at.cat, leaf: true })) }
    : { kids: [...DISK.tree.map(c => ({ cat: c.cat, kids: got.filter(x => x.cat === c.cat) })).filter(c => c.kids.length), ...(busy && rest > .5 ? [{ path: 'rest', name: 'Ещё не подсчитано', gb: rest, cat: 'rest' }] : [])] };
  const root = d3.hierarchy(data, x => x.kids?.map?.(k => Array.isArray(k) ? null : k).filter(Boolean)?.length && !x.path ? x.kids : null).sum(x => x.path ? x.gb : 0);
  d3.treemap().size([w, ht]).paddingInner(n => n.depth ? 2 : 4).round(true)(root);
  for (const n of root.descendants()) {
    const x = n.data, bw = n.x1 - n.x0, bh = n.y1 - n.y0, st = { left: n.x0 + 'px', top: n.y0 + 'px', width: bw + 'px' };
    if (n.children) continue;
    if (!x.path) continue;
    const c = CATS[x.cat], pend = x.path === 'rest', two = bh > 62 && !fits(x.name, bw - 16, 1), showName = bh > 26 && fits(x.name, bw - 16, two ? 2 : 1), showGb = bw > 58 && bh > (showName ? two ? 62 : 44 : 26);
    const fill = h('span.fill', { style: { background: pend ? 'repeating-linear-gradient(135deg,#D3DDE4 0 6px,#E4EAEE 6px 12px)' : x.cat === 'home' ? '#0F8080' : c.color } });
    const lb = h('span.lb', { style: { color: pend ? 'var(--ink)' : c.ink } }, showName && h('span', { style: { display: 'block' } }, x.name), showGb && h('small.num', {}, gb(x.gb)), !pend && !two && inside(x, bw, bh, c));
    const t = h(pend ? 'div.tile' : 'button.tile', { 'data-k': x.path, title: `${x.name}, ${gb(x.gb)}`, 'aria-label': `${x.name}, ${gb(x.gb)}, ${c?.name || ''}`, 'aria-pressed': pend || x.leaf ? null : x.path === DM.sel, style: { ...st, height: bh + 'px' }, onclick: e => { if (pend || x.leaf) return; if (e.detail === 0 && DM.sel === x.path || e.detail === 2) return enter(x); DM.sel = x.path; $$('.tile', map).forEach(q => q.hasAttribute('aria-pressed') && q.setAttribute('aria-pressed', q === t)); drawSide(x); } }, fill, lb);
    map.append(t);
    if (opt.move) { const o = old.get(x.path); if (o) { anim(fill, [{ transform: `translate(${o.x - base.x - n.x0}px,${o.y - base.y - n.y0}px) scale(${o.width / bw},${o.height / bh})` }, { transform: 'none' }], 240); anim(lb, [{ transform: `translate(${o.x - base.x - n.x0}px,${o.y - base.y - n.y0}px)` }, { transform: 'none' }], 240); } else anim(t, [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], 240); }
    if (opt.fade) anim(t, [{ opacity: 0 }, { opacity: 1 }], 140);
  }
}
/* вход в папку: её прямоугольник раскрывается на всю карту */
async function enter(x) {
  const map = $('.map', W.disk.el), t = $(`[data-k="${CSS.escape(x.path)}"]`, map), a = t.getBoundingClientRect(), b = map.getBoundingClientRect(); DM.sel = x.path; DM.at = x.path; DM.from = { x: a.x - b.x, y: a.y - b.y, w: a.width / b.width, h: a.height / b.height };
  const zm = h('div.zoomer', { style: { background: $('.fill', t).style.background } }); map.append(zm); const s = DM.from;
  await anim(zm, [{ transform: `translate(${s.x}px,${s.y}px) scale(${s.w},${s.h})` }, { transform: 'none' }], 230).finished; drawDisk({ fade: true });
}
async function leave() {
  const s = DM.from, x = folders().find(q => q.path === DM.at); DM.at = null; drawDisk(); const map = $('.map', W.disk.el), zm = h('div.zoomer', { style: { background: x.cat === 'home' ? '#0F8080' : CATS[x.cat].color } }); map.append(zm);
  await anim(zm, [{ transform: 'none' }, { transform: `translate(${s.x}px,${s.y}px) scale(${s.w},${s.h})` }], 230).finished; zm.remove();
}
function drawSide(x, busy) {
  const s = $('.disk-side', W.disk.el); if (!x) return s.replaceChildren(h('p.muted', {}, busy ? 'Папки появляются на карте по мере подсчёта. Нажмите на любую, чтобы узнать, что в ней и можно ли её чистить.' : 'Нажмите на папку, чтобы узнать, что в ней и можно ли её чистить.'));
  s.replaceChildren(h('div', {}, h('h2', {}, x.name), h('span.mono.muted', {}, x.path)), h('p', {}, x.what),
    h('dl', {}, h('dt', {}, 'Размер'), h('dd.num', {}, `${gb(x.gb)}, ${Math.round(x.gb / DISK.used * 100)} % занятого`), h('dt', {}, 'Владелец'), h('dd', {}, x.own), h('dt', {}, 'Вид'), h('dd', {}, CATS[x.cat].name)),
    h('div.answer' + (x.can === 'Нет' ? '.no' : ''), {}, h('h3', {}, `Можно ли чистить? ${x.can}`), h('p', {}, x.why)),
    h('div.acts', {}, h('button.btn.primary', { onclick: () => { W.disk.max && toggleMax('disk'); const p = nodeAt(x.path) ? x.path : x.path.split('/').slice(0, -1).join('/'); openWin('explorer'); go(p); } }, 'Открыть папку'), DM.at !== x.path && x.kids?.length > 0 && h('button.btn', { onclick: () => enter(x) }, 'Показать, что внутри')),
    !busy && h('div', {}, h('h3', {}, 'Нет доступа к 3 папкам'), h('p.muted', {}, 'Их размер, около 1,1 ГБ, в карту не вошёл.'), h('ul.nope-list', {}, DISK.hidden.map(([p, w]) => h('li', { title: w }, icon('lock'), h('span.mono', {}, p)))))||'');
}
function count(resume) { clearInterval(DM.timer); DM.stopped = false; DM.at = null; if (!resume) DM.got = new Set(); drawDisk(); DM.timer = setInterval(() => { const nx = DU_ORDER.find(p => !DM.got.has(p)); if (!nx) return clearInterval(DM.timer); if (NET.lost) return; DM.got.add(nx); drawDisk({ move: true }); }, 520); }

/* ---------- связь ---------- */
const NET = { lost: false, t: 0 };
function net() {
  const lost = NET.lost, s = $('.who .state');
  s.replaceChildren(h('i.st' + (lost ? '.lost' : '')), ...(lost ? ['Нет связи, повтор через ', h('span.num', { id: 'left' }, NET.left), ' с'] : ['На связи, ответ за 24 мс']));
  $('.dock').classList.toggle('lost', lost); $('#again').hidden = !lost; $('#tabst').className = 'st' + (lost ? ' lost' : ''); termTab(curTab);
}
function cut() {
  if (NET.lost) return back(); NET.lost = true; NET.left = 8; net(); anim($('#again'), [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], 160);
  clearInterval(NET.t); NET.t = setInterval(() => { if (--NET.left <= 0) back(); else $('#left').textContent = NET.left; }, 1000);
}
function back() { clearInterval(NET.t); NET.lost = false; net(); }

/* ---------- 6. добавление ---------- */
function renderAdd() {
  const KEY = 'uN4xq8Vb0Zc7RkT2mJdYw5HsLfPa9GeXo1iQ3nBtCzE', field = (n, v, hint, mono) => h('label.field', {}, h('span', {}, n), h('input.input' + (mono ? '.mono' : ''), { value: v }), hint && h('small', {}, hint));
  const st = (cls, mark, title, ...b) => h('li.step.' + cls, {}, h('span.dot', {}, mark), h('div', {}, h('h2', {}, title), ...b));
  const steps = h('ol.steps'), draw = n => {
    const done = icon.bind(null, 'check'), key = h('div.key', {}, h('div.pic', {}, sea(KEY)), h('div.in', {}, h('div', {}, h('p.muted', {}, 'Отпечаток SHA256, ключ ED25519'), h('p.fp', {}, 'uN4xq8Vb 0Zc7RkT2 mJdYw5Hs LfPa9GeX o1iQ3nBt CzE')),
      h('p', {}, 'Сравните отпечаток с тем, что прислал хостинг или администратор. Если есть доступ к серверу другим путём, выполните на нём:'), h('div.cmd', {}, 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub', h('button.icon-btn', { title: 'Скопировать', 'aria-label': 'Скопировать команду' }, icon('copy'))),
      h('p.muted', {}, 'Карта нарисована из этого ключа и станет фоном рабочего стола. Если ключ сменится, изменится и она, а приложение остановит подключение.'),
      h('div.acts', {}, h('button.btn.primary', { onclick: () => draw(2) }, 'Отпечаток совпадает'), h('button.btn', { onclick: () => show('servers') }, 'Отменить'))));
    steps.replaceChildren(st('done', done(), 'Сервер отвечает', h('p.muted.num', {}, '24 мс, OpenSSH 9.6')),
      n === 1 ? st('now', '2', 'Это точно ваш сервер?', key) : st('done', done(), 'Ключ сервера подтверждён', h('p.mono.muted', {}, 'SHA256:' + KEY)),
      n === 1 ? st('wait', '3', 'Вход') : n === 2 ? st('now', '3', 'Вхожу как deploy') : st('done', done(), 'Вход выполнен', h('p.muted', {}, 'По ключу, пользователь deploy')),
      n < 4 ? st('wait', '4', 'Права администратора') : st('done', done(), 'Права администратора есть', h('p.muted', {}, 'sudo спросит пароль. Приложение само sudo не запускает.'), h('div.acts', { style: { marginTop: '16px' } }, h('button.btn.primary', { onclick: () => show('servers') }, 'Сохранить и открыть'))));
    if (n > 1) [...steps.children].slice(1, n).forEach(e => anim(e, [{ opacity: .3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 180));
    if (n === 2) setTimeout(() => draw(4), 900);
  };
  draw(1);
  const hint = h('div.field', {}, h('span', {}, 'Файл ключа'), h('div', { style: { display: 'flex', gap: '8px' } }, h('input.input.mono', { value: 'C:\\Users\\user\\.ssh\\id_ed25519', 'aria-label': 'Файл ключа' }), h('button.btn', { style: { height: '36px' } }, 'Выбрать')), h('small', {}, 'Приложение запомнит только путь. Сам ключ останется на месте.'));
  const modes = h('div.choice', { role: 'radiogroup', 'aria-label': 'Способ входа' }, ['По ключу', 'SSH-агент', 'Пароль'].map((n, i) => h('button', { role: 'radio', 'aria-checked': i === 0, onclick: e => $$('button', modes).forEach(b => b.setAttribute('aria-checked', b === e.currentTarget)) }, n)));
  $('.add').append(h('div.add-l', {}, h('h1', {}, 'Новый сервер'),
    h('div.imports', {}, h('p', {}, 'Найдены в ~/.ssh/config'), [['web-01', 'deploy@192.0.2.11'], ['db-01', 'deploy@192.0.2.12'], ['stage', 'deploy@198.51.100.20']].map(([n, a], i) => h('button', { 'aria-pressed': i === 0 }, h('b', { style: { fontWeight: 500 } }, n), h('span.mono.muted', {}, a), i === 0 ? icon('check') : h('span')))),
    field('Название', 'web-01'), h('div.pair', {}, field('Адрес', '192.0.2.11', null, 1), field('Порт', '22', null, 1)), field('Пользователь', 'deploy', null, 1), h('div.field', {}, h('span', {}, 'Вход'), modes), hint,
    h('div.acts', {}, h('button.btn.primary', { onclick: () => draw(1) }, 'Проверить'), h('button.btn', { onclick: () => show('servers') }, 'Отменить'))), h('div.add-r', {}, steps));
}

/* ---------- состояния ---------- */
function stateLock(p) { return h('div.empty', {}, icon('lock'), h('h2', {}, 'Нет прав на эту папку'), h('p', {}, `${p} может читать только администратор. Откройте её в терминале через sudo, приложение подставит команду, но запустите её вы сами.`), h('div.acts', {}, h('button.btn', { onclick: () => { openWin('term'); termTab('srv'); } }, icon('terminal'), 'Подставить команду'))); }
function renderStates() {
  const win = (ic, name, ...b) => h('section.win', {}, h('div.bar', {}, icon(ic), h('span.name', {}, name)), h('div.body', {}, ...b)), msg = (ic, t, p, acts, bad) => h('div.empty' + (bad ? '.bad' : ''), {}, icon(ic), h('h2', {}, t), h('p.num', {}, p), acts && h('div.acts', {}, acts));
  const k1 = 'uN4xq8Vb0Zc7RkT2mJdYw5HsLfPa9GeXo1iQ3nBtCzE', k2 = 'R7vHs0PqLw3XbNe9TcYm2JgKd6ZfUa1VoIr8BxEt5Qs';
  $('.states').append(
    win('folder-tree', 'Загрузка', msg('folder-open', 'Читаю /var/lib/dpkg/info', 'Уже получено 4 180 файлов. Можно открыть другую папку, не дожидаясь конца.', h('button.btn', {}, 'Остановить'))),
    win('folder-tree', 'Пусто', msg('folder', 'Папка пустая', 'Перетащите сюда файлы с компьютера, чтобы загрузить их на сервер.', h('button.btn', {}, icon('upload'), 'Выбрать файлы'))),
    win('folder-tree', 'Нет прав', stateLock('/root')),
    win('folder-tree', 'Ошибка', msg('triangle-alert', 'Файл не загрузился', 'На сервере кончилось место: нужно 86 МБ, свободно 12 МБ. Освободите место и повторите.', [h('button.btn.primary', {}, 'Повторить'), h('button.btn', {}, 'Открыть карту диска')], true)),
    win('activity', 'Нет связи', msg('unplug', 'Нет связи с web-01', 'Сервер перестал отвечать в 15:42. Новая попытка через 6 с. На экране останутся последние данные.', h('button.btn', {}, 'Подключиться сейчас'), true)),
    win('key-round', 'Ключ сервера изменился', h('div.empty.bad', {}, h('h2', {}, 'Подключение остановлено'), h('p', {}, 'Ключ web-01 не тот, что вы подтвердили 14 ноября. Так бывает после переустановки сервера. Но так же выглядит и подмена.'), h('div.twokeys', {}, [['Был', k1], ['Сейчас', k2]].map(([t, k]) => h('div', {}, h('span.thumb', {}, sea(k)), h('b', { style: { fontWeight: 500 } }, t), h('div.mono.muted', {}, 'SHA256:' + k.slice(0, 16) + '…')))), h('div.acts', {}, h('button.btn', {}, 'Сравнить полностью'), h('button.btn.quiet', {}, 'Закрыть')))));
}

/* ---------- сборка ---------- */
const SCREENS = [['desktop', 'Рабочий стол'], ['servers', 'Серверы'], ['explorer', 'Проводник'], ['env', 'Скрытые значения'], ['disk', 'Карта диска'], ['add', 'Добавление'], ['states', 'Состояния']];
function show(v) { $$('.view').forEach(x => x.classList.toggle('on', x.dataset.v === v)); $('.view.desk').inert = v !== 'desk'; $('#t-servers').setAttribute('aria-selected', v === 'servers' || v === 'add'); $('#t-web').setAttribute('aria-selected', v === 'desk' || v === 'states'); if (v === 'desk' && W.disk.r && !$('.tile')) { drawLoad(); drawDisk(); } }
function screen(name) {
  $$('.maket button').forEach(b => b.setAttribute('aria-current', b.dataset.s === name));
  if (['servers', 'add', 'states'].includes(name)) return show(name);
  show('desk'); const r = homeRects(); for (const k in W) { W[k].max = null; W[k].closed = false; W[k].el.hidden = false; place(k, r[k]); }
  DM.at = null; DM.got = new Set(DU_ORDER); clearInterval(DM.timer); EX.file = null; EX.shown.clear(); $('.moves').replaceChildren(); $('.moves').hidden = true; go('/var/www/shop'); focusWin('explorer');
  if (name === 'explorer') { toggleMax('explorer'); go('/var/www/shop', 'docker-compose.yml'); download(FILES['/var/www/shop'][1], .34); }
  if (name === 'env') { toggleMax('explorer'); go('/var/www/shop', '.env'); }
  if (name === 'disk') toggleMax('disk');
  drawDisk(); drawLoad();
}
function boot() {
  $('.maket').append(h('b', {}, 'Макет, данные выдуманы'), ...SCREENS.map(([s, n]) => h('button', { 'data-s': s, onclick: () => { history.replaceState(0, '', '#' + s); screen(s); } }, n)), h('span.grow'), h('button', { onclick: () => { W.disk.r ? show('desk') : screen('desktop'); cut(); } }, 'Оборвать связь'), h('button', { onclick: () => { screen('disk'); $$('.maket button').forEach(b => b.setAttribute('aria-current', b.dataset.s === 'disk')); count(); } }, 'Посчитать диск заново'));
  $('#t-servers').append('Серверы'); $('#t-servers').onclick = () => show('servers'); $('#t-web').append(h('i.st', { id: 'tabst' }), 'web-01'); $('#t-web').onclick = () => W.disk.r ? show('desk') : screen('desktop');
  $('.sys').append(...['minus', 'square', 'x'].map(n => h('span', {}, icon(n))));
  $('.sea').append(seaBitmap(SERVERS[0].key)); $('.who').append(h('span.thumb', {}, sea(SERVERS[0].key, true)), h('div', {}, h('strong', {}, 'web-01'), h('span.state', { role: 'status' })), h('button.btn.small', { id: 'again', hidden: true, onclick: back }, 'Подключиться'));
  makeWin('explorer', explorer()); makeWin('term', [h('div.where'), h('div.screen', { tabindex: 0 })], termTabs()); makeWin('load', loadBody()); makeWin('disk', diskBody());
  W.disk.resize = () => $('.view.desk').classList.contains('on') && drawDisk(); W.load.resize = () => drawLoad();
  $('.dock .end').append(h('span.muted.num', {}, 'На сервере 15:42'), h('button.btn', { onclick: arrange, title: 'Ctrl+0' }, icon('layout-grid'), 'Разложить окна'));
  addEventListener('keydown', e => { if (!e.ctrlKey) return; const id = Object.keys(WINS)[e.key - 1]; if (id) { e.preventDefault(); W[id].btn.click(); } else if (e.key === '0') { e.preventDefault(); arrange(); } });
  renderServers(); renderAdd(); renderStates(); net();
  let cd = 8; setInterval(() => { cd = cd > 1 ? cd - 1 : 8; $$('[data-count]').forEach(e => e.textContent = `Новая попытка через ${cd} с`); }, 1000);
  addEventListener('resize', () => { if ($('.view.desk').classList.contains('on')) { const r = homeRects(), a = $('.area'); for (const k in W) W[k].max ? place(k, [8, 8, a.clientWidth - 16, a.clientHeight - 16]) : place(k, r[k]); } });
  /* стол собран заранее, поэтому открытие сервера только показывает его */
  screen('desktop'); const first = location.hash.slice(1); if (first && first !== 'desktop') screen(first);
}
Promise.all(['400 12px "IBM Plex Sans"', '500 13px "IBM Plex Sans"', '600 13px "IBM Plex Sans"', '400 12px "IBM Plex Mono"', '500 16px "IBM Plex Mono"'].map(x => document.fonts.load(x, 'Жg'))).then(boot);
