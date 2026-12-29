// Todas as contas do app ficam aqui, sem tela no meio, para poderem ser testadas (test/calc.test.js).
const utc = (s) => Date.parse(s + 'T00:00:00Z');
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86_400_000;

export function today(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
export const addDays = (s, n) => iso(utc(s) + n * DAY);
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / DAY);

/** Período (dia, semana seg–dom, mês ou ano) que contém a data. */
export function period(kind, d) {
  if (kind === 'day') return { from: d, to: d };
  if (kind === 'week') {
    const from = addDays(d, -((new Date(utc(d)).getUTCDay() + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  if (kind === 'year') return { from: d.slice(0, 4) + '-01-01', to: d.slice(0, 4) + '-12-31' };
  const [y, m] = d.split('-').map(Number);
  return { from: d.slice(0, 7) + '-01', to: iso(Date.UTC(y, m, 0)) };
}
export function shift(kind, d, n) {
  if (kind === 'day') return addDays(d, n);
  if (kind === 'week') return addDays(period('week', d).from, 7 * n);
  const [y, m] = d.split('-').map(Number);
  return iso(Date.UTC(y, m - 1 + n, 1));
}

/** Junta custos e fotos em cada produto e calcula custo total, lucro e dias em estoque. */
export function build(raw, now = today()) {
  const costs = Map.groupBy ? Map.groupBy(raw.costs, (c) => c.item_id) : group(raw.costs);
  const photos = Map.groupBy ? Map.groupBy(raw.photos, (p) => p.item_id) : group(raw.photos);
  const items = raw.items.map((i) => {
    const own = costs.get(i.id) || [];
    const extra = own.reduce((s, c) => s + c.amount, 0);
    const total = i.purchase_price + extra;
    const sold = i.status === 'sold';
    return {
      ...i, costs: own, photos: (photos.get(i.id) || []).map((p) => p.id), extra, total, sold,
      profit: sold ? i.sold_price - total : null,
      expected: i.target_price == null ? null : i.target_price - total,
      days: Math.max(0, diffDays(i.purchase_date, sold ? i.sold_date : now)),
    };
  });
  // Trocas: liga o produto que saiu aos que entraram no lugar dele.
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const i of items) { i.trade = i.sold && i.trade_cash != null; i.received = []; i.origin = null; }
  for (const i of items) if (i.trade_from && byId.has(i.trade_from)) { i.origin = byId.get(i.trade_from); i.origin.received.push(i); }
  return { items, cash: raw.cash, ledger: ledger(items, raw.cash) };
}
function group(rows) {
  const m = new Map();
  for (const r of rows) m.set(r.item_id, [...(m.get(r.item_id) || []), r]);
  return m;
}

/** Extrato: tudo que entrou (+) ou saiu (−) do caixa, do mais novo para o mais antigo. */
function ledger(items, cash) {
  const rows = [];
  for (const i of items) {
    // Produto que veio de troca não tirou dinheiro do caixa: foi pago com o outro produto.
    if (!i.origin) rows.push({ key: 'b' + i.id, type: 'purchase', date: i.purchase_date, amount: -i.purchase_price, label: i.name, itemId: i.id, at: i.created_at });
    for (const c of i.costs) rows.push({ key: 'c' + c.id, type: 'cost', date: c.date, amount: -c.amount, label: `${c.kind} · ${i.name}`, itemId: i.id, at: c.created_at });
    if (i.trade) rows.push({ key: 's' + i.id, type: i.trade_cash < 0 ? 'tradeOut' : 'tradeIn', date: i.sold_date, amount: i.trade_cash, label: i.name, itemId: i.id, at: i.created_at });
    else if (i.sold) rows.push({ key: 's' + i.id, type: 'sale', date: i.sold_date, amount: i.sold_price, label: i.name, itemId: i.id, at: i.created_at });
  }
  for (const c of cash) rows.push({ key: 'x' + c.id, type: c.kind, date: c.date, amount: c.kind === 'deposit' ? c.amount : -c.amount, label: c.description, cash: c, at: c.created_at });
  return rows.sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
}

/** Resumo do período. Lucro conta no dia da venda; despesa geral desconta no dia em que aconteceu. */
export function summary(data, { from, to }) {
  const t = { tradeIn: 0, tradeOut: 0, purchase: 0, cost: 0, sale: 0, deposit: 0, withdraw: 0, expense: 0 };
  let opening = 0;
  for (const r of data.ledger) {
    if (r.date < from) opening += r.amount;
    else if (r.date <= to) t[r.type] += Math.abs(r.amount);
  }
  const sold = data.items.filter((i) => i.sold && i.sold_date >= from && i.sold_date <= to)
    .sort((a, b) => (a.sold_date < b.sold_date ? 1 : a.sold_date > b.sold_date ? -1 : b.created_at - a.created_at));
  const salesProfit = sold.reduce((s, i) => s + i.profit, 0);
  const revenue = sold.reduce((s, i) => s + i.sold_price, 0); // inclui o valor dos produtos recebidos em troca
  const trades = sold.filter((i) => i.trade).length;
  const inflow = t.sale + t.tradeIn;
  const outflow = t.purchase + t.cost + t.expense + t.tradeOut;
  return {
    ...t, sold, count: sold.length, trades, sales: sold.length - trades, inflow, outflow, moved: inflow + outflow,
    salesProfit, profit: salesProfit - t.expense,
    margin: revenue ? (salesProfit - t.expense) / revenue : null,
    avgDays: sold.length ? sold.reduce((s, i) => s + i.days, 0) / sold.length : null,
    opening, closing: opening + inflow + t.deposit - outflow - t.withdraw,
  };
}

/** Onde está o dinheiro agora: caixa + estoque (pelo que custou). */
export function position(data) {
  const cash = data.ledger.reduce((s, r) => s + r.amount, 0);
  const stock = data.items.filter((i) => !i.sold);
  const stockCost = stock.reduce((s, i) => s + i.total, 0);
  const priced = stock.filter((i) => i.target_price != null);
  return {
    cash, stockCost, total: cash + stockCost, count: stock.length,
    unpriced: stock.length - priced.length,
    target: priced.reduce((s, i) => s + i.target_price, 0),
    expected: priced.reduce((s, i) => s + i.expected, 0),
  };
}

/** Vendas agrupadas por dia, semana ou mês. */
export function groupSales(items, kind) {
  const groups = [];
  const sold = items.filter((i) => i.sold).sort((a, b) => (a.sold_date < b.sold_date ? 1 : a.sold_date > b.sold_date ? -1 : b.created_at - a.created_at));
  for (const i of sold) {
    const p = period(kind, i.sold_date);
    let g = groups.at(-1);
    if (g?.from !== p.from) groups.push((g = { ...p, items: [], received: 0, profit: 0 }));
    g.items.push(i); g.received += i.sold_price; g.profit += i.profit;
  }
  return groups;
}

// ---------- cor do cartão do painel ----------
export const GOAL = 2_000_000; // R$ 20 mil, em centavos: bem verde aqui, azul acima disso
const SCALE = [[0, [214, 28, 28]], [0.35, [242, 120, 24]], [0.6, [255, 210, 31]], [1, [10, 158, 66]]];
const BLUE = [23, 70, 209];
const luminance = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
/** Vermelho em zero (ou negativo) até verde na meta; azul quando passa. O texto é preto ou branco, o que ler melhor. */
export function moneyColor(cents) {
  let rgb = BLUE;
  if (cents <= GOAL) {
    const x = Math.max(0, cents / GOAL);
    const n = Math.max(1, SCALE.findIndex(([at]) => x <= at));
    const [[a, from], [b, to]] = [SCALE[n - 1], SCALE[n]];
    rgb = from.map((v, i) => Math.round(v + (to[i] - v) * ((x - a) / (b - a))));
  }
  const l = luminance(rgb);
  const [white, black] = [1.05 / (l + 0.05), (l + 0.05) / 0.05];
  return { background: `rgb(${rgb.join(', ')})`, color: white >= black ? '#fff' : '#000', contrast: Math.max(white, black) };
}
