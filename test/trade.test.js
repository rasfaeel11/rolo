// Testa a API de trocas com o worker de verdade e um SQLite em memória. Não usa rede nem o banco publicado.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { build, summary, position, period } from '../public/calc.js';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of fs.readdirSync('migrations').sort()) db.exec(fs.readFileSync('migrations/' + f, 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  const DB = {
    prepare: (sql) => stmt(sql),
    batch: async (list) => {
      db.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.all()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  const token = 'a'.repeat(64); // sessão que só existe neste banco de teste
  db.prepare('INSERT INTO sessions VALUES (?,?)').run(createHash('sha256').update(token).digest('hex'), Date.now() + 60_000);
  const env = { DB, PHOTOS: { delete: async () => {} } };
  return async (method, path, body) => {
    const r = await worker.fetch(new Request('http://localhost/api/' + path, {
      method, headers: { cookie: 'rolo=' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
    }), env, { waitUntil() {} });
    return { status: r.status, ...(await r.json()) };
  };
}
const by = (d, id) => d.items.find((i) => i.id === id);
async function start() {
  const api = setup(), a = randomUUID(), b = randomUUID();
  await api('POST', 'cash', { id: randomUUID(), kind: 'deposit', amount: 200000, date: '2026-11-01' });
  await api('POST', 'items', { id: a, name: 'iPhone 13', status: 'ready', purchase_price: 140000, purchase_date: '2026-12-01', target_price: 190000 });
  const trade = { date: '2026-12-10', cash: 80000, items: [{ id: b, name: 'iPhone 11', value: 90000 }] };
  return { api, a, b, trade, res: await api('POST', `items/${a}/trade`, trade) };
}

test('iPhone 13 por iPhone 11 + dinheiro', async () => {
  const { res, a, b } = await start();
  assert.equal(res.status, 200);
  assert.equal(by(res, a).status, 'sold'); assert.equal(by(res, a).sold_price, 170000);
  assert.equal(by(res, b).status, 'prep'); assert.equal(by(res, b).purchase_price, 90000); assert.equal(by(res, b).purchase_date, '2026-12-10');
  const d = build(res, '2026-12-29'), p = position(d), s = summary(d, period('month', '2026-12-29'));
  assert.equal(p.cash, 140000); assert.equal(s.profit, 30000); assert.equal(p.total, 230000);
});
test('reenviar não duplica; editar corrige os dois lados', async () => {
  const { api, a, b, trade } = await start();
  assert.equal((await api('POST', `items/${a}/trade`, trade)).items.length, 2);
  let r = await api('PUT', 'items/' + b, { purchase_price: 100000, purchase_date: '2026-12-25', target_price: 130000 });
  assert.equal(by(r, a).sold_price, 180000); assert.equal(by(r, b).purchase_date, '2026-12-10');
  r = await api('PUT', 'items/' + a, { name: 'iPhone 13 Pro', sold_price: 1 });
  assert.equal(by(r, a).sold_price, 180000); assert.equal(by(r, a).trade_cash, 80000);
  r = await api('POST', `items/${a}/trade`, { date: '2026-12-11', cash: 0, items: [{ id: randomUUID(), name: 'Outro', value: 5000 }] });
  assert.equal(by(r, b), undefined); assert.equal(r.items.length, 2); assert.equal(by(r, a).sold_price, 5000);
});
test('desfazer tira o recebido do estoque, com custos', async () => {
  const { api, a, b } = await start();
  await api('POST', `items/${b}/costs`, { id: randomUUID(), kind: 'Peças', amount: 1000, date: '2026-12-12' });
  const r = await api('PUT', 'items/' + a, { status: 'ready' });
  assert.equal(r.status, 200); assert.equal(r.items.length, 1); assert.equal(r.costs.length, 0);
  assert.equal(by(r, a).trade_cash, null); assert.equal(by(r, a).sold_price, null);
  assert.equal(position(build(r)).total, 200000);
});
test('protege quando o recebido já saiu, e troca em cadeia fecha', async () => {
  const { api, a, b, trade } = await start(), c = randomUUID();
  let r = await api('POST', `items/${b}/trade`, { date: '2026-12-15', cash: -10000, items: [{ id: c, name: 'Notebook', value: 120000 }] });
  assert.equal(r.status, 200);
  const d = build(r, '2026-12-29');
  assert.equal(position(d).total, 200000 + summary(d, period('month', '2026-12-29')).profit);
  for (const [m, p, body] of [['PUT', 'items/' + a, { status: 'ready' }], ['DELETE', 'items/' + a], ['DELETE', 'items/' + c], ['POST', `items/${a}/trade`, { ...trade, date: '2026-12-20' }]]) {
    assert.equal((await api(m, p, body)).status, 400, m + p);
  }
  assert.equal((await api('GET', 'data')).items.length, 3);
});
test('recusa valores e datas sem sentido', async () => {
  const { api, a, b } = await start(), x = { id: randomUUID(), name: 'X', value: 1000 };
  const bad = [{ date: '2026-12-10', cash: 0, items: [] }, { date: '2026-11-01', cash: 0, items: [x] }, { date: '2026-12-10', cash: -5000, items: [x] },
    { date: '2026-12-10', cash: 0, items: [{ ...x, name: '' }] }, { date: '2026-12-10', cash: 0, items: [{ ...x, id: a }] }, { date: '2026-12-10', cash: 0, items: [x, x] }];
  for (const t of bad) assert.equal((await api('POST', `items/${a}/trade`, t)).status, 400, JSON.stringify(t));
  assert.equal(by(await api('GET', 'data'), b).purchase_price, 90000);
});
