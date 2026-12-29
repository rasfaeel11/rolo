import test from 'node:test';
import assert from 'node:assert/strict';
import { build, summary, position, period, shift, groupSales, diffDays, moneyColor } from '../public/calc.js';

const item = (o) => ({ id: 'a', name: 'X', status: 'ready', purchase_price: 0, purchase_date: '2026-12-01', target_price: null, sold_price: null, sold_date: null, created_at: 1, ...o });
const raw = {
  items: [
    item({ id: 'a', status: 'sold', purchase_price: 50000, purchase_date: '2026-11-20', sold_price: 90000, sold_date: '2026-12-10', target_price: 100000 }),
    item({ id: 'b', purchase_price: 30000, purchase_date: '2026-12-05', target_price: 60000 }),
    item({ id: 'c', purchase_price: 10000, purchase_date: '2026-12-06' }),
  ],
  costs: [
    { id: '1', item_id: 'a', kind: 'Transporte', amount: 5000, date: '2026-11-21', created_at: 1 },
    { id: '2', item_id: 'b', kind: 'Peças', amount: 2000, date: '2026-12-07', created_at: 1 },
  ],
  photos: [],
  cash: [
    { id: 'd', kind: 'deposit', description: '', amount: 200000, date: '2026-11-01', created_at: 1 },
    { id: 'w', kind: 'withdraw', description: '', amount: 7000, date: '2026-12-20', created_at: 1 },
    { id: 'e', kind: 'expense', description: '', amount: 3000, date: '2026-12-21', created_at: 1 },
  ],
};
const data = build(raw, '2026-12-29');

test('lucro, custo total e dias em estoque', () => {
  const [a, b] = data.items;
  assert.equal(a.total, 55000); assert.equal(a.profit, 35000); assert.equal(a.days, 20);
  assert.equal(b.days, 24); assert.equal(b.expected, 28000); assert.equal(b.profit, null);
});
test('resumo do mês fecha com o caixa', () => {
  const s = summary(data, period('month', '2026-12-29'));
  assert.equal(s.count, 1); assert.equal(s.inflow, 90000);
  assert.equal(s.outflow, 45000); assert.equal(s.profit, 32000);
  assert.equal(s.opening, 145000); assert.equal(s.closing, 183000);
  assert.equal(s.closing, position(data).cash);
});
test('patrimônio = aportes − retiradas + lucro', () => {
  const p = position(data);
  assert.equal(p.stockCost, 42000); assert.equal(p.total, 200000 - 7000 + 32000);
  assert.equal(p.unpriced, 1); assert.equal(p.expected, 28000);
});
test('períodos: semana seg–dom, virada de ano e fevereiro', () => {
  assert.deepEqual(period('week', '2027-01-01'), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(period('week', '2026-12-27'), { from: '2026-12-21', to: '2026-12-27' });
  assert.deepEqual(period('month', '2028-02-10'), { from: '2028-02-01', to: '2028-02-29' });
  assert.equal(shift('month', '2026-12-31', 1), '2027-01-01');
  assert.equal(shift('month', '2026-03-31', -1), '2026-02-01');
  assert.equal(diffDays('2026-12-31', '2027-01-01'), 1);
});
test('vendas agrupadas', () => {
  const g = groupSales(data.items, 'week');
  assert.equal(g.length, 1); assert.equal(g[0].from, '2026-12-07'); assert.equal(g[0].profit, 35000);
});
test('troca: só a volta entra no caixa, o produto recebido vira estoque e o patrimônio fecha', () => {
  const trade = (cash, value) => build({
    items: [
      item({ id: '13', status: 'sold', purchase_price: 140000, purchase_date: '2026-12-01', sold_price: cash + value, sold_date: '2026-12-10', trade_cash: cash }),
      item({ id: '11', purchase_price: value, purchase_date: '2026-12-10', trade_from: '13' }),
    ],
    costs: [], photos: [], cash: [{ id: 'd', kind: 'deposit', amount: 200000, date: '2026-11-01', created_at: 1 }],
  }, '2026-12-29');
  const month = period('month', '2026-12-29');
  let d = trade(80000, 90000), s = summary(d, month), p = position(d);
  assert.equal(s.profit, 30000); assert.equal(s.inflow, 80000); assert.equal(s.outflow, 140000);
  assert.equal(s.trades, 1); assert.equal(s.sales, 0);
  assert.equal(p.cash, 140000); assert.equal(p.stockCost, 90000); assert.equal(p.total, 200000 + s.profit);
  assert.equal(s.closing, p.cash); assert.equal(d.items[0].received[0].id, '11'); assert.equal(d.items[1].days, 19);
  // pagando volta
  d = trade(-50000, 210000); s = summary(d, month); p = position(d);
  assert.equal(s.profit, 20000); assert.equal(s.outflow, 190000); assert.equal(s.inflow, 0);
  assert.equal(p.total, 200000 + s.profit); assert.equal(s.closing, p.cash);
});
test('cor do cartão: vermelho em zero, verde em 20 mil, azul acima, sempre legível', () => {
  const bg = (reais) => moneyColor(reais * 100).background;
  assert.equal(bg(0), 'rgb(214, 28, 28)'); assert.equal(bg(-500), bg(0));
  assert.equal(bg(20000), 'rgb(10, 158, 66)'); assert.equal(bg(12000), 'rgb(255, 210, 31)');
  assert.equal(moneyColor(2000001).background, 'rgb(23, 70, 209)'); assert.equal(bg(90000), 'rgb(23, 70, 209)');
  for (let r = 0; r <= 21000; r += 50) assert.ok(moneyColor(r * 100).contrast >= 4.5, 'R$ ' + r);
});
