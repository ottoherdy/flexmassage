// designsystem · ds.js — beteende för gemensamma komponenter. ES-modul, inga beroenden.
//
// Meny:  <button class="icon-btn" data-menu="huvudmeny" aria-expanded="false" aria-label="Meny">…</button>
//        <div class="scrim" hidden></div><nav class="menu" id="huvudmeny" hidden>…</nav>
//   Öppnas/stängs med knappen, stängs med Esc, klick på scrim eller val i menyn.
//   Fungerar för innehåll som ritas om (lyssnaren sitter på document).
//
// Toast: import { toast } from './ds/ds.js'; toast('Sparat', { action: 'Ångra', onAction: fn, kind: 'danger', ms: 6000 })

function menuParts(id) {
  const menu = document.getElementById(id);
  const btn = document.querySelector(`[data-menu="${id}"]`);
  const scrim = menu && menu.previousElementSibling && menu.previousElementSibling.classList.contains('scrim') ? menu.previousElementSibling : null;
  return { menu, btn, scrim };
}

export function openMenu(id) {
  const { menu, btn, scrim } = menuParts(id);
  if (!menu) return;
  menu.hidden = false;
  if (scrim) scrim.hidden = false;
  if (btn) btn.setAttribute('aria-expanded', 'true');
  const first = menu.querySelector('[aria-current="page"], a, button');
  if (first) first.focus({ preventScroll: true });
}

export function closeMenu(id, { focusButton = true } = {}) {
  const { menu, btn, scrim } = menuParts(id);
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  if (scrim) scrim.hidden = true;
  if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focusButton) btn.focus({ preventScroll: true }); }
}

function openMenus() { return [...document.querySelectorAll('.menu[id]:not([hidden])')].map((m) => m.id); }

document.addEventListener('click', (e) => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  const toggle = t.closest('[data-menu]');
  if (toggle) {
    const id = toggle.getAttribute('data-menu');
    const { menu } = menuParts(id);
    if (menu && menu.hidden) openMenu(id); else closeMenu(id);
    return;
  }
  if (t.classList.contains('scrim')) { openMenus().forEach((id) => closeMenu(id)); return; }
  const inMenu = t.closest('.menu[id]');
  if (inMenu && t.closest('a, button')) closeMenu(inMenu.id, { focusButton: false });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') openMenus().forEach((id) => closeMenu(id));
});

let toastEl = null;
let toastTimer = 0;

export function toast(message, { action, onAction, kind = '', ms } = {}) {
  if (toastEl) toastEl.remove();
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.setAttribute('role', kind === 'danger' ? 'alert' : 'status');
  const text = document.createElement('span');
  text.textContent = message;
  el.append(text);
  if (action && onAction) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action;
    b.addEventListener('click', () => { el.remove(); onAction(); });
    el.append(b);
  }
  document.body.append(el);
  toastEl = el;
  toastTimer = setTimeout(() => { el.remove(); if (toastEl === el) toastEl = null; }, ms ?? (action ? 6000 : 2500));
  return el;
}

// ---------- Detaljer (0.6.0) ----------
//
// progress(knapp, promise, { busy, done, failed }): knappen visar "Sparar…" på
//   plats, sedan "Sparat" (grön) eller "Inte sparat" (röd), och återgår efter 2 s.
//   Returnerar promisets värde (kastar vidare vid fel).
// Håll för att bekräfta: <button class="btn ghost danger hold" data-hold="1200">.
//   Fylls medan man håller (finger, mus, mellanslag, Enter); släpper man för
//   tidigt börjar den om. Full → händelsen "ds:confirm" på knappen.
// Glidande segmentknapp: <div class="seg glide">. Markeringen glider till det
//   alternativ som har aria-pressed="true", aria-current="page" eller .on; appen
//   sätter dem själv. Ritas segmentknappen om: anropa glide().

export async function progress(button, work, { busy = 'Sparar…', done = 'Sparat', failed = 'Inte sparat' } = {}) {
  const label = button.innerHTML;
  button.setAttribute('aria-busy', 'true');
  button.disabled = true;
  button.textContent = busy;
  try {
    const result = await work;
    button.classList.add('is-done');
    button.textContent = done;
    return result;
  } catch (err) {
    button.classList.add('is-failed');
    button.textContent = failed;
    throw err;
  } finally {
    button.removeAttribute('aria-busy');
    setTimeout(() => {
      button.classList.remove('is-done', 'is-failed');
      button.innerHTML = label;
      button.disabled = false;
    }, 2000);
  }
}

let holding = null;
function holdStart(b, e) {
  if (holding || b.disabled || b.classList.contains('is-done')) return;
  e.preventDefault();
  const ms = Number(b.dataset.hold) || 1200;
  const t0 = performance.now();
  holding = { b, raf: 0 };
  const tick = (now) => {
    if (!holding || holding.b !== b) return;
    const p = Math.min(1, (now - t0) / ms);
    b.style.setProperty('--hold', p);
    if (p < 1) { holding.raf = requestAnimationFrame(tick); return; }
    holding = null;
    b.classList.add('is-done');
    b.dispatchEvent(new CustomEvent('ds:confirm', { bubbles: true }));
    setTimeout(() => { b.classList.remove('is-done'); b.style.setProperty('--hold', 0); }, 2000);
  };
  holding.raf = requestAnimationFrame(tick);
}
function holdStop() {
  if (!holding) return;
  cancelAnimationFrame(holding.raf);
  holding.b.style.setProperty('--hold', 0);
  holding = null;
}
document.addEventListener('pointerdown', (e) => {
  const b = e.target instanceof Element && e.target.closest('.btn.hold');
  if (b && e.button === 0) holdStart(b, e);
});
document.addEventListener('keydown', (e) => {
  const b = e.target instanceof Element && e.target.closest('.btn.hold');
  if (b && (e.key === ' ' || e.key === 'Enter') && !e.repeat) holdStart(b, e);
});
for (const t of ['pointerup', 'pointercancel', 'keyup', 'focusout']) document.addEventListener(t, holdStop);
document.addEventListener('pointerleave', (e) => { if (holding && e.target === holding.b) holdStop(); }, true);
document.addEventListener('contextmenu', (e) => { if (e.target instanceof Element && e.target.closest('.btn.hold')) e.preventDefault(); });

const segSizes = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => es.forEach((x) => place(x.target))) : null;
function place(seg) {
  const pill = seg.querySelector(':scope > .seg-pill');
  const on = seg.querySelector(':scope > [aria-pressed="true"], :scope > [aria-current="page"], :scope > .on');
  if (!pill) return;
  pill.style.opacity = on ? '1' : '0';
  if (on) { pill.style.width = on.offsetWidth + 'px'; pill.style.transform = `translateX(${on.offsetLeft}px)`; }
}
export function glide(root = document) {
  for (const seg of root.querySelectorAll('.seg.glide')) {
    if (seg.querySelector(':scope > .seg-pill')) { place(seg); continue; }
    const pill = document.createElement('span');
    pill.className = 'seg-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.style.transition = 'none';
    seg.prepend(pill);
    place(seg);
    requestAnimationFrame(() => { pill.style.transition = ''; });
    new MutationObserver(() => place(seg)).observe(seg, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current', 'class'] });
    if (segSizes) segSizes.observe(seg);
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => glide());
else glide();
