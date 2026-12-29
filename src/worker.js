// API do Rolo. Arquivos estáticos são servidos direto pelo Cloudflare; só /api/* passa por aqui.
const SESSION_DAYS = 365;
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60_000;
const MAX_PHOTO = 4_000_000;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

// ---------- validação ----------
const text = (v, max, label, required = false) => {
  const s = String(v ?? '').trim();
  if (required && !s) throw bad(`Preencha: ${label}.`);
  if (s.length > max) throw bad(`${label}: texto muito longo.`);
  return s;
};
const money = (v, label, min = 0) => {
  if (!Number.isInteger(v) || v < min || v > 1e11) throw bad(`Valor inválido: ${label}.`);
  return v;
};
const date = (v, label) => {
  const ok = typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v);
  const d = ok ? new Date(v + 'T00:00:00Z') : null;
  if (!d || isNaN(d) || d.toISOString().slice(0, 10) !== v) throw bad(`Data inválida: ${label}.`);
  // Folga de um dia por causa do fuso horário.
  if (d.getTime() > Date.now() + 86_400_000) throw bad(`${label} não pode ser no futuro.`);
  return v;
};
const oneOf = (v, list, label) => {
  if (!list.includes(v)) throw bad(`Opção inválida: ${label}.`);
  return v;
};
const uuid = (v) => {
  if (typeof v !== 'string' || !/^[0-9a-f-]{36}$/.test(v)) throw bad('Identificador inválido.');
  return v;
};

function itemFields(b) {
  const status = oneOf(b.status, ['prep', 'ready', 'sold'], 'situação');
  const sold = status === 'sold';
  const f = {
    name: text(b.name, 120, 'Nome', true),
    category: text(b.category, 60, 'Categoria'),
    notes: text(b.notes, 4000, 'Observações'),
    status,
    purchase_price: money(b.purchase_price, 'valor pago'),
    purchase_date: date(b.purchase_date, 'Data da compra'),
    target_price: b.target_price == null ? null : money(b.target_price, 'valor-alvo'),
    sold_price: sold ? money(b.sold_price, 'valor recebido') : null,
    sold_date: sold ? date(b.sold_date, 'Data da venda') : null,
  };
  if (sold && f.sold_date < f.purchase_date) throw bad('A venda não pode ser antes da compra.');
  return f;
}
const costFields = (b) => ({
  kind: text(b.kind, 40, 'Tipo de custo', true),
  description: text(b.description, 200, 'Descrição'),
  amount: money(b.amount, 'custo', 1),
  date: date(b.date, 'Data do custo'),
});
const cashFields = (b) => ({
  kind: oneOf(b.kind, ['deposit', 'withdraw', 'expense'], 'tipo'),
  description: text(b.description, 200, 'Descrição'),
  amount: money(b.amount, 'valor', 1),
  date: date(b.date, 'Data'),
});

// OR IGNORE + id gerado no celular: se a internet cair e o app reenviar, não duplica.
function insert(db, table, row) {
  const k = Object.keys(row);
  return db.prepare(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')}) ON CONFLICT(id) DO NOTHING`)
    .bind(...Object.values(row));
}
async function update(db, table, id, row) {
  const r = await db.prepare(`UPDATE ${table} SET ${Object.keys(row).map((k) => k + '=?').join(',')} WHERE id=?`)
    .bind(...Object.values(row), id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Registro não encontrado.');
}

async function snapshot(db) {
  const [items, costs, photos, cash] = await db.batch([
    db.prepare('SELECT * FROM items ORDER BY created_at DESC'),
    db.prepare('SELECT * FROM costs ORDER BY date, created_at'),
    db.prepare('SELECT id, item_id FROM photos ORDER BY position, id'),
    db.prepare('SELECT * FROM cash ORDER BY date, created_at'),
  ]);
  return { items: items.results, costs: costs.results, photos: photos.results, cash: cash.results };
}

// ---------- acesso ----------
const cookieToken = (req) => /(?:^|;\s*)rolo=([0-9a-f]{64})/.exec(req.headers.get('cookie') || '')?.[1];
const setCookie = (value, maxAge) => ({
  'set-cookie': `rolo=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`,
});
async function isAuthed(req, db) {
  const token = cookieToken(req);
  if (!token) return false;
  return !!(await db.prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?')
    .bind(await sha256(token), Date.now()).first());
}
async function startSession(db) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at<?').bind(now),
    db.prepare('INSERT INTO sessions VALUES (?,?)').bind(await sha256(token), now + SESSION_DAYS * 86_400_000),
  ]);
  return json({ ok: true }, 200, setCookie(token, SESSION_DAYS * 86_400));
}
// O celular já manda a senha derivada (PBKDF2); aqui só guardamos o hash dela.
const derivedKey = (b) => {
  if (typeof b.key !== 'string' || !/^[0-9a-f]{64}$/.test(b.key)) throw bad('Senha inválida.');
  return b.key;
};

