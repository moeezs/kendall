{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, still.matches ? 0 : ms));
const onView = (el, fn, t = .4) => { const o = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { o.disconnect(); fn(); } }, { threshold: t }); o.observe(el); };

/* ---- hero: Kendall files papers ---- */
const stage = $('#stage'), cab = $('#cab'), face = $('.face', cab), bubble = $('#bubble'), poke = $('#poke'), pause = $('#pause');
const papers = $$('.paper', stage);
let hinted = false, queue = [], busy = false, auto = !still.matches, seen = true;
const say = t => { bubble.textContent = t; bubble.classList.remove('pop'); void bubble.offsetWidth; bubble.classList.add('pop'); };
const look = (x, y) => $$('.eye', cab).forEach(e => { const b = e.getBoundingClientRect(), a = Math.atan2(y - b.top - b.height / 2, x - b.left - b.width / 2); e.firstChild.style.transform = `translate(${Math.cos(a) * 9}px,${Math.sin(a) * 11}px)`; });
const mid = el => { const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
const left = () => papers.filter(p => !p.dataset.done && getComputedStyle(p).display !== 'none');
const label = () => { stage.classList.toggle('done', !left().length); pause.classList.toggle('off', !auto); pause.setAttribute('aria-label', auto ? 'Pause animation' : 'Play animation'); poke.setAttribute('aria-label', left().length ? 'Poke Kendall' : 'Throw the papers back out'); };

async function file(p) {
  p.dataset.done = '1'; p.classList.add('fly');
  const dr = $(`.dr[data-f="${p.dataset.f}"]`, cab);
  look(...mid(p)); say(p.dataset.say); await wait(420);
  dr.classList.add('open'); look(...mid(dr));
  if (!still.matches) {
    // measure both boxes, then fly the paper to just above the open drawer
    const a = p.getBoundingClientRect(), h = dr.getBoundingClientRect(), s = .46;
    const dx = h.left + h.width / 2 - a.left - a.width / 2, dy = h.top - a.top - a.height / 2;
    const from = getComputedStyle(p).transform, k = parseFloat(getComputedStyle(p).scale) || 1;
    p.style.transformOrigin = '50% 50%';
    const to = (y, sc, r) => `translate(${dx / k}px,${(dy + y) / k}px) rotate(${r}deg) scale(${sc / k})`;
    if (k !== 1) { const b = p.getBoundingClientRect(); p.style.translate = `${a.left + a.width / 2 - b.left - b.width / 2}px ${a.top + a.height / 2 - b.top - b.height / 2}px`; }
    await p.animate([{ transform: from }, { transform: `translate(${dx * .45 / k}px,${(dy * .45 - 90) / k}px) rotate(${dx > 0 ? 18 : -18}deg) scale(1)`, offset: .5 }, { transform: to(-46, s, 0) }], { duration: 760, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'forwards' }).finished;
    p.style.zIndex = 3;
    await p.animate([{ transform: to(-46, s, 0) }, { transform: to(66, s, 0) }], { duration: 260, easing: 'ease-in', fill: 'forwards' }).finished;
  }
  p.classList.add('gone'); dr.classList.remove('open'); face.classList.add('happy');
  await wait(460); face.classList.remove('happy');
}
async function run() {
  if (busy) return; busy = true;
  while (true) {
    const p = queue.shift() || (auto && seen ? left()[0] : null);
    if (!p) break;
    if (!p.dataset.done) { await file(p); label(); if (!left().length) say('Done. Poke me for more.');
      else { await wait(380); if (!hinted && auto && !queue.length && papers.length - left().length === 2) { hinted = true; say('Or drag me one.'); await wait(1300); } } }
  }
  busy = false; label();
}
function mess() {
  papers.forEach((p, i) => { p.getAnimations().forEach(a => a.cancel()); delete p.dataset.done; p.classList.remove('gone', 'fly'); p.style.cssText = p.dataset.home;
    if (!still.matches) p.animate([{ translate: '0 -700px', rotate: '40deg' }, { translate: '0 0', rotate: '0deg' }], { duration: 620, delay: i * 70, easing: 'cubic-bezier(.3,1.3,.5,1)', fill: 'backwards' }); });
  say('Oh, come on.');
}
papers.forEach(p => {
  p.type = 'button'; p.dataset.home = p.getAttribute('style'); p.setAttribute('aria-label', `File ${$('em', p).textContent}`);
  let s = null;
  p.addEventListener('pointerdown', e => { if (p.dataset.done) return; s = { x: e.clientX, y: e.clientY, moved: false, l: p.offsetLeft, t: p.offsetTop }; p.setPointerCapture(e.pointerId); p.classList.add('held'); });
  p.addEventListener('pointermove', e => { if (!s) return; const dx = e.clientX - s.x, dy = e.clientY - s.y; if (Math.hypot(dx, dy) > 6) s.moved = true; if (s.moved && !p.dataset.done) { p.style.left = s.l + dx + 'px'; p.style.top = s.t + dy + 'px'; look(e.clientX, e.clientY); face.classList.add('happy'); } });
  const end = e => { if (!s) return; const m = s.moved; s = null; p.classList.remove('held'); face.classList.remove('happy'); p.dataset.dragged = m ? '1' : '';
    if (m && !p.dataset.done) { const c = cab.getBoundingClientRect(); if (e.clientX > c.left - 30 && e.clientX < c.right + 30 && e.clientY > c.top - 50 && e.clientY < c.bottom + 20) { queue.push(p); run(); } else say('Bit closer.'); } };
  p.addEventListener('pointerup', end); p.addEventListener('pointercancel', end);
  p.addEventListener('click', () => { if (p.dataset.dragged) { p.dataset.dragged = ''; return; } if (!p.dataset.done) { queue.push(p); run(); } });
});
poke.addEventListener('click', async () => {
  if (left().length || busy) { say(busy ? "I'm working here." : 'Hey.'); return; }
  busy = true; mess(); auto = !still.matches; label(); await wait(1500); busy = false; run();
});
pause.addEventListener('click', () => { auto = !auto; label(); run(); });
stage.closest('.hero').addEventListener('pointermove', e => { if (!busy && e.pointerType === 'mouse') look(e.clientX, e.clientY); });
new IntersectionObserver(e => { seen = e[0].isIntersecting; if (seen && auto) run(); }).observe(stage);
if (!still.matches) setInterval(() => { if (!seen) return; face.classList.add('blink'); setTimeout(() => face.classList.remove('blink'), 130); }, 3700);
label();

/* ---- ask: sample questions ---- */
const QA = [
  { q: 'When is my next assignment due?', a: 'Assignment 3 for CS 240 is due Friday, January 15 at 11:59 pm.', n: 'assignment-3.pdf', f: 'School, page 1', s: 'Hash tables and collision handling.', m: 'Due Friday, January 15 at 11:59 pm.' },
  { q: 'Can I get a llama?', a: 'No. Your lease rules out farm animals, and names llamas.', n: 'lease.pdf', f: 'Home, page 9', s: 'Pets are limited to two cats or one dog.', m: 'No farm animals, including llamas.' },
  { q: 'How much was the hydro bill?', a: '$84.20, and it is due January 4.', n: 'hydro-bill.pdf', f: 'Finance, page 1', s: 'Billing period: November 1 to 30.', m: 'Total due: $84.20 by January 4.' } ];
let turn = 0;
const type = async (el, text, ms, live) => { if (still.matches) { el.textContent = text; return; } el.classList.add('caret'); for (let i = 1; i <= text.length; i++) { if (!live()) return; el.textContent = text.slice(0, i); await wait(ms); } el.classList.remove('caret'); };
const show = d => { $('#q').textContent = d.q; $('#a').textContent = d.a; $('#sn').textContent = d.n; $('#sf').textContent = d.f; $('#s0').textContent = d.s; $('#sm').textContent = d.m; };
$('#flick').innerHTML = '<i></i>'.repeat(9);
async function ask(i) {
  const me = ++turn, live = () => me === turn, d = QA[i], f = $$('#flick i'), hit = [2, 6, 4][i];
  $$('.qs button').forEach((b, j) => b.setAttribute('aria-pressed', j === i));
  if (still.matches) { show(d); f.forEach((x, j) => x.className = j === hit ? 'hit' : ''); return; }
  $('#src').classList.add('off'); $('#a').textContent = ''; $('#a').classList.remove('caret'); $('#q').textContent = ''; f.forEach(x => x.className = '');
  await type($('#q'), d.q, 28, live); if (!live()) return; await wait(250);
  for (let j = 0; j < 9 + hit + 1; j++) { if (!live()) return; f.forEach((x, k) => x.className = k === j % 9 ? 'on' : ''); await wait(70); }
  if (!live()) return; f.forEach((x, k) => x.className = k === hit ? 'hit' : ''); await wait(250);
  await type($('#a'), d.a, 16, live); if (!live()) return; show(d); $('#src').classList.remove('off');
}
QA.forEach((d, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = d.q; b.onclick = () => ask(i); $('.qs').append(b); });
show(QA[0]); $$('.qs button')[0].setAttribute('aria-pressed', 'true'); onView($('.window'), () => ask(0));

/* ---- undo ---- */
let out = false;
$('#undo').onclick = () => { out = !out; $('#big').classList.toggle('out', out); $('#undo').textContent = out ? 'Redo' : 'Undo'; $('#ustate').textContent = out ? 'roadmap.docx is back in Dump' : 'roadmap.docx is in Finance'; };

/* ---- draft writes itself ---- */
if (!still.matches) {
  const el = $('#draft'), parts = ['#dt', '#d1', '#dh', '#d2'].map(s => $(s)), text = parts.map(p => p.textContent), src = $$('.srcs div');
  $('.doc').style.minHeight = $('.doc').offsetHeight + 'px'; el.classList.add('wait'); parts.forEach(p => p.textContent = '\u00a0');
  onView($('.doc'), async () => { el.classList.remove('wait'); await wait(600);
    for (let i = 0; i < 4; i++) { src.forEach((s, j) => s.classList.toggle('used', j === [2, 0, 1, 1][i])); await type(parts[i], text[i], i % 2 ? 13 : 24, () => true); await wait(200); }
    src.forEach(s => s.classList.remove('used')); }, .25);
}

/* ---- privacy switch ---- */
const FACTS = { key: ['Works with a key from your own account.', 'File names and short excerpts go to your AI provider. Drafts send longer ones.', 'Fast, even on an older Mac.'], local: ['Needs Ollama and a downloaded model.', 'File text is not sent to an AI service.', "Slower, and depends on your Mac's memory."] };
const facts = m => { $('#route').dataset.m = m; $$('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m)); $('#facts').replaceChildren(...FACTS[m].map(t => Object.assign(document.createElement('li'), { textContent: t }))); };
$$('.seg button').forEach(b => b.onclick = () => facts(b.dataset.m)); facts('key');

/* ---- newest release ---- */
(async () => {
  const KEY = 'kendall-release'; let r = null;
  try { const c = JSON.parse(localStorage.getItem(KEY)); if (c && Date.now() - c.at < 36e5) r = c; } catch {}
  if (!r) try {
    const res = await fetch('https://api.github.com/repos/moeezs/kendall/releases/latest');
    if (res.status === 404) r = { none: true };
    else if (res.ok) { const j = await res.json(), d = j.assets.find(x => x.name === 'Kendall-macos-arm64.dmg'); r = { tag: j.tag_name, url: d && d.browser_download_url, mb: d && Math.round(d.size / 1e6) }; }
    if (r) { r.at = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(r)); } catch {} }
  } catch {}
  if (!r) return;
  const links = $$('[data-download]'), v = $('[data-version]');
  if (r.none) { links.forEach(a => { a.textContent = 'Coming soon'; a.href = 'https://github.com/moeezs/kendall'; }); v.textContent = 'Follow along on GitHub until the first release'; return; }
  if (typeof r.url === 'string' && r.url.startsWith('https://github.com/moeezs/kendall/')) links.forEach(a => a.href = r.url);
  v.textContent = `Version ${String(r.tag).replace(/^v/, '')} for Apple silicon` + (r.mb ? `, ${r.mb} MB` : '');
})();
}
