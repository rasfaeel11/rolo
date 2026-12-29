// Peças reaproveitadas pelas telas.
import { html, useState, useEffect, useRef } from './vendor/preact.js';
import { digits, R, short, periodTick, periodName } from './lib.js';

const paths = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  tag: 'M4 12l8-8h7a1 1 0 0 1 1 1v7l-8 8zM15.5 8.5h.01',
  chart: 'M5 20v-7M12 20V5M19 20v-10',
  plus: 'M12 5v14M5 12h14',
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7',
  camera: 'M4 8h4l1.5-2.5h5L16 8h4v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z',
  x: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4 4',
};
export const Icon = ({ n }) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${paths[n]} /></svg>`;

export const Seg = ({ value, onChange, options, label }) => html`
  <div class="seg" role="group" aria-label=${label}>
    ${options.map(([v, t]) => html`<button type="button" aria-pressed=${String(v === value)} onClick=${() => onChange(v)}>${t}</button>`)}
  </div>`;

export const Field = ({ label, hint, children }) => html`
  <label class="field"><span>${label}</span>${children}${hint && html`<small>${hint}</small>`}</label>`;

/** Digita só números e os centavos entram sozinhos, igual app de banco. */
export const Money = ({ value, onChange, ...rest }) => html`
  <div class="money"><i>R$</i><input type="text" inputmode="numeric" autocomplete="off" placeholder="0,00" ...${rest}
    value=${value == null ? '' : digits(value)}
    onInput=${(e) => {
      const d = e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 11);
      const cents = d ? Number(d) : null;
      e.target.value = cents == null ? '' : digits(cents);
      onChange(cents);
    }} /></div>`;

/** Folha que sobe por cima da tela, com Cancelar e Salvar sempre visíveis acima do teclado. */
export function Sheet({ title, action, onSubmit, onClose, children }) {
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { await onSubmit(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return html`
    <dialog ref=${ref} class="sheet" aria-label=${title} onCancel=${(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <form onSubmit=${submit} novalidate>
        <header>
          <button type="button" class="link" disabled=${busy} onClick=${onClose}>Cancelar</button>
          <h2>${title}</h2>
          <button class="link strong" disabled=${busy}>${busy ? 'Salvando…' : action}</button>
        </header>
        <div class="sheet-body">
          ${error && html`<p class="error" role="alert">${error}</p>`}
          ${children}
        </div>
      </form>
    </dialog>`;
}

/** Apagar pede um segundo toque no próprio botão. */
export function Danger({ label, confirm, onConfirm }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return html`<button type="button" class="btn danger ${armed ? 'armed' : ''}" onClick=${() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>${armed ? confirm : label}</button>`;
}

export const Thumb = ({ item }) => item.photos[0]
  ? html`<img class="thumb" src=${`/api/photos/${item.photos[0]}?t`} alt="" loading="lazy" />`
  : html`<span class="thumb empty"><${Icon} n="tag" /></span>`;

export const Empty = ({ title, children }) => html`<div class="empty-state"><h2>${title}</h2>${children}</div>`;

function ticks(min, max) {
  const span = Math.max(max - min, 1000);
  const mag = 10 ** Math.floor(Math.log10(span / 3));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => span / s <= 4);
  const out = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(v);
  return out;
}

/** Colunas por período. Tocar numa coluna mostra os valores dela em cima do gráfico. */
export function Columns({ title, kind, points, series }) {
  const [sel, setSel] = useState(points.length - 1);
  const W = 340, H = 168, L = 40, B = 22, T = 8;
  const values = points.flatMap((p) => series.map((s) => p[s.key]));
  const tk = ticks(Math.min(0, ...values), Math.max(0, ...values));
  const [lo, hi] = [tk[0], tk.at(-1)];
  const y = (v) => T + ((hi - v) / (hi - lo)) * (H - B - T);
  const band = (W - L) / points.length;
  const bw = Math.min(18, (band - 12) / series.length - 2);
  const p = points[Math.min(sel, points.length - 1)];
  const bar = (x, v) => {
    const y0 = y(0), y1 = y(v), h = Math.abs(y1 - y0), r = Math.min(4, h), s = v >= 0 ? 1 : -1;
    return h < 0.5 ? '' : `M${x} ${y0}V${y1 + s * r}Q${x} ${y1} ${x + r} ${y1}H${x + bw - r}Q${x + bw} ${y1} ${x + bw} ${y1 + s * r}V${y0}Z`;
  };
  return html`
    <figure class="chart">
      <figcaption><b>${title}</b><span>${periodName(kind, p.range)}</span></figcaption>
      <div class="readout">${series.map((s) => html`<span><i class=${s.cls(p[s.key])}></i>${s.name} <b>${R(p[s.key])}</b></span>`)}</div>
      <svg viewBox="0 0 ${W} ${H}" role="group" aria-label=${title}>
        ${tk.map((v) => html`<line class=${v === 0 ? 'axis' : 'grid'} x1=${L} x2=${W} y1=${y(v)} y2=${y(v)} /><text x=${L - 6} y=${y(v) + 3.5} text-anchor="end">${short(v)}</text>`)}
        ${points.map((pt, i) => {
          const x0 = L + band * i + (band - series.length * (bw + 2) + 2) / 2;
          return html`<g class=${i === sel ? 'col on' : 'col'}>
            ${series.map((s, j) => html`<path class=${s.cls(pt[s.key])} d=${bar(x0 + j * (bw + 2), pt[s.key])} />`)}
            <text class="tick" x=${L + band * (i + 0.5)} y=${H - 6} text-anchor="middle">${periodTick(kind, pt.range)}</text>
            <rect class="hit" x=${L + band * i} y="0" width=${band} height=${H} tabindex="0" role="button"
              aria-label=${periodName(kind, pt.range) + ': ' + series.map((s) => `${s.name} ${R(pt[s.key])}`).join(', ')}
              onPointerEnter=${(e) => e.pointerType === 'mouse' && setSel(i)} onClick=${() => setSel(i)} onFocus=${() => setSel(i)} />
          </g>`;
        })}
      </svg>
    </figure>`;
}
