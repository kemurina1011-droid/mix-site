// 案A「Stage」：スクロール連動の縦カルーセルと、カードから詳細画面への遷移。
// design-lab/mix/2026-12-19_fable-3案/plan-a/a.html のインラインスクリプトを、カード枚数に依存しない形にしたもの。
// base.js（window.KB）の後に読み込むこと。

const KB = window.KB;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const doc = document.documentElement;

const carousel = $('#carousel');
const stage = $('.stage');
const cards = $$('.card');
const N = cards.length;
const sections = cards.map((c) => ({ slug: c.dataset.slug, en: c.dataset.en, no: c.dataset.no }));
const groups = $$('[data-group]');
const pager = $$('.pager button');
const live = $('#live');
const reduced = KB.reduced();
const isDesktop = () => innerWidth >= 1024;
const isMobile = () => innerWidth < 640;
if (reduced) doc.classList.add('is-static');

let target = 0, cur = 0, active = -1, raf = 0, snapTimer = 0, step = 0, adj = 0.72;
let detailOpen = false;
let past = false;

/* ---------- カルーセル ---------- */
function measure() {
  adj = isMobile() ? 0.85 : 0.72;
  step = cards[0].offsetHeight * (1 + adj) / 2 + 32; // カード間 32px
}

function setActive(i) {
  active = i;
  groups.forEach((g) => [...g.children].forEach((el, k) => el.classList.toggle('is-active', k === i)));
  pager.forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
  if (!past) KB.setPageLabel(sections[i].en);
  live.textContent = `${i + 1} / ${N} ${sections[i].en}`;
}

