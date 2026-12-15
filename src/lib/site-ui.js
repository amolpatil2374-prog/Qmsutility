// Loaded on every page (see src/partials.mjs). Site chrome only: the phone menu and, on tool pages,
// a small results bar that stays on screen on phones while the visitor is still filling in inputs.
// It reads only what the page already shows and stores nothing.

// Phone menu
const toggle = document.querySelector('.nav-toggle');
const nav = document.getElementById('site-nav');
if (toggle && nav) {
  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('open', open);
  };
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('open')) { setOpen(false); toggle.focus(); }
  });
  document.addEventListener('click', (e) => {
    if (nav.classList.contains('open') && !nav.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
  });
  matchMedia('(min-width: 721px)').addEventListener('change', (m) => { if (m.matches) setOpen(false); });
}

// Sticky results bar on phones (tool pages with a headline result)
const hero = document.querySelector('.tool .outputs .result-hero');
if (hero && 'IntersectionObserver' in window) {
  const outputs = hero.closest('.outputs');
  const label = hero.querySelector('.label');
  const value = hero.querySelector('.value');
  if (label && value) {
    const bar = document.createElement('div');
    bar.className = 'result-dock no-print';
    bar.hidden = true;
    bar.innerHTML = '<div class="rd-text"><span class="rd-label"></span><strong class="rd-value"></strong></div>'
      + '<button type="button" class="btn small rd-go">See results</button>';
    document.body.appendChild(bar);
    const sync = () => {
      bar.querySelector('.rd-label').textContent = label.textContent.trim();
      bar.querySelector('.rd-value').textContent = value.textContent.trim();
    };
    sync();
    new MutationObserver(sync).observe(hero, { subtree: true, childList: true, characterData: true });
    bar.querySelector('.rd-go').addEventListener('click', () => {
      outputs.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    const narrow = matchMedia('(max-width: 900px)');
    let below = false; // results panel is below the visible area
    const update = () => {
      const v = value.textContent.trim();
      bar.hidden = !(narrow.matches && below && v && v !== '–');
    };
    new IntersectionObserver(([e]) => {
      below = !e.isIntersecting && e.boundingClientRect.top > 0;
      update();
    }).observe(outputs);
    narrow.addEventListener('change', update);
    new MutationObserver(update).observe(value, { subtree: true, childList: true, characterData: true });
  }
}