async function publicRoutes(req, db, route) {
  if (route === 'GET session') {
    const auth = await db.prepare('SELECT salt FROM auth').first();
    return json({ configured: !!auth, salt: auth?.salt ?? null, authed: await isAuthed(req, db) });
  }
  if (route === 'POST setup') {
    const b = await req.json();
    if (typeof b.salt !== 'string' || !/^[0-9a-f]{32}$/.test(b.salt)) throw bad('Dados inválidos.');
    const r = await db.prepare('INSERT INTO auth VALUES (1,?,?) ON CONFLICT(id) DO NOTHING')
      .bind(b.salt, await sha256(derivedKey(b))).run();
    if (!r.meta.changes) throw new HttpError(409, 'A senha já foi criada. Recarregue e entre com ela.');
    return startSession(db);
  }
  if (route === 'POST login') {
    const key = derivedKey(await req.json());
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    const now = Date.now();
    // Conta a tentativa antes de conferir, para pedidos simultâneos não furarem o limite.
    const a = await db.prepare(
      `INSERT INTO login_attempts VALUES (?1,1,?2) ON CONFLICT(ip) DO UPDATE SET
       fails = CASE WHEN last_at < ?3 THEN 1 ELSE fails + 1 END, last_at = ?2 RETURNING fails`)
      .bind(ip, now, now - LOCK_MS).first();
    if (a.fails > MAX_FAILS) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos.');
    const auth = await db.prepare('SELECT key_hash FROM auth').first();
    if (!auth || auth.key_hash !== (await sha256(key))) throw new HttpError(401, 'Senha errada.');
    await db.prepare('DELETE FROM login_attempts WHERE ip=?').bind(ip).run();
    return startSession(db);
  }
  if (route === 'POST logout') {
    const token = cookieToken(req);
    if (token) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, setCookie('', 0));
  }
  return null;
}

