/* Kemurina_BGM — 共通スクリプト（メニュー、ページ名の切替、出現演出、動画の遅延読み込み） */
(() => {
  const doc = document.documentElement;
  doc.classList.add('js');

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const KB = (window.KB = {
    reduced: () => motion.matches,
    onNavigate: null, // ページ側で (hash) => boolean を設定すると、ページ内リンクの挙動を上書きできる
  });

  // CONTENTS.md「1. グローバルナビ」。トップ以外（/works など）ではトップの該当カードへ飛ぶ
  const onTop = !!document.getElementById('carousel');
  const navHref = (href) => (onTop || !href.startsWith('#') ? href : '/' + href);
  KB.nav = [
    { jp: 'サービス', en: 'Service', href: '#service' },
    { jp: '割引', en: 'Discount', href: '#discount' },
    { jp: '料金', en: 'Price', href: '#price' },
    { jp: '実績', en: 'Works', href: '#works' },
    { jp: '依頼方法', en: 'Contact', href: '#contact' },
    { jp: '納期', en: 'Delivery', href: '#delivery' },
    { jp: '規約', en: 'Terms', href: '#terms' },
    { jp: '特定商取引法に基づく表記', en: 'Legal', href: '/tokushoho' },
  ];

  /* ---------- フォーカストラップ ---------- */
  const FOCUSABLE = 'a[href], button:not([disabled]), iframe, input, select, textarea, [tabindex]:not([tabindex="-1"])';
  KB.trapFocus = (el, returnTo = document.activeElement) => {
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll(FOCUSABLE)].filter((n) => n.getClientRects().length);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('keydown', onKey);
      if (returnTo && returnTo.focus) returnTo.focus({ preventScroll: true });
    };
  };

  /* ---------- ヘッダー左のページ名（フェードで切替） ---------- */
  const label = document.querySelector('[data-page-label]');
  let labelText = label ? label.textContent.trim() : '';
  KB.setPageLabel = (text, mincho = false) => {
    if (!label || text === labelText) return;
    labelText = text;
    label.querySelectorAll('span').forEach((old) => {
      old.classList.add('is-out');
      setTimeout(() => old.remove(), 600);
    });
    const next = document.createElement('span');
    next.textContent = text;
    next.className = 'is-enter' + (mincho ? ' is-mincho' : '');
    label.append(next);
    requestAnimationFrame(() => requestAnimationFrame(() => next.classList.remove('is-enter')));
  };
  if (label && !label.querySelector('span')) {
    label.innerHTML = `<span>${labelText}</span>`;
  }

  /* ---------- スクロール位置に連動するページ名 ---------- */
  const labelled = [...document.querySelectorAll('[data-label]')];
  if (labelled.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const s = en.target;
        KB.setPageLabel(s.dataset.label, s.dataset.labelFont === 'mincho');
        document.querySelectorAll('.gnav a').forEach((a) => {
          a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + s.id));
        });
        doc.dataset.section = s.id || '';
      });
    }, { rootMargin: '-50% 0px -50% 0px' });
    labelled.forEach((s) => io.observe(s));
  }

  const onScroll = () => doc.classList.toggle('is-scrolled', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- 出現演出 ---------- */
  let revealIO = null;
  let lineIO = null;
  if ('IntersectionObserver' in window) {
    const enter = (io) => (entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io().unobserve(en.target); }
    });
    revealIO = new IntersectionObserver(enter(() => revealIO), { threshold: 0.12 });
    lineIO = new IntersectionObserver(enter(() => lineIO), { rootMargin: '0px 0px -22% 0px' });
  }
  KB.observe = (root = document) => {
    root.querySelectorAll('[data-reveal]').forEach((el) => (revealIO ? revealIO.observe(el) : el.classList.add('is-in')));
    root.querySelectorAll('.lines > span').forEach((el) => (lineIO ? lineIO.observe(el) : el.classList.add('is-in')));
  };
  KB.observe();

  /* ---------- 画面幅いっぱいのワードマーク ---------- */
  const fits = [...document.querySelectorAll('[data-fit]')];
  const fit = () => fits.forEach((el) => {
    el.style.fontSize = '100px';
    const w = el.getBoundingClientRect().width;
    const box = el.parentElement.getBoundingClientRect().width;
    if (w > 0) el.style.fontSize = (100 * box / w).toFixed(2) + 'px';
  });
  if (fits.length) {
    fit();
    addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  }

  /* ---------- メニュー ---------- */
  const menuBtn = document.querySelector('.menu-btn');
  if (menuBtn) {
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.id = 'menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-modal', 'true');
    menu.setAttribute('aria-label', 'メニュー');
    menu.inert = true;
    menu.innerHTML = `
      <div class="menu__top">
        <span class="menu__label display">Menu</span>
        <button class="menu__close" type="button"><span class="display">Close</span><span class="icon-btn x" aria-hidden="true"></span></button>
      </div>
      <nav aria-label="メニュー">
        <ol class="menu__list">
          ${KB.nav.map((n, i) => `
          <li style="--i:${i}"><a href="${navHref(n.href)}"><span class="num">${String(i + 1).padStart(2, '0')}</span><span class="jp">${n.jp}</span><span class="en">${n.en}</span></a></li>`).join('')}
        </ol>
      </nav>
      <div class="menu__foot">
        <a class="btn btn--primary btn--contact on-light" href="${navHref('#contact')}">依頼する</a>
        <a href="https://x.com/Kemurina_BGM" target="_blank" rel="noopener">X @Kemurina_BGM</a>
        <span class="caption">© Kemurina_BGM</span>
      </div>`;
    document.body.append(menu);
    menuBtn.setAttribute('aria-controls', 'menu');
    menuBtn.setAttribute('aria-expanded', 'false');

    let release = null;
    let openedAt = 0;
    const open = () => {
      openedAt = performance.now();
      menu.classList.add('is-open');
      menu.inert = false;
      menuBtn.setAttribute('aria-expanded', 'true');
      doc.classList.add('is-menu');
      release = KB.trapFocus(menu, menuBtn);
      menu.querySelector('.menu__close').focus();
    };
    const close = () => {
      if (!menu.classList.contains('is-open')) return;
      // 携帯でMenuをタップした直後、同じ位置に出るCloseへ2回目のタップが届いて閉じるのを防ぐ
      if (performance.now() - openedAt < 450) return;
      menu.classList.remove('is-open');
      menu.inert = true;
      menuBtn.setAttribute('aria-expanded', 'false');
      doc.classList.remove('is-menu');
      if (release) { release(); release = null; }
    };
    KB.closeMenu = close;
    menuBtn.addEventListener('click', open);
    menu.querySelector('.menu__close').addEventListener('click', close);
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }

  /* ---------- ページ内リンク（ページ側で上書き可能） ---------- */
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || !KB.onNavigate) return;
    if (KB.onNavigate(a.getAttribute('href'))) e.preventDefault();
  });
})();