function render() {
  cards.forEach((c, i) => {
    const d = i - cur;
    const a = Math.abs(d);
    let s, o, shade;
    if (a <= 1) { s = 1 - (1 - adj) * a; o = 1 - 0.55 * a; shade = 0.5 * a; }
    else { const t = Math.min(a - 1, 1); s = adj - (adj - 0.5) * t; o = 0.45 * (1 - t); shade = 0.5; }
    c.style.transform = `translate3d(0, ${(d * step).toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
    c.style.opacity = o.toFixed(3);
    c.style.setProperty('--shade', shade.toFixed(3));
    c.style.zIndex = String(10 - Math.round(a));
    c.style.pointerEvents = o < 0.05 ? 'none' : '';
  });
  const i = Math.max(0, Math.min(N - 1, Math.round(cur)));
  if (i !== active) setActive(i);
}

let lastT = 0;
function tick(now) {
  const diff = target - cur;
  if (Math.abs(diff) < 0.0008) { cur = target; raf = 0; lastT = 0; render(); return; }
  // lerp 係数 0.1（60fps 基準）。描画頻度が落ちても同じ速さで追従するよう経過時間で補正する
  const frames = lastT ? Math.min((now - lastT) / 16.67, 30) : 1;
  lastT = now;
  cur += diff * (1 - Math.pow(0.9, frames));
  render();
  raf = requestAnimationFrame(tick);
}

const raw = () => (scrollY - carousel.offsetTop) / stage.offsetHeight;

function setPast(value) {
  if (value === past) return;
  past = value;
  doc.classList.toggle('is-past', value);
  if (!value && active >= 0) KB.setPageLabel(sections[active].en); // カルーセルに戻ったらページ名を戻す
}

function onScroll() {
  if (reduced) {
    const mid = innerHeight / 2;
    let best = 0, dist = Infinity;
    cards.forEach((c, i) => { const r = c.getBoundingClientRect(); const dd = Math.abs(r.top + r.height / 2 - mid); if (dd < dist) { dist = dd; best = i; } });
    setPast(carousel.getBoundingClientRect().bottom < innerHeight * 0.6);
    if (best !== active) setActive(best);
    return;
  }
  const r = raw();
  target = Math.max(0, Math.min(N - 1, r));
  setPast(r > N - 1 + 0.3);
  if (!raf) raf = requestAnimationFrame(tick);
  clearTimeout(snapTimer);
  if (!detailOpen) snapTimer = setTimeout(snap, 150); // 停止後 150ms で吸着
}

let navTop = 0, navUntil = 0; // go() で動かしている最中は吸着しない
function snap() {
  if (performance.now() < navUntil && Math.abs(scrollY - navTop) > 2) { snapTimer = setTimeout(snap, 150); return; }
  const r = raw();
  if (r < 0 || r > N - 1) return;
  const i = Math.round(r);
  if (Math.abs(r - i) > 0.004) go(i);
}

function go(i) {
  i = Math.max(0, Math.min(N - 1, i));
  if (reduced) { cards[i].scrollIntoView({ block: 'center' }); return; }
  navTop = carousel.offsetTop + i * stage.offsetHeight;
  navUntil = performance.now() + 1500;
  scrollTo({ top: navTop, behavior: 'smooth' });
}

cards.forEach((c, i) => {
  c.addEventListener('focus', () => { if (i !== active && !detailOpen) go(i); });
  c.addEventListener('click', () => { if (i === active) open(i); else go(i); });
});
pager.forEach((b) => b.addEventListener('click', () => go(+b.dataset.go)));

addEventListener('keydown', (e) => {
  if (detailOpen || doc.classList.contains('is-menu')) return;
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.closest?.('.intake-dock')) return;
  const r = raw();
  if (r < -0.05 || r > N - 1 + 0.05) return; // カルーセルの外では通常のスクロール
  if (e.key === 'ArrowDown' && active < N - 1) { e.preventDefault(); go(active + 1); }
  else if (e.key === 'ArrowUp' && active > 0) { e.preventDefault(); go(active - 1); }
});

addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', () => { measure(); render(); });

/* ---------- カーソルフォロワー（デスクトップのみ） ---------- */
const follower = $('.follower');
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  addEventListener('pointermove', (e) => {
    const c = e.target.closest && e.target.closest('.card');
    const on = !!c && +c.dataset.i === active && !detailOpen && isDesktop();
    follower.classList.toggle('is-on', on);
    if (on) follower.style.transform = `translate3d(${e.clientX + 18}px, ${e.clientY + 18}px, 0)`;
  });
  addEventListener('scroll', () => follower.classList.remove('is-on'), { passive: true });
}

/* ---------- Card-to-Detail ---------- */
// 詳細の中身はページ内の [data-detail] に置いてあり、開くときに詳細画面へ移す（検索・ご依頼ガイドからも読めるように）
const detail = $('#detail');
const dImg = $('.detail__img');
const dBody = $('.detail__body');
const dPanel = $('.detail__panel');
const behind = [$('#main'), $('.site-header'), $('.site-footer'), $('.intake-dock'), ...$$('.corner')].filter(Boolean);
const sources = $$('[data-detail]');
let openIdx = -1, release = null, afterClose = null;

function mount(i) {
  const content = $(`[data-detail="${i}"] > .detail-content`) || $(`.detail__body > .detail-content[data-from="${i}"]`);
  const current = $('.detail__body > .detail-content');
  if (current && current !== content) sources.find((s) => s.dataset.detail === current.dataset.from)?.append(current);
  if (content && content.parentElement !== dBody) { content.dataset.from = String(i); dBody.append(content); }
}

function show(i) {
  const c = cards[i];
  const img = $('img', c);
  dImg.src = img.currentSrc || img.src;
  $('.detail__no .mincho').textContent = sections[i].no;
  $('.detail__no .display').textContent = sections[i].en;
  $('#detail-title').textContent = c.dataset.title;
  $('.detail__lede').textContent = c.dataset.lede;
  mount(i);
  dBody.scrollTop = 0; dPanel.scrollTop = 0;
  detail.classList.add('is-open');
  detail.inert = false;
  doc.classList.add('is-detail');
  behind.forEach((el) => (el.inert = true));
  KB.observe(dBody);
  $('.detail__close').focus({ preventScroll: true });
}
function hide() {
  detail.classList.remove('is-open');
  detail.inert = true;
  doc.classList.remove('is-detail');
  behind.forEach((el) => (el.inert = false));
}

// View Transitions API を優先し、非対応環境は FLIP、スマホ／動きを減らす設定はスライド・フェードのみ
function morph(i, opening) {
  const cardImg = $('img', cards[i]);
  const mutate = opening ? () => show(i) : hide;
  if (reduced || !isDesktop()) { mutate(); return; }

  if (document.startViewTransition) {
    const from = opening ? cardImg : dImg;
    const to = opening ? dImg : cardImg;
    detail.classList.add('no-tr');
    from.style.viewTransitionName = 'hero';
    const vt = document.startViewTransition(() => {
      from.style.viewTransitionName = '';
      mutate();
      to.style.viewTransitionName = 'hero';
    });
    vt.finished.finally(() => {
      dImg.style.viewTransitionName = '';
      cardImg.style.viewTransitionName = '';
      detail.classList.remove('no-tr');
    });
    return;
  }

  const opts = { duration: 900, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' };
  const invert = (a, b) => `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`;
  dImg.style.transformOrigin = 'top left';
  if (opening) {
    const first = cardImg.getBoundingClientRect();
    mutate();
    const last = dImg.getBoundingClientRect();
    dImg.animate([{ transform: invert(first, last) }, { transform: 'none' }], opts);
  } else {
    const first = dImg.getBoundingClientRect();
    const last = cardImg.getBoundingClientRect();
    dImg.animate([{ transform: 'none' }, { transform: invert(last, first) }], opts);
    hide();
  }
}

function open(i, push = true) {
  if (detailOpen) return;
  detailOpen = true; openIdx = i;
  clearTimeout(snapTimer);
  follower.classList.remove('is-on');
  const trigger = cards[i];
  morph(i, true);
  release = KB.trapFocus(detail, trigger);
  if (push) { try { history.pushState({ detail: i }, '', '#' + sections[i].slug); } catch (e) { /* 履歴が使えない環境では無視 */ } }
}
function doClose() {
  if (!detailOpen) return;
  detailOpen = false;
  morph(openIdx, false);
  if (release) { release(); release = null; }
  const cb = afterClose; afterClose = null;
  if (cb) requestAnimationFrame(() => requestAnimationFrame(cb)); // 閉じた直後のレイアウト確定を待つ
}
function requestClose(cb) {
  if (!detailOpen) { if (cb) cb(); return; }
  afterClose = cb || null;
  if (history.state && history.state.detail != null) history.back(); // 戻る操作と同じ経路で閉じる
  else doClose();
}

detail.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) requestClose(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && detailOpen) requestClose(); });
addEventListener('popstate', (e) => {
  if (detailOpen) doClose();
  else if (e.state && e.state.detail != null) open(e.state.detail, false);
});

/* ---------- ページ内リンク（ナビ・CTA・ご依頼ガイド） ---------- */
const anchors = { '#top': 0, '#discount': sections.findIndex((s) => s.slug === 'price') };
sections.forEach((s, i) => { anchors['#' + s.slug] = i; });
KB.onNavigate = (hash) => {
  requestClose(() => {
    if (hash in anchors && anchors[hash] >= 0) { go(anchors[hash]); return; }
    const el = document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
  });
  return true;
};

/* ---------- 初期化 ---------- */
measure();
// 詳細を閉じるときの history.back() でスクロール位置が巻き戻らないようにする
try { history.scrollRestoration = 'manual'; } catch (e) {}
try { if (history.state && history.state.detail != null) history.replaceState(null, '', location.pathname); } catch (e) {}
onScroll();
cur = target; render();
if (active < 0) setActive(0);
if (location.hash) {
  const h = location.hash;
  requestAnimationFrame(() => {
    if (h in anchors && anchors[h] > 0) go(anchors[h]);
    else if (!(h in anchors)) document.getElementById(h.slice(1))?.scrollIntoView();
  });
}