// ---------- rotas com login ----------
async function privateRoutes(req, env, ctx, [res, id, sub]) {
  const db = env.DB;
  const m = req.method;
  const now = Date.now();
  if (id) uuid(id);

  if (res === 'photos' && id && m === 'GET') {
    const thumb = new URL(req.url).searchParams.has('t');
    const body = await env.PHOTOS.get(`${id}/${thumb ? 'thumb' : 'full'}`, { type: 'stream', cacheTtl: 86_400 });
    if (!body) throw new HttpError(404, 'Foto não encontrada.');
    return new Response(body, {
      headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable' },
    });
  }

  if (res === 'data' && m === 'GET') { /* só devolve o retrato abaixo */ }
  else if (res === 'items' && !id && m === 'POST') {
    const b = await req.json();
    const itemId = uuid(b.id);
    const costs = Array.isArray(b.costs) ? b.costs.slice(0, 50) : [];
    await db.batch([
      insert(db, 'items', { id: itemId, ...itemFields(b), created_at: now }),
      ...costs.map((c) => insert(db, 'costs', { id: uuid(c.id), item_id: itemId, ...costFields(c), created_at: now })),
    ]);
  } else if (res === 'items' && id && !sub && m === 'PUT') {
    const current = await db.prepare('SELECT * FROM items WHERE id=?').bind(id).first();
    if (!current) throw new HttpError(404, 'Produto não encontrado.');
    await update(db, 'items', id, itemFields({ ...current, ...(await req.json()) }));
  } else if (res === 'items' && id && !sub && m === 'DELETE') {
    const photos = await db.prepare('SELECT id FROM photos WHERE item_id=?').bind(id).all();
    await db.batch(['costs', 'photos'].map((t) => db.prepare(`DELETE FROM ${t} WHERE item_id=?`).bind(id))
      .concat(db.prepare('DELETE FROM items WHERE id=?').bind(id)));
    ctx.waitUntil(Promise.all(photos.results.map((p) => dropPhoto(env, p.id))));
  } else if (res === 'items' && sub === 'costs' && m === 'POST') {
    const b = await req.json();
    await insert(db, 'costs', { id: uuid(b.id), item_id: id, ...costFields(b), created_at: now }).run();
  } else if (res === 'items' && sub === 'photos' && m === 'POST') {
    if (Number(req.headers.get('content-length')) > MAX_PHOTO) throw bad('Foto muito grande.');
    const form = await req.formData();
    const photoId = uuid(form.get('id'));
    const [full, thumb] = [form.get('full'), form.get('thumb')];
    if (!(full instanceof File) || !(thumb instanceof File) || full.size + thumb.size > MAX_PHOTO) throw bad('Foto inválida.');
    if (!(await db.prepare('SELECT 1 FROM items WHERE id=?').bind(id).first())) throw new HttpError(404, 'Produto não encontrado.');
    await Promise.all([
      env.PHOTOS.put(`${photoId}/full`, await full.arrayBuffer()),
      env.PHOTOS.put(`${photoId}/thumb`, await thumb.arrayBuffer()),
    ]);
    await db.prepare(`INSERT INTO photos SELECT ?1, ?2, COALESCE(MAX(position),0)+1 FROM photos WHERE item_id=?2
      ON CONFLICT(id) DO NOTHING`).bind(photoId, id).run();
  } else if (res === 'photos' && sub === 'cover' && m === 'POST') {
    await db.prepare(`UPDATE photos SET position = (SELECT MIN(p.position)-1 FROM photos p WHERE p.item_id = photos.item_id) WHERE id=?`)
      .bind(id).run();
  } else if (res === 'photos' && id && !sub && m === 'DELETE') {
    await db.prepare('DELETE FROM photos WHERE id=?').bind(id).run();
    ctx.waitUntil(dropPhoto(env, id));
  } else if (res === 'costs' && id && m === 'PUT') {
    await update(db, 'costs', id, costFields(await req.json()));
  } else if (res === 'cash' && !id && m === 'POST') {
    const b = await req.json();
    await insert(db, 'cash', { id: uuid(b.id), ...cashFields(b), created_at: now }).run();
  } else if (res === 'cash' && id && m === 'PUT') {
    await update(db, 'cash', id, cashFields(await req.json()));
  } else if ((res === 'costs' || res === 'cash') && id && m === 'DELETE') {
    await db.prepare(`DELETE FROM ${res} WHERE id=?`).bind(id).run();
  } else throw new HttpError(404, 'Rota não encontrada.');

  return json(await snapshot(db));
}
const dropPhoto = (env, id) => Promise.all([env.PHOTOS.delete(`${id}/full`), env.PHOTOS.delete(`${id}/thumb`)]);

export default {
  async fetch(req, env, ctx) {
    try {
      const url = new URL(req.url);
      const parts = url.pathname.replace(/^\/api\//, '').split('/').filter(Boolean);
      const origin = req.headers.get('origin');
      if (req.method !== 'GET' && origin && new URL(origin).host !== url.host) throw new HttpError(403, 'Origem não permitida.');
      const open = await publicRoutes(req, env.DB, `${req.method} ${parts.join('/')}`);
      if (open) return open;
      if (!(await isAuthed(req, env.DB))) throw new HttpError(401, 'Entre de novo com sua senha.');
      return await privateRoutes(req, env, ctx, parts);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (e instanceof SyntaxError) return json({ error: 'Pedido inválido.' }, 400);
      console.error(e);
      return json({ error: 'Deu erro no servidor. Tente de novo.' }, 500);
    }
  },
};
