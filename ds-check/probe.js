// Mätningen som check.mjs kör inne i varje sida (Runtime.evaluate). Ett uttryck
// som returnerar ett Promise med { overflow, wraps, contrast, taps, zoom }.
//
// Reglerna är designsystemets (README.md):
//   - gränssnittstext bryts aldrig till två rader; löptext (stycken, numrerade
//     instruktioner, citat …) får brytas
//   - kontrast minst 4,5:1 (stor text 3:1, som i WCAG)
//   - allt tryckbart minst --tap (44 px)
//   - inget får spilla över skärmens bredd
//   - fält man skriver i har minst 16 px text (annars zoomar iOS in vid fokus)
//
// Löptext är det som står i LOPTEXT nedan. En app som har löptext i något annat
// element märker det med data-lopetext.
//
// Bygger på hjärnsläpps design/_shell.js (kontrast och träffytor), men mäter
// appens riktiga sidor i stället för förhandsvisningar.
(async () => {
  const LOPTEXT = 'p, ol, blockquote, pre, textarea, figcaption, [data-lopetext], .prose, .lopetext';
  const TAPPABLE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role="button"], [role="menuitem"], [role="tab"]';

  // Vila: vänta ut övergångar (body tonar färg i 250 ms i flera appar) så att
  // färgerna inte läses mitt i en toning.
  const anims = document.getAnimations ? document.getAnimations() : [];
  await Promise.race([
    Promise.all(anims.map(a => a.finished.catch(() => {}))),
    new Promise(r => setTimeout(r, 1500)),
  ]);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // Beräknade färger kan vara rgb(), color(srgb …), oklab(…) — color-mix() i
  // tokens ger de senare. Canvasen gör om vad som helst till sRGB 0–255.
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  const rgba = s => {
    if (!s || s === 'transparent') return null;
    if (cache.has(s)) return cache.get(s);
    const m = s.match(/^rgba?\(([^)]+)\)$/);
    let out;
    if (m) {
      const n = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      out = [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
    } else {
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = '#000'; cx.fillStyle = s;
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      out = d[3] ? [d[0], d[1], d[2], d[3] / 255] : null;
    }
    cache.set(s, out);
    return out;
  };
  const over = (src, dst) => {
    const a = src[3] + dst[3] * (1 - src[3]);
    if (!a) return [0, 0, 0, 0];
    return [0, 1, 2].map(i => (src[i] * src[3] + dst[i] * dst[3] * (1 - src[3])) / a).concat(a);
  };
  const lum = ([r, g, b]) => {
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  // Det som syns bakom en genomskinlig sida: ds-check.json kan ange sidans
  // "background" (t.ex. en sida som visas i en ram), annars webbläsarens
  // canvasfärg för det färgschema sidan visas i (vit, eller #121212 i mörkt).
  const canvas = (() => {
    const given = window.__DS_CHECK_BG ? rgba(window.__DS_CHECK_BG) : null;
    if (given && given[3]) return [given[0], given[1], given[2], 1];
    const cs = getComputedStyle(document.documentElement).colorScheme || '';
    const dark = /dark/.test(cs) && matchMedia('(prefers-color-scheme: dark)').matches
      && !(/light/.test(cs) && !/dark/.test(cs));
    return dark ? [18, 18, 18, 1] : [255, 255, 255, 1];
  })();
  const effectiveBg = el => {
    const stack = [];
    for (let n = el; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (!c || !c[3]) continue;
      stack.push(c);
      if (c[3] === 1) break;
    }
    let bg = canvas;
    for (let i = stack.length - 1; i >= 0; i--) bg = over(stack[i], bg);
    return bg;
  };
  const opacity = el => {
    let o = 1;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) o *= Number(getComputedStyle(n).opacity || 1);
    return o;
  };
  const label = el => {
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    return el.tagName.toLowerCase() + (cls.length ? '.' + cls.join('.') : '');
  };
  const visible = el => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const st = getComputedStyle(n);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    }
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    // Helt bortklippt av en förfader med overflow (ett hopfällt dragspel med
    // höjd 0, en stängd <details>): syns inte och kan inte tryckas på (1.3.1).
    let L = r.left, T = r.top, R = r.right, B = r.bottom;
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (n.matches('details:not([open])') && !el.closest('summary')) return false;
      const st = getComputedStyle(n);
      // Bara hidden/clip klipper bort för gott; en rullbar ruta går att rulla fram.
      const cx = /hidden|clip/.test(st.overflowX), cy = /hidden|clip/.test(st.overflowY);
      if (!cx && !cy) continue;
      const q = n.getBoundingClientRect();
      if (cx) { L = Math.max(L, q.left); R = Math.min(R, q.right); }
      if (cy) { T = Math.max(T, q.top); B = Math.min(B, q.bottom); }
      if (R - L < 1 || B - T < 1) return false;
    }
    return true;
  };
  const text = s => s.replace(/\s+/g, ' ').trim().slice(0, 40);
  const isEmoji = s => /^[\p{Extended_Pictographic}\u{FE0F}\s]+$/u.test(s);

  // --tap ur temat som visas.
  const tap = (() => {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    return v > 0 ? v : 44;
  })();

  const overflow = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
  const wraps = [], contrast = [], taps = [];
  const seen = new Set();

  // Text: varje textnod för sig, så att ett element med flera rader barn inte
  // räknas som en text på två rader.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const s = n.nodeValue;
    if (!s || !s.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest('script, style, noscript, template, svg, [aria-hidden="true"], .sr-only')) continue;
    if (!visible(el)) continue;
    const st = getComputedStyle(el);

    // Två rader: radrutornas överkanter.
    if (!el.closest(LOPTEXT)) {
      const range = document.createRange();
      range.selectNodeContents(n);
      const lh = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.2;
      const tops = [];
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        if (!tops.some(t => Math.abs(t - r.top) < lh / 2)) tops.push(r.top);
      }
      if (tops.length > 1) {
        const k = 'w' + label(el) + text(s);
        if (!seen.has(k)) { seen.add(k); wraps.push({ el: label(el), text: text(s), lines: tops.length }); }
      }
    }

    // Kontrast. Inaktiverade kontroller är undantagna, som i WCAG.
    if (!isEmoji(s) && !el.closest(':disabled, [aria-disabled="true"]')) {
      const fg0 = rgba(st.color);
      if (fg0) {
        const bg = effectiveBg(el);
        const fg = over([fg0[0], fg0[1], fg0[2], fg0[3] * opacity(el)], bg);
        const size = parseFloat(st.fontSize), weight = Number(st.fontWeight) || 400;
        const need = (size >= 24 || (size >= 18.66 && weight >= 700)) ? 3 : 4.5;
        const r = ratio(fg, bg);
        const k = 'c' + label(el) + text(s);
        if (r < need && !seen.has(k)) {
          seen.add(k);
          contrast.push({ el: label(el), text: text(s), size: Math.round(size), ratio: Math.round(r * 100) / 100, need });
        }
      }
    }
  }

  // Träffytan: elementets egen ruta, utökad med ett absolut placerat
  // ::after/::before (designsystemet ger små kontroller en osynlig träffyta på
  // --tap så). Pseudoelementets top/right/bottom/left räknas från elementets
  // kantlinje (padding-boxen), som för position: absolute.
  // 1.2.0: pseudoelementet klipps av elementets egen overflow (≠ visible) och
  // allt klipps av förfäder med overflow ≠ visible — det som klipps går inte
  // att trycka på, även om geometrin säger annat.
  // 1.2.1: bara hidden/clip klipper. En rullbar förfader (auto/scroll) gör inte
  // det, och klippningen slutar där — det som ligger utanför synfältet går att
  // rulla fram (punchclocks veckorad och choreboards tabell gav annars 0 px).
  const clips = v => v === 'hidden' || v === 'clip';
  const padBox = (el, cs) => {
    const r = el.getBoundingClientRect();
    return { L: r.left + (parseFloat(cs.borderLeftWidth) || 0), T: r.top + (parseFloat(cs.borderTopWidth) || 0),
             R: r.right - (parseFloat(cs.borderRightWidth) || 0), B: r.bottom - (parseFloat(cs.borderBottomWidth) || 0) };
  };
  const clipTo = (box, c, cs) => {
    if (clips(cs.overflowX)) { box.L = Math.max(box.L, c.L); box.R = Math.min(box.R, c.R); }
    if (clips(cs.overflowY)) { box.T = Math.max(box.T, c.T); box.B = Math.min(box.B, c.B); }
  };
  const hitBox = el => {
    const r = el.getBoundingClientRect();
    const box = { L: r.left, T: r.top, R: r.right, B: r.bottom, pseudo: false };
    const es = getComputedStyle(el);
    const pb0 = padBox(el, es);
    for (const pseudo of ['::after', '::before']) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
      if (ps.position !== 'absolute' || ps.display === 'none' || ps.pointerEvents === 'none') continue;
      const px = v => (v === 'auto' ? null : parseFloat(v));
      const { L: pl, T: pt, R: pr, B: pb } = pb0;
      let l = px(ps.left), t = px(ps.top), rr = px(ps.right), b = px(ps.bottom);
      const w = parseFloat(ps.width), h = parseFloat(ps.height);
      let x0 = l != null ? pl + l : (rr != null && w ? pr - rr - w : null);
      let x1 = rr != null ? pr - rr : (l != null && w ? pl + l + w : null);
      let y0 = t != null ? pt + t : (b != null && h ? pb - b - h : null);
      let y1 = b != null ? pb - b : (t != null && h ? pt + t + h : null);
      if ([x0, x1, y0, y1].some(v => v == null || !isFinite(v))) continue;
      const pbox = { L: x0, T: y0, R: x1, B: y1 };
      clipTo(pbox, pb0, es);                      // elementets egen overflow
      if (pbox.R - pbox.L <= r.width && pbox.B - pbox.T <= r.height) continue;
      box.L = Math.min(box.L, pbox.L); box.T = Math.min(box.T, pbox.T);
      box.R = Math.max(box.R, pbox.R); box.B = Math.max(box.B, pbox.B);
      box.pseudo = true;
    }
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      // Innehållet i en rullbar behållare rullas fram; det som klipper behållaren
      // längre upp (t.ex. ett .card med overflow: hidden) klipper inte innehållet.
      if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) break;
      if (clips(cs.overflowX) || clips(cs.overflowY)) clipTo(box, padBox(p, cs), cs);
    }
    box.width = Math.max(0, box.R - box.L); box.height = Math.max(0, box.B - box.T);
    return box;
  };

  // Provtryck: mitt på varje kant, 1 px innanför. Träffas något annat än
  // elementet (eller dess barn) underkänns ytan. Punkter utanför fönstret och
  // punkter under fasta/klistrade lager (sidhuvud, flikrad) hoppas över.
  const overlay = n => { for (; n && n !== document.body; n = n.parentElement) {
    const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return n; } return null; };
  const reaches = (el, b) => {
    const cx = (b.L + b.R) / 2, cy = (b.T + b.B) / 2;
    const pts = [[cx, b.T + 1], [cx, b.B - 1], [b.L + 1, cy], [b.R - 1, cy]];
    const mine = overlay(el);
    // Närmaste rullbara förfader: det som ligger utanför dess synliga ruta rullas
    // fram innan man trycker, precis som det som ligger utanför fönstret.
    let sc = el.parentElement;
    while (sc && sc !== document.documentElement && !/auto|scroll/.test(getComputedStyle(sc).overflowX + getComputedStyle(sc).overflowY)) sc = sc.parentElement;
    const vis = sc && sc !== document.documentElement ? sc.getBoundingClientRect() : null;
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      if (vis && (x < vis.left || x >= vis.right || y < vis.top || y >= vis.bottom)) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === el || el.contains(hit)) continue;
      // Rullningslisten i en rullbar förfader: headless Chrome ritar en riktig
      // list, telefonens list ligger ovanpå och tar inte emot tryck.
      if (hit.contains(el)) {
        const hr = hit.getBoundingClientRect();
        if (x >= hr.left + hit.clientLeft + hit.clientWidth || y >= hr.top + hit.clientTop + hit.clientHeight) continue;
      }
      const ov = overlay(hit);
      if (ov && ov !== mine && !ov.contains(el)) continue;
      return false;
    }
    return true;
  };

  // Träffytor. En kontroll inuti en större tryckbar yta (en rad som är en
  // länk, en etikett runt en kryssruta) täcks av den, och länkar i löptext är
  // undantagna som i WCAG.
  // tapsAllow (ds-check.json): kontroller som appen medvetet håller små. De mäts
  // som vanligt men hamnar i tapsAllowed i stället för taps.
  const ALLOW = window.__DS_CHECK_TAPS_ALLOW || null;
  const tapsAllowed = [];
  for (const el of document.querySelectorAll(TAPPABLE)) {
    if (!visible(el) || el.disabled) continue;
    if (el.matches('a') && el.closest(LOPTEXT)) continue;
    const r = hitBox(el);
    let miss = false;
    if (Math.min(r.width, r.height) >= tap - 0.5) {
      if (!r.pseudo || reaches(el, r)) continue;
      miss = true;
    }
    let covered = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.matches(TAPPABLE + ', label')) {
        const q = hitBox(p);
        if (Math.min(q.width, q.height) >= tap - 0.5 && (!q.pseudo || reaches(p, q))) { covered = true; break; }
      }
    }
    if (covered) continue;
    const k = 't' + label(el) + text(el.textContent || el.getAttribute('aria-label') || '');
    if (seen.has(k)) continue;
    seen.add(k);
    const f = { el: label(el), text: text(el.textContent || el.getAttribute('aria-label') || el.value || ''), w: Math.round(r.width), h: Math.round(r.height) };
    if (miss) f.miss = 'träffas inte i kanten';
    (ALLOW && el.closest(ALLOW) ? tapsAllowed : taps).push(f);
  }

  // Zoom: iOS zoomar in sidan när ett fält med text under 16 px får fokus.
  // Allt man skriver eller väljer i ska därför ha minst 16 px (1.4.0).
  const zoom = [];
  const FIELDS = 'input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=button], [type=submit], [type=reset], [type=image]), select, textarea, [contenteditable]:not([contenteditable=false])';
  for (const el of document.querySelectorAll(FIELDS)) {
    if (!visible(el) || el.disabled) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (!(size < 16)) continue;
    const what = text(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.id || '');
    const k = 'z' + label(el) + what;
    if (seen.has(k)) continue;
    seen.add(k);
    zoom.push({ el: label(el), text: what, size: Math.round(size * 10) / 10 });
  }

  return JSON.stringify({ overflow, wraps, contrast, taps, tapsAllowed, zoom, tap });
})()
