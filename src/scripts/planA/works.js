// 案A「五 実績」の中身：src/data/works.js からアクセスごとにランダムで選んで表示する。
import { getHomeEligibleWorksByType } from '../../data/works.js';

const COUNT = { short: 6, full: 4 };
const URL = {
  short: (id) => `https://www.youtube.com/shorts/${id}`,
  full: (id) => `https://www.youtube.com/watch?v=${id}`,
};

const shuffle = (items) => {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function initWorks(root = document) {
  const box = root.querySelector('[data-works]');
  if (!box) return;
  const tabs = [...box.querySelectorAll('[role="tab"]')];
  const panels = [...box.querySelectorAll('[role="tabpanel"]')];

  for (const panel of panels) {
    const type = panel.dataset.type;
    const list = panel.querySelector('ol');
    const picked = shuffle(getHomeEligibleWorksByType(type)).slice(0, COUNT[type]);
    for (const work of picked) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'work';
      a.href = URL[type](work.videoId);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      const img = document.createElement('img');
      img.src = `https://i.ytimg.com/vi/${work.videoId}/hqdefault.jpg`;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.width = 480;
      img.height = 360;
      const title = document.createElement('span');
      title.className = 'work__title';
      title.textContent = work.title;
      a.append(img, title);
      li.append(a);
      list.append(li);
    }
  }

  const select = (tab, focus = false) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    panels.forEach((p) => { p.hidden = p.id !== tab.getAttribute('aria-controls'); });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      select(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true);
    });
  });
}
