// Shared UI bits: the icon sprite (Lucide, ISC licence - see vendor/lucide-LICENSE.txt) and tooltips.

/** Inline icon from the sprite. */
export const ico = (name, cls = '') => `<svg class="ico ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;

let loaded = null;
/** Put the icon sprite into the page once, so every <use href="#i-..."> resolves. */
export function loadIcons() {
  if (!loaded) {
    loaded = fetch('vendor/icons.svg')
      .then((r) => (r.ok ? r.text() : ''))
      .then((svg) => { if (svg) document.body.insertAdjacentHTML('afterbegin', svg); })
      .catch(() => {});
  }
  return loaded;
}

/** Tooltips: any element with a title (or data-tip) gets a small styled tip on hover or keyboard focus.
 *  The title is moved to data-tip so the slow native tooltip does not show as well. */
export function initTooltips() {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  let timer = null, current = null;
  const hide = () => { clearTimeout(timer); timer = null; current = null; tip.classList.remove('show'); };
  const show = (el) => {
    const text = el.dataset.tip;
    if (!text) return;
    tip.textContent = text;
    tip.classList.add('show');
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    let x = r.left + r.width / 2 - t.width / 2;
    x = Math.max(8, Math.min(window.innerWidth - t.width - 8, x));
    let y = r.bottom + 8;
    if (y + t.height > window.innerHeight - 8) y = r.top - t.height - 8;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  const target = (e) => {
    const el = e.target.closest?.('[title], [data-tip]');
    if (!el) return null;
    if (el.hasAttribute('title')) {
      const t = el.getAttribute('title');
      if (t) el.dataset.tip = t;
      el.removeAttribute('title');
    }
    return el.dataset.tip ? el : null;
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = target(e);
    if (el === current) return;
    hide();
    if (!el) return;
    current = el;
    timer = setTimeout(() => show(el), 350);
  });
  document.addEventListener('pointerout', (e) => { if (current && !current.contains(e.relatedTarget)) hide(); });
  document.addEventListener('focusin', (e) => { const el = target(e); hide(); if (el && el.matches(':focus-visible')) { current = el; show(el); } });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  window.addEventListener('scroll', hide, true);
}
