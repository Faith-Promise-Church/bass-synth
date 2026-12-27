// Building blocks for the screens. Every control is sized for a thumb, works with a mouse and with the keyboard.
export function h(tag, p = {}, ...kids) {
  const e = document.createElement(tag);
  for (const k in p) { const v = p[k]; if (v === undefined || v === null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false)); return e;
}
const I = {
  play: '<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none"/>', stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor" stroke="none"/>', minus: '<path d="M6 12h12"/>', plus: '<path d="M12 6v12M6 12h12"/>', left: '<path d="M14.5 6l-6 6 6 6"/>', right: '<path d="M9.5 6l6 6-6 6"/>', down: '<path d="M6 9.5l6 6 6-6"/>', up: '<path d="M6 14.5l6-6 6 6"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', check: '<path d="M5.5 12.5l4.5 4.5 8.500-10"/>', edit: '<path d="M5 19l1-4L16.500 4.500l3 3L9 18z"/>', click: '<path d="M9 4h6l3 16H6zM12 15l5-9M7 15h10"/>', midi: '<circle cx="12" cy="12" r="8.500"/><path d="M8 12h.01M9.200 9h.01M12 8h.01M14.800 9h.01M16 12h.01" stroke-width="2.200"/>', panic: '<path d="M8.300 3.500h7.400l4.800 4.800v7.400l-4.800 4.800H8.300l-4.800-4.800V8.300zM12 7.500v5.500M12 16.200h.01"/>',
  split: '<path d="M5 8v8M8.500 5.500v13M15.500 5.500v13M19 8v8M12 3v18" />', list: '<path d="M9 7h11M9 12h11M9 17h11M4.500 7h.01M4.500 12h.01M4.500 17h.01"/>', copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M15.500 8.500v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>', trash: '<path d="M5 7h14M9.500 7V4.500h5V7M7 7l1 12.500h8L17 7"/>', drag: '<path d="M8 8h8M8 12h8M8 16h8"/>', lock: '<rect x="6" y="11" width="12" height="8.500" rx="2"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>',
  fadein: '<path d="M4 18L20 6v12z"/>', fadeout: '<path d="M4 6v12h16z"/>', bt: '<path d="M7.500 8l9 8-4.500 4V4l4.500 4-9 8"/>', wave: '<path d="M3 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>', undo: '<path d="M8.500 5L5 8.500 8.500 12M5 8.500h9a5 5 0 0 1 0 10H9"/>',
};
export const icon = (n, c = '') => h('span', { class: 'ic ' + c, 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I[n] || ''}</svg>` });
export const btn = ({ label, icon: ic, title, cls = '', on, onclick, disabled, id }) => h('button', { type: 'button', id, class: 'btn ' + cls + (on ? ' on' : '') + (!label ? ' sq' : ''), 'aria-label': title || label, title: title && !label ? title : undefined, disabled, 'aria-pressed': on === undefined ? undefined : String(!!on), onclick }, ic ? icon(ic) : null, label ? h('span', { text: label }) : null);
/** Repeats while held. */
export function hold(el, f) { let t; const go = d => { f(); t = setTimeout(() => go(70), d); }, end = () => clearTimeout(t); el.addEventListener('pointerdown', e => { if (e.button) return; el.setPointerCapture?.(e.pointerId); go(420); }); for (const x of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(x, end); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }); return el; }
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** A dial. get and set work in real units; curve > 1 gives the low end more room; log uses equal ratios. */
export function knob({ label, get, set, min = 0, max = 1, def, fmt = v => Math.round(v * 100) + '%', log, step, bi, color }) {
  const to = v => (log ? Math.log(Math.max(min, v) / min) / Math.log(max / min) : (v - min) / (max - min)), from = x => { let v = log ? min * Math.pow(max / min, x) : min + x * (max - min); if (step) v = Math.round(v / step) * step; return clamp(+v.toPrecision(5), min, max); };
  const A = 135, arc = (a, b) => { const p = d => { const r = (d - 90) * Math.PI / 180; return `${(28 + 23 * Math.cos(r)).toFixed(2)} ${(28 + 23 * Math.sin(r)).toFixed(2)}`; }; return `M${p(a)}A23 23 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${p(b)}`; };
  const dial = h('div', { class: 'dial', tabindex: '0', role: 'slider', 'aria-label': label, style: color ? `--kc:${color}` : '' }), val = h('output', { class: 'kv' }), el = h('div', { class: 'knob' }, dial, h('span', { class: 'kl', text: label }), val);
  let x = 0; const draw = () => { x = clamp(to(get()), 0, 1); const a = -A + 2 * A * x, z = bi ? 0 : -A; dial.innerHTML = `<svg viewBox="0 0 56 56"><path class="kt" d="${arc(-A, A)}"/>${Math.abs(a - z) > 1 ? `<path class="ka" d="${arc(z, a)}"/>` : ''}<circle class="kb" cx="28" cy="28" r="16"/><path class="kp" d="M28 16v6" transform="rotate(${a.toFixed(1)} 28 28)"/></svg>`; val.textContent = fmt(get()); dial.setAttribute('aria-valuetext', val.textContent); dial.setAttribute('aria-valuenow', x.toFixed(2)); };
  const put = v => { set(v); draw(); };
  let st = null, last = 0;
  dial.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); dial.focus({ preventScroll: true }); dial.setPointerCapture(e.pointerId); const now = Date.now(); if (now - last < 300 && def !== undefined) { put(def); last = 0; return; } last = now; st = { y: e.clientY, x: e.clientX, v: x }; });
  dial.addEventListener('pointermove', e => { if (!st) return; const d = (st.y - e.clientY + (e.clientX - st.x) * .6) / (e.shiftKey ? 900 : 190); if (Math.abs(d) > .012) last = 0; put(from(clamp(st.v + d, 0, 1))); });
  for (const t of ['pointerup', 'pointercancel']) dial.addEventListener(t, () => { st = null; });
  dial.addEventListener('wheel', e => { if (document.activeElement !== dial) return; e.preventDefault(); put(from(clamp(x - Math.sign(e.deltaY) * .02, 0, 1))); }, { passive: false });
  dial.addEventListener('keydown', e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); put(step ? clamp(get() + d * step, min, max) : from(clamp(x + d * (e.shiftKey ? .002 : .01), 0, 1))); } else if ((e.key === 'Delete' || e.key === 'Backspace') && def !== undefined) put(def); });
  draw(); el.draw = draw; return el;
}
/** Upright fader with an optional level light beside it. */
export function fader({ label, get, set, def = .8, fmt = v => Math.round(v * 100) + '%', bi, color }) {
  const fill = h('i', { class: 'ff' }), cap = h('i', { class: 'fc' }), mt = h('i', { class: 'fm' }), tr = h('div', { class: 'ft', tabindex: '0', role: 'slider', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', style: color ? `--kc:${color}` : '' }, h('i', { class: 'fg' }), fill, mt, cap), val = h('output', { class: 'kv' });
  const draw = () => { const v = clamp(get(), 0, 1); tr.style.setProperty('--v', v); if (bi) { fill.style.bottom = Math.min(.5, v) * 100 + '%'; fill.style.height = Math.abs(v - .5) * 100 + '%'; } val.textContent = fmt(v); tr.setAttribute('aria-valuenow', Math.round(v * 100)); tr.setAttribute('aria-valuetext', val.textContent); };
  const put = v => { set(clamp(v, 0, 1)); draw(); }; let st = null, last = 0;
  tr.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); tr.setPointerCapture(e.pointerId); const n = Date.now(); if (n - last < 300) { put(def); last = 0; return; } last = n; st = { y: e.clientY, v: get(), hh: tr.clientHeight - 28 }; });
  tr.addEventListener('pointermove', e => { if (st) { const d = (st.y - e.clientY) / st.hh; if (Math.abs(d) > .02) last = 0; put(st.v + d); } }); for (const t of ['pointerup', 'pointercancel']) tr.addEventListener(t, () => { st = null; });
  tr.addEventListener('keydown', e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); put(get() + d * .02); } });
  draw(); return { el: tr, val, draw, meter: v => mt.style.setProperty('--m', clamp(1 + 20 * Math.log10(v + 1e-6) / 48, 0, 1).toFixed(3)) };
}
export function seg({ options, get, set, label, cls = '' }) {
  const el = h('div', { class: 'seg ' + cls, role: 'group', 'aria-label': label }), bs = options.map(([v, t, extra]) => h('button', { type: 'button', title: extra, onclick: () => { set(v); draw(); } }, t)); el.append(...bs);
  const draw = () => bs.forEach((b, i) => { const on = options[i][0] === get(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); draw(); el.draw = draw; return el;
}
export function toggle({ label, get, set, note }) {
  const st = h('span', { class: 'ts' }), el = h('button', { type: 'button', class: 'tog', role: 'switch', onclick: () => { set(!get()); draw(); } }, h('span', { class: 'tl' }, h('b', { text: label }), note ? h('small', { text: note }) : null), h('span', { class: 'tw' }, h('i')), st);
  const draw = () => { el.classList.toggle('on', get()); el.setAttribute('aria-checked', !!get()); st.textContent = get() ? 'On' : 'Off'; }; draw(); el.draw = draw; return el;
}
export function stepper({ label, get, set, min, max, step = 1, fmt = v => String(v) }) {
  const val = h('output', { text: fmt(get()) }), go = d => { set(clamp(+(get() + d * step).toFixed(3), min, max)); draw(); }, draw = () => { val.textContent = fmt(get()); };
  const el = h('div', { class: 'stp' }, h('span', { class: 'lab', text: label }), h('div', { class: 'stb' }, hold(btn({ icon: 'minus', title: label + ' down' }), () => go(-1)), val, hold(btn({ icon: 'plus', title: label + ' up' }), () => go(1)))); el.draw = draw; return el;
}
export const field = (label, ...kids) => h('div', { class: 'field' }, h('span', { class: 'lab', text: label }), ...kids);
export function card(title, ...kids) { let extra = null; if (kids[0] && kids[0].cardHead) extra = kids.shift().cardHead; return h('section', { class: 'card' }, title ? h('header', {}, h('h3', { text: title }), extra) : null, ...kids); }
export const row = (...k) => h('div', { class: 'row' }, ...k);
export const help = t => h('p', { class: 'help', text: t });

const stack = [];
export function sheet(title, build, { wide, onclose } = {}) {
  const back = document.activeElement, body = h('div', { class: 'sb' }), close = () => { const i = stack.indexOf(close); if (i < 0) return; stack.splice(i, 1); scrim.remove(); onclose?.(); back?.focus?.({ preventScroll: true }); };
  const scrim = h('div', { class: 'scrim', onpointerdown: e => { if (e.target === scrim) close(); } }, h('div', { class: 'sheet' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' }, h('div', { class: 'sh' }, h('h2', { text: title }), btn({ icon: 'close', title: 'Close', cls: 'ghost', onclick: () => close() })), body));
  body.append(...[build(close)].flat().filter(Boolean)); stack.push(close); document.body.append(scrim); scrim.firstChild.focus({ preventScroll: true }); return close;
}
export const topSheet = () => stack[stack.length - 1];
export function pick(title, groups, cur, onpick) {
  sheet(title, close => groups.map(g => [g.title ? h('h4', { class: 'gt', text: g.title }) : null, h('div', { class: 'picks' }, g.items.map(o => h('button', { type: 'button', class: 'pick' + (o.id === cur ? ' on' : ''), 'aria-pressed': String(o.id === cur), onclick: () => { close(); onpick(o.id); } }, h('b', { text: o.name }), o.note ? h('small', { text: o.note }) : null, o.id === cur ? icon('check') : null)))]).flat());
}
export const pickBtn = (label, text, onclick) => h('button', { type: 'button', class: 'btn pb', 'aria-label': `${label}: ${text}`, onclick }, h('span', { text }), icon('down'));
export function ask(title, value, action, done, placeholder = '') {
  sheet(title, close => { const i = h('input', { type: 'text', class: 'txt', value, placeholder, maxlength: '60', 'aria-label': title, onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') go(); if (e.key === 'Escape') close(); } }), go = () => { const v = i.value.trim(); if (!v) return i.focus(); close(); done(v); }; setTimeout(() => { i.focus(); i.select(); }, 30); return [i, row(btn({ label: 'Cancel', cls: 'ghost grow', onclick: close }), btn({ label: action, cls: 'main grow', onclick: go }))]; });
}
export const confirm = (title, text, action, yes) => sheet(title, close => [help(text), row(btn({ label: 'Cancel', cls: 'ghost grow', onclick: close }), btn({ label: action, cls: 'danger grow', onclick: () => { close(); yes(); } }))]);
let tt; export function toast(text) { document.querySelector('.toast')?.remove(); const t = h('div', { class: 'toast', role: 'status', text }); document.body.append(t); clearTimeout(tt); tt = setTimeout(() => t.remove(), 3500); }

/** A piano. With play it can be played by touch, several fingers at once; without it, it is a map of the trigger range. */
export function piano({ lo, hi, play, stop, range, label }) {
  const el = h('div', { class: 'piano' + (play ? ' live' : ''), role: play ? 'group' : 'img', 'aria-label': label }), keys = {}, whites = []; for (let n = lo; n <= hi; n++) if (![1, 3, 6, 8, 10].includes(n % 12)) whites.push(n);
  const w = 100 / whites.length; whites.forEach((n, i) => { const k = keys[n] = h('i', { class: 'wk', 'data-n': n, style: `left:${i * w}%;width:${w}%` }, n % 12 === 0 ? h('span', { text: 'C' + (n / 12 - 1) }) : null); el.append(k); });
  whites.forEach((n, i) => { if (n + 1 <= hi && [0, 2, 5, 7, 9].includes(n % 12)) { const k = keys[n + 1] = h('i', { class: 'bk', 'data-n': n + 1, style: `left:${(i + 1) * w - w * .3}%;width:${w * .6}%` }); el.append(k); } });
  el.setRange = (a, b) => { for (const n in keys) keys[n].classList.toggle('out', +n < a || +n > b); }; if (range) el.setRange(...range);
  let lit = []; el.light = a => { if (a.join() === lit.join()) return; for (const n of lit) keys[n]?.classList.remove('lit'); lit = a; for (const n of lit) keys[n]?.classList.add('lit'); };
  if (play) {
    const f = new Map(), at = e => { const k = document.elementFromPoint(e.clientX, e.clientY); return k && k.parentElement === el ? k : k?.parentElement?.parentElement === el ? k.parentElement : null; }, vel = (k, e) => { const r = k.getBoundingClientRect(); return .45 + .55 * clamp((e.clientY - r.top) / r.height, 0, 1); };
    el.addEventListener('pointerdown', e => { const k = at(e); if (!k) return; e.preventDefault(); el.setPointerCapture(e.pointerId); const n = +k.dataset.n; f.set(e.pointerId, n); play(n, vel(k, e)); });
    el.addEventListener('pointermove', e => { if (!f.has(e.pointerId)) return; const k = at(e); if (!k) return; const n = +k.dataset.n, o = f.get(e.pointerId); if (n !== o) { f.set(e.pointerId, n); play(n, vel(k, e)); stop(o); } });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, e => { if (f.has(e.pointerId)) { stop(f.get(e.pointerId)); f.delete(e.pointerId); } });
  }
  return el;
}
