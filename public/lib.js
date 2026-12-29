// Conversa com o servidor, formatação e preparo de fotos.
export async function api(method, path, body) {
  const form = body instanceof FormData;
  let res;
  try {
    res = await fetch('/api/' + path, {
      method,
      headers: body && !form ? { 'content-type': 'application/json' } : {},
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new Error('Sem conexão. Confira a internet e tente de novo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Não deu certo. Tente de novo.'), { status: res.status });
  return data;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
/** A senha nunca sai do celular: só vai para o servidor uma chave derivada dela. */
export async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bytes = Uint8Array.from(salt.match(/../g), (h) => parseInt(h, 16));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes, iterations: 310_000 }, base, 256));
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
export const R = (c) => brl.format((c + 0) / 100).replace('-', '−');
export const signed = (c) => (c > 0 ? '+' : '') + R(c);
export const digits = (c) => num.format(c / 100);
export const short = (c) => compact.format(c / 100).replace('-', '−');
export const pct = (x) => (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 }).replace('-', '−') + '%';
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const days = (n) => plural(n, 'dia', 'dias');

const dt = (s) => new Date(s + 'T12:00:00');
const f = (o) => { const x = new Intl.DateTimeFormat('pt-BR', o); return (s) => x.format(dt(s)).replace(/\./g, ''); };
export const dateFull = f({ day: '2-digit', month: '2-digit', year: 'numeric' });
export const dateShort = f({ day: '2-digit', month: '2-digit' });
const weekday = f({ weekday: 'long' });
const month = f({ month: 'long', year: 'numeric' });
const mon = f({ month: 'short' });
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const cap1 = cap;
export function periodName(kind, p) {
  if (kind === 'day') return `${cap(weekday(p.from))}, ${dateShort(p.from)}`;
  if (kind === 'week') return `${dateShort(p.from)} a ${dateShort(p.to)}`;
  return cap(month(p.from));
}
export const periodTick = (kind, p) => (kind === 'month' ? mon(p.from) : dateShort(p.from));

/** Reduz a foto no próprio celular: uma versão boa e uma miniatura. */
export async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Não consegui abrir essa foto. Tente outra.'); });
    const at = async (max, q) => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
      if (!blob) throw new Error('Não consegui preparar essa foto. Tente outra.');
      return blob;
    };
    const full = await at(1600, 0.82), thumb = await at(320, 0.75);
    return { id: crypto.randomUUID(), full, thumb, url: URL.createObjectURL(thumb) };
  } finally { URL.revokeObjectURL(url); }
}
export function photoForm(p) {
  const fd = new FormData();
  fd.append('id', p.id);
  fd.append('full', p.full, 'full.jpg');
  fd.append('thumb', p.thumb, 'thumb.jpg');
  return fd;
}
