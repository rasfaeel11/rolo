import { html, render, useState, useEffect, useMemo, useCallback, useRef } from './vendor/preact.js';
import { api, deriveKey, newSalt, R, signed, pct, plural, days, dateFull, dateShort, periodName, preparePhoto, photoForm } from './lib.js';
import { today, build, summary, position, period, shift, groupSales, moneyColor } from './calc.js';
import { Icon, Seg, Danger, Thumb, Empty, Columns } from './ui.js';
import { ItemForm, CostForm, SellForm, CashForm, AdjustForm, PhotoPicker } from './forms.js';

const PERIODS = [['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']];
const STATUS = { prep: 'Em preparo', ready: 'Pronto', sold: 'Vendido' };
const tone = (v) => (v < 0 ? 'bad' : v > 0 ? 'good' : '');
const go = (path) => { location.hash = '#/' + path; };

// Filtros continuam como estavam quando você sai da tela e volta.
const kept = {};
function useKept(key, initial) {
  const [v, set] = useState(key in kept ? kept[key] : initial);
  return [v, (x) => { kept[key] = x; set(x); }];
}

// ---------- entrada ----------
function Login({ session, onDone }) {
  const creating = !session.configured;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    const [p, again] = ['password', 'again'].map((n) => e.target.elements[n]?.value);
    if (creating && p.length < 8) return setError('Use pelo menos 8 caracteres.');
    if (creating && p !== again) return setError('As duas senhas estão diferentes.');
    setBusy(true); setError('');
    try {
      const salt = session.salt || newSalt();
      const key = await deriveKey(p, salt);
      await api('POST', creating ? 'setup' : 'login', { salt, key });
      onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return html`
    <main class="login">
      <img src="/icons/192.png" alt="" width="76" height="76" />
      <h1>Rolo</h1>
      <p>${creating ? 'Crie a senha do seu app. Só quem tiver ela vai ver seus números.' : 'Entre com sua senha.'}</p>
      <form onSubmit=${submit}>
        <input type="text" name="username" autocomplete="username" value="rolo" hidden />
        <label class="field"><span>Senha</span><input type="password" name="password" required autocomplete=${creating ? 'new-password' : 'current-password'} /></label>
        ${creating && html`<label class="field"><span>Repita a senha</span><input type="password" name="again" required autocomplete="new-password" /></label>`}
        ${error && html`<p class="error" role="alert">${error}</p>`}
        <button class="btn primary" disabled=${busy}>${busy ? 'Só um instante…' : creating ? 'Criar senha' : 'Entrar'}</button>
      </form>
    </main>`;
}

// ---------- painel ----------
const Row = ({ label, value, cls = '', total }) => html`<div class=${total ? 'total' : ''}><dt>${label}</dt><dd class=${cls}>${value}</dd></div>`;

const TYPES = { purchase: 'Compra', cost: 'Custo', sale: 'Venda', deposit: 'Coloquei', withdraw: 'Tirei', expense: 'Despesa', tradeIn: 'Volta de troca', tradeOut: 'Volta paga em troca' };
const outs = (s) => [s.sales || !s.trades ? plural(s.sales, 'venda', 'vendas') : '', s.trades ? plural(s.trades, 'troca', 'trocas') : ''].filter(Boolean).join(' · ');
function Moves({ rows, open }) {
  return html`<ul class="list">${rows.map((r) => html`
    <li key=${r.key}><button class="move" onClick=${() => (r.cash ? open('cash', { entry: r.cash }) : go('item/' + r.itemId))}>
      <span class="dir ${r.amount >= 0 ? 'in' : ''}"><${Icon} n=${r.amount >= 0 ? 'down' : 'up'} /></span>
      <span class="grow"><b>${r.label || TYPES[r.type]}</b><small>${TYPES[r.type]} · ${dateShort(r.date)}</small></span>
      <span class="num ${r.amount > 0 ? 'good' : ''}">${signed(r.amount)}</span></button></li>`)}</ul>`;
}

function Home({ data, open }) {
  const [kind, setKind] = useKept('home', 'month');
  const p = position(data);
  const s = summary(data, period(kind, today()));
  const oldest = data.items.filter((i) => !i.sold).sort((a, b) => b.days - a.days).slice(0, 3);
  const { background, color } = moneyColor(p.total);
  const share = p.cash > 0 && p.total > 0 ? p.cash / p.total : 0;
  if (!data.items.length && !data.cash.length) return html`
    <h1>Painel</h1>
    <${Empty} title="Bora começar">
      <p>Primeiro diga quanto você tem em caixa hoje. Depois é só lançar as compras.</p>
      <button class="btn primary" onClick=${() => open('adjust', { current: 0 })}>Informar meu caixa</button>
      <button class="btn quiet" onClick=${() => open('item')}>Lançar uma compra</button>
    <//>`;
  return html`
    <h1>Painel</h1>
    <section class="poster" style=${{ background, color }}>
      <h2>Seu dinheiro no rolo</h2>
      <p class="hero">${R(p.total)}</p>
      ${share > 0 && p.stockCost > 0 && html`<div class="split" aria-hidden="true"><i class="a" style=${{ flexGrow: share }}></i><i class="b" style=${{ flexGrow: 1 - share }}></i></div>`}
      <div class="parts">
        <a href="#/caixa"><span><i class="a"></i>Em caixa${share > 0 && p.stockCost > 0 ? ' · ' + pct(share) : ''}</span><b>${R(p.cash)}</b></a>
        <a href="#/estoque"><span><i class="b"></i>Em estoque${share > 0 && p.stockCost > 0 ? ' · ' + pct(1 - Math.round(share * 100) / 100) : ''}</span><b>${R(p.stockCost)}</b></a>
      </div>
    </section>
    ${p.cash < 0 && html`<p class="note">Seu caixa está negativo: falta lançar o dinheiro que você já tinha. <button class="link" onClick=${() => open('adjust', { current: p.cash })}>Acertar saldo</button></p>`}
    ${p.target > 0 && html`<p class="aside">Vendendo o estoque pelo alvo: <b>${R(p.target)}</b>, com lucro de <b>${R(p.expected)}</b>.${p.unpriced ? ` ${plural(p.unpriced, 'produto está', 'produtos estão')} sem alvo.` : ''}</p>`}

    <section class="card">
      <${Seg} label="Período" value=${kind} onChange=${setKind} options=${[['day', 'Hoje'], ['week', 'Semana'], ['month', 'Mês']]} />
      <div class="profit"><span>Lucro</span><b class=${tone(s.profit)}>${R(s.profit)}</b><small>${outs(s)}</small></div>
      <div class="inout">
        <div><span><${Icon} n="down" />Entrou</span><b>${R(s.inflow)}</b></div>
        <div><span><${Icon} n="up" />Saiu</span><b>${R(s.outflow)}</b></div>
      </div>
    </section>

    ${oldest.length > 0 && html`<section><h2>Há mais tempo parado</h2><ul class="list">${oldest.map((i) => html`<${ItemRow} key=${i.id} item=${i} />`)}</ul></section>`}
    ${data.ledger.length > 0 && html`<section><div class="head"><h2>Últimos movimentos</h2><a href="#/caixa">Ver caixa</a></div><${Moves} rows=${data.ledger.slice(0, 5)} open=${open} /></section>`}`;
}

// ---------- estoque ----------
const ItemRow = ({ item: i }) => html`
  <li><a class="item" href=${'#/item/' + i.id}><${Thumb} item=${i} />
    <span class="grow"><b>${i.name}</b>
      ${i.sold ? html`<small>${dateShort(i.sold_date)} · ${i.trade ? "trocado" : "vendido"} ${i.days ? "em " + days(i.days) : "no mesmo dia"}</small>`
        : html`<small><i class="dot ${i.status}"></i>${STATUS[i.status]} · ${i.days ? 'há ' + days(i.days) : 'chegou hoje'}${i.origin ? ' · veio de troca' : ''}</small>`}</span>
    <span class="num">${i.sold ? html`<b>${R(i.sold_price)}</b><small class=${tone(i.profit)}>${signed(i.profit)}</small>`
      : html`<b>${i.target_price == null ? 'Sem alvo' : R(i.target_price)}</b><small>custou ${R(i.total)}</small>`}</span></a></li>`;

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const matches = (i, q) => !q || plain(`${i.name} ${i.category} ${i.notes}`).includes(plain(q.trim()));
const Search = ({ value, onChange }) => html`<label class="search"><${Icon} n="search" /><input type="search" aria-label="Buscar produto" placeholder="Buscar produto" value=${value} onInput=${(e) => onChange(e.target.value)} /></label>`;
const SORTS = {
  old: ['Mais tempo parado', (a, b) => b.days - a.days],
  new: ['Mais recentes', (a, b) => a.days - b.days || b.created_at - a.created_at],
  value: ['Maior custo', (a, b) => b.total - a.total],
  profit: ['Maior lucro esperado', (a, b) => (b.expected ?? -Infinity) - (a.expected ?? -Infinity) || 0],
};
function Stock({ data, open }) {
  const [q, setQ] = useKept('stockQ', '');
  const [st, setSt] = useKept('stockSt', 'all');
  const [sort, setSort] = useKept('stockSort', 'old');
  const all = data.items.filter((i) => !i.sold);
  const n = (s) => all.filter((i) => i.status === s).length;
  const rows = all.filter((i) => (st === 'all' || i.status === st) && matches(i, q)).sort(SORTS[sort][1]);
  if (!all.length) return html`<h1>Estoque</h1><${Empty} title="Estoque vazio"><p>Comprou alguma coisa? Lance aqui e o app conta os dias até a venda.</p><button class="btn primary" onClick=${() => open('item')}>Lançar uma compra</button><//>`;
  return html`
    <h1>Estoque</h1>
    <${Search} value=${q} onChange=${setQ} />
    <${Seg} label="Situação" value=${st} onChange=${setSt} options=${[['all', `Todos ${all.length}`], ['prep', `Em preparo ${n('prep')}`], ['ready', `Prontos ${n('ready')}`]]} />
    <div class="head"><span class="muted">${plural(rows.length, 'produto', 'produtos')} · custo ${R(rows.reduce((s, i) => s + i.total, 0))}</span>
      <select class="mini" aria-label="Ordenar" value=${sort} onChange=${(e) => setSort(e.target.value)}>${Object.entries(SORTS).map(([k, [t]]) => html`<option value=${k}>${t}</option>`)}</select></div>
    ${rows.length ? html`<ul class="list">${rows.map((i) => html`<${ItemRow} key=${i.id} item=${i} />`)}</ul>` : html`<p class="muted center">Nenhum produto com esse filtro.</p>`}`;
}

// ---------- vendas ----------
const RANGES = [['all', 'Todo o período'], ['day', 'Hoje'], ['week', 'Esta semana'], ['month', 'Este mês'], ['last', 'Mês passado'], ['year', 'Este ano']];
function Sales({ data }) {
  const [q, setQ] = useKept('salesQ', '');
  const [kind, setKind] = useKept('salesKind', 'day');
  const [range, setRange] = useKept('salesRange', 'all');
  const [way, setWay] = useKept('salesWay', 'all');
  const anyTrade = data.items.some((i) => i.trade);
  const now = today();
  const r = range === 'all' ? null : range === 'last' ? period('month', shift('month', now, -1)) : period(range, now);
  const any = data.items.some((i) => i.sold);
  if (!any) return html`<h1>Vendas</h1><${Empty} title="Nenhuma venda ainda"><p>Quando vender, abra o produto no estoque e toque em “Vendi ou troquei”.</p><a class="btn primary" href="#/estoque">Ir para o estoque</a><//>`;
  const rows = data.items.filter((i) => i.sold && (way === 'all' || !anyTrade || i.trade === (way === 'trade')) && matches(i, q) && (!r || (i.sold_date >= r.from && i.sold_date <= r.to)));
  const sum = (k) => rows.reduce((s, i) => s + i[k], 0);
  return html`
    <h1>Vendas</h1>
    <${Search} value=${q} onChange=${setQ} />
    <${Seg} label="Agrupar por" value=${kind} onChange=${setKind} options=${PERIODS.map(([k, t]) => [k, 'Por ' + t.toLowerCase()])} />
    ${anyTrade && html`<${Seg} label="Tipo" value=${way} onChange=${setWay} options=${[['all', 'Tudo'], ['sale', 'Só vendas'], ['trade', 'Só trocas']]} />`}
    <div class="head"><span class="muted">${outs({ sales: rows.filter((i) => !i.trade).length, trades: rows.filter((i) => i.trade).length })} · ${R(sum('sold_price'))} · lucro <b class=${tone(sum('profit'))}>${R(sum('profit'))}</b></span>
      <select class="mini" aria-label="Período" value=${range} onChange=${(e) => setRange(e.target.value)}>${RANGES.map(([k, t]) => html`<option value=${k}>${t}</option>`)}</select></div>
    ${!rows.length && html`<p class="muted center">Nenhuma venda com esse filtro.</p>`}
    ${groupSales(rows, kind).map((g) => html`<section key=${kind + g.from}>
      <div class="head"><h2>${periodName(kind, g)}${kind !== 'month' && g.from.slice(0, 4) !== now.slice(0, 4) ? '/' + g.from.slice(0, 4) : ''}</h2><span class="muted">${R(g.received)} · <b class=${tone(g.profit)}>${signed(g.profit)}</b></span></div>
      <ul class="list">${g.items.map((i) => html`<${ItemRow} key=${i.id} item=${i} />`)}</ul></section>`)}`;
}

// ---------- relatório ----------
function Report({ data }) {
  const [kind, setKind] = useKept('repKind', 'month');
  const [at, setAt] = useKept('repAt', today());
  const range = period(kind, at);
  const s = summary(data, range);
  const prev = summary(data, period(kind, shift(kind, at, -1)));
  const isNow = range.to >= today();
  const points = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const r = period(kind, shift(kind, at, i - 5));
    const x = summary(data, r);
    return { range: r, inflow: x.inflow, outflow: x.outflow, profit: x.profit };
  }), [data, kind, at]);
  const d = s.profit - prev.profit;
  const before = { day: 'o dia anterior', week: 'a semana anterior', month: 'o mês anterior' }[kind];
  return html`
    <h1>Relatório</h1>
    <${Seg} label="Tipo de relatório" value=${kind} onChange=${(k) => { setKind(k); setAt(today()); }} options=${PERIODS} />
    <div class="pager">
      <button class="icon-btn" aria-label="Período anterior" onClick=${() => setAt(shift(kind, at, -1))}><${Icon} n="back" /></button>
      <b>${periodName(kind, range)}</b>
      <button class="icon-btn" aria-label="Próximo período" disabled=${isNow} onClick=${() => setAt(shift(kind, at, 1))}><${Icon} n="next" /></button>
    </div>
    <section class="poster">
      <h2>Lucro ${kind === 'day' ? 'do dia' : kind === 'week' ? 'da semana' : 'do mês'}</h2>
      <p class="hero">${R(s.profit)}</p>
      <p>${d === 0 ? `Igual ${before.replace(/^o/, 'ao').replace(/^a /, 'à ')}` : `${R(Math.abs(d))} ${d > 0 ? 'a mais' : 'a menos'} que ${before}`}</p>
    </section>
    <div class="tiles">
      <div><span>${s.trades ? 'Vendidos e trocados' : 'Itens vendidos'}</span><b>${s.trades ? `${s.sales} + ${s.trades}` : s.count}</b></div>
      <div><span>Movimentado</span><b>${R(s.moved)}</b></div>
      <div><span>Margem de lucro</span><b>${s.margin == null ? '–' : pct(s.margin)}</b></div>
      <div><span>Tempo médio até sair</span><b>${s.avgDays == null ? '–' : days(Math.round(s.avgDays))}</b></div>
    </div>
    <section class="card"><h2>Fluxo de caixa</h2>
      <dl class="rows">
        <${Row} label="Saldo no começo" value=${R(s.opening)} />
        <${Row} label="Vendas" value=${signed(s.sale)} />
        ${s.tradeIn > 0 && html`<${Row} label="Voltas recebidas em trocas" value=${signed(s.tradeIn)} />`}
        ${s.tradeOut > 0 && html`<${Row} label="Voltas pagas em trocas" value=${R(-s.tradeOut)} />`}
        <${Row} label="Compras" value=${R(-s.purchase)} />
        <${Row} label="Custos dos produtos" value=${R(-s.cost)} />
        ${s.expense > 0 && html`<${Row} label="Despesas gerais" value=${R(-s.expense)} />`}
        ${s.deposit > 0 && html`<${Row} label="Dinheiro que coloquei" value=${signed(s.deposit)} />`}
        ${s.withdraw > 0 && html`<${Row} label="Dinheiro que tirei" value=${R(-s.withdraw)} />`}
        <${Row} total label=${isNow ? 'Saldo agora' : 'Saldo no fim'} value=${R(s.closing)} cls=${s.closing < 0 ? 'bad' : ''} />
      </dl></section>
    <section class="card" key=${kind + at}>
      <${Columns} title="Entradas e saídas" kind=${kind} points=${points} series=${[{ key: 'inflow', name: 'Entrou', cls: () => 's1' }, { key: 'outflow', name: 'Saiu', cls: () => 's2' }]} />
      <${Columns} title="Lucro" kind=${kind} points=${points} series=${[{ key: 'profit', name: 'Lucro', cls: (v) => (v < 0 ? 'neg' : 's1') }]} />
      <details><summary>Ver números em tabela</summary><table><thead><tr><th>Período</th><th>Entrou</th><th>Saiu</th><th>Lucro</th></tr></thead>
        <tbody>${points.map((p) => html`<tr><th>${periodName(kind, p.range)}</th><td>${R(p.inflow)}</td><td>${R(p.outflow)}</td><td>${R(p.profit)}</td></tr>`)}</tbody></table></details>
    </section>
    ${s.count > 0 && html`<section><h2>${s.trades ? 'O que saiu' : 'O que foi vendido'}</h2><ul class="list">${s.sold.map((i) => html`<${ItemRow} key=${i.id} item=${i} />`)}</ul></section>`}`;
}

// ---------- caixa ----------
function Cash({ data, open, logout }) {
  const [limit, setLimit] = useState(60);
  const p = position(data);
  return html`
    <${Back} to="" label="Painel" />
    <h1>Caixa</h1>
    <section class="poster"><h2>Saldo agora</h2><p class="hero">${R(p.cash)}</p></section>
    <div class="actions"><button class="btn primary" onClick=${() => open('cash')}>Movimentar caixa</button><button class="btn" onClick=${() => open('adjust', { current: p.cash })}>Acertar saldo</button></div>
    ${data.ledger.length ? html`<section><h2>Extrato</h2><${Moves} rows=${data.ledger.slice(0, limit)} open=${open} />
      ${data.ledger.length > limit && html`<button class="btn quiet" onClick=${() => setLimit(limit + 100)}>Mostrar mais</button>`}</section>`
      : html`<p class="muted center">Compras, vendas e movimentos de caixa aparecem aqui.</p>`}
    <button class="btn quiet" onClick=${logout}>Sair do app</button>`;
}
const Back = ({ to, label }) => html`<a class="back" href=${'#/' + to}><${Icon} n="back" />${label}</a>`;

// ---------- produto ----------
function Item({ data, id, open, act, toast }) {
  const i = data.items.find((x) => x.id === id);
  const [busy, setBusy] = useState(false);
  if (!i) return html`<${Back} to="estoque" label="Estoque" /><${Empty} title="Produto não encontrado"><p>Ele pode ter sido apagado.</p><//>`;
  const run = async (fn, ok) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.message); }
    setBusy(false);
  };
  const addPhotos = (files) => run(async () => {
    for (const file of files) await act('POST', `items/${id}/photos`, photoForm(await preparePhoto(file)));
  }, files.length > 1 ? 'Fotos adicionadas' : 'Foto adicionada');
  return html`
    <${Back} to=${i.sold ? 'vendas' : 'estoque'} label=${i.sold ? 'Vendas' : 'Estoque'} />
    ${i.photos.length > 0 && html`<div class="gallery" tabindex="0" aria-label="Fotos do produto">${i.photos.map((p, n) => html`
      <figure key=${p}><img src=${'/api/photos/' + p} alt=${`${i.name}, foto ${n + 1}`} />
        <figcaption>${n > 0 ? html`<button disabled=${busy} onClick=${() => run(() => act('POST', `photos/${p}/cover`), 'Capa trocada')}>Usar como capa</button>` : html`<span>${i.photos.length > 1 ? `Capa · 1 de ${i.photos.length}` : ''}</span>`}
          <${Danger} label="Apagar foto" confirm="Apagar mesmo?" onConfirm=${() => run(() => act('DELETE', 'photos/' + p), 'Foto apagada')} /></figcaption></figure>`)}</div>`}
    <${PhotoPicker} onPick=${addPhotos} disabled=${busy}>${busy ? 'Salvando…' : 'Adicionar foto'}<//>
    <div class="head top"><h1>${i.name}</h1><button class="link" onClick=${() => open('item', { item: i })}>Editar</button></div>
    <p class="muted">${i.category ? i.category + ' · ' : ''}${i.sold ? `${i.trade ? 'Trocado' : 'Vendido'} em ${dateFull(i.sold_date)}` : i.days ? `Em estoque há ${days(i.days)}` : 'Chegou hoje'}</p>

    ${i.sold ? html`
      <section class="poster"><h2>${i.profit < 0 ? 'Prejuízo' : 'Lucro'} nessa ${i.trade ? 'troca' : 'venda'}</h2><p class="hero">${R(Math.abs(i.profit))}</p>
        <p>${i.days ? `Levou ${days(i.days)} para ${i.trade ? 'trocar' : 'vender'}` : i.trade ? 'Trocado no mesmo dia' : 'Vendido no mesmo dia'}${i.sold_price ? ` · margem de ${pct(i.profit / i.sold_price)}` : ''}</p></section>`
    : html`
      <${Seg} label="Situação" value=${i.status} onChange=${(status) => status !== i.status && run(() => act('PUT', 'items/' + id, { status }), status === 'ready' ? 'Pronto pra venda' : 'De volta ao preparo')} options=${[['prep', 'Em preparo'], ['ready', 'Pronto pra venda']]} />
      <button class="btn primary big" onClick=${() => open('sell', { item: i })}>Vendi ou troquei</button>`}

    ${i.origin && html`<section><h2>Veio da troca de</h2><ul class="list"><${ItemRow} item=${i.origin} /></ul></section>`}
    ${i.trade && html`<section><h2>Recebi na troca</h2><ul class="list">${i.received.map((r) => html`<${ItemRow} key=${r.id} item=${r} />`)}</ul></section>`}

    <section class="card"><h2>Contas</h2><dl class="rows">
      <${Row} label=${`${i.origin ? 'Valor na troca,' : 'Paguei em'} ${dateFull(i.purchase_date)}`} value=${R(i.purchase_price)} />
      <${Row} label="Custos adicionais" value=${R(i.extra)} />
      <${Row} total label="Custo total" value=${R(i.total)} />
      <${Row} label="Valor-alvo" value=${i.target_price == null ? 'Sem alvo' : R(i.target_price)} />
      ${i.sold ? html`${i.trade && html`${i.received.map((r) => html`<${Row} key=${r.id} label=${r.name} value=${R(r.purchase_price)} />`)}
        ${i.trade_cash !== 0 && html`<${Row} label=${i.trade_cash > 0 ? 'Volta que recebi' : 'Volta que paguei'} value=${signed(i.trade_cash)} />`}`}<${Row} label=${i.trade ? 'Recebi no total' : 'Recebi'} value=${R(i.sold_price)} /><${Row} total label="Lucro" value=${signed(i.profit)} cls=${tone(i.profit)} />`
        : i.expected != null && html`<${Row} total label="Lucro esperado" value=${signed(i.expected)} cls=${tone(i.expected)} />`}
    </dl></section>

    <section><div class="head"><h2>Custos adicionais</h2><button class="link" onClick=${() => open('cost', { item: i })}>Adicionar custo</button></div>
      ${i.costs.length ? html`<ul class="list">${i.costs.map((c) => html`<li key=${c.id}><button class="move" onClick=${() => open('cost', { item: i, cost: c })}>
        <span class="grow"><b>${c.kind}</b><small>${dateShort(c.date)}${c.description ? ' · ' + c.description : ''}</small></span><span class="num">${R(c.amount)}</span></button></li>`)}</ul>`
        : html`<p class="muted">Transporte, peças, manutenção: lance aqui pra saber o lucro de verdade.</p>`}</section>
    ${i.notes && html`<section><h2>Observações</h2><p class="notes">${i.notes}</p></section>`}

    <div class="stack">
      ${i.sold && html`<button class="btn" onClick=${() => open('sell', { item: i })}>${i.trade ? 'Editar troca' : 'Editar venda'}</button>
        <${Danger} label=${i.trade ? "Desfazer troca" : "Desfazer venda"} confirm=${i.trade ? `Tira ${i.received.map((r) => r.name).join(" e ")} do estoque. Toque de novo` : "Toque de novo para voltar ao estoque"} onConfirm=${() => run(() => act('PUT', 'items/' + id, { status: 'ready' }), 'De volta ao estoque')} />`}
      ${i.trade || i.origin ? html`<p class="muted">Para apagar este produto, desfaça antes a troca${i.origin ? ` de ${i.origin.name}` : ""}.</p>` : html`<${Danger} label="Apagar produto" confirm="Apaga custos e fotos também. Toque de novo" onConfirm=${() => run(async () => { await act('DELETE', 'items/' + id); go(i.sold ? 'vendas' : 'estoque'); }, 'Produto apagado')} />`}
    </div>`;
}

// ---------- casca ----------
const TABS = [['', 'Painel', 'home'], ['estoque', 'Estoque', 'box'], ['+'], ['vendas', 'Vendas', 'tag'], ['relatorio', 'Relatório', 'chart']];
const FORMS = { item: ItemForm, cost: CostForm, sell: SellForm, cash: CashForm, adjust: AdjustForm };
const SCREENS = { '': Home, estoque: Stock, vendas: Sales, relatorio: Report, caixa: Cash, item: Item };
const scrolls = {};

function App() {
  const [session, setSession] = useState(null);
  const [raw, setRaw] = useState(null);
  const [fail, setFail] = useState('');
  const [route, setRoute] = useState(location.hash.slice(2));
  const [sheet, setSheet] = useState(null);
  const [message, setMessage] = useState('');
  const [day, setDay] = useState(today());
  const timer = useRef();

  const toast = useCallback((m) => { setMessage(m); clearTimeout(timer.current); timer.current = setTimeout(() => setMessage(''), 3500); }, []);
  const load = useCallback(async () => {
    try {
      const s = await api('GET', 'session');
      if (s.authed) setRaw(await api('GET', 'data'));
      setSession(s); setFail('');
    } catch (e) { setFail(e.message); }
  }, []);
  const act = useCallback(async (method, path, body) => {
    try { setRaw(await api(method, path, body)); } catch (e) {
      if (e.status === 401) { setSheet(null); load(); }
      throw e;
    }
  }, []);

  useEffect(() => {
    load();
    history.scrollRestoration = 'manual';
    let current = location.hash.slice(2);
    const onScroll = () => { scrolls[current] = scrollY; };
    const onHash = () => {
      current = location.hash.slice(2);
      const y = current.startsWith('item/') ? 0 : scrolls[current] || 0;
      setSheet(null); setRoute(current);
      requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, y)));
    };
    // Ao voltar pro app: vira o dia na contagem e busca o que mudou em outro aparelho.
    const onShow = () => { if (!document.hidden) { setDay(today()); api('GET', 'data').then(setRaw, () => {}); } };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('hashchange', onHash);
    document.addEventListener('visibilitychange', onShow);
  }, []);

  const data = useMemo(() => raw && build(raw, day), [raw, day]);
  if (!session || (session.authed && !data)) return fail
    ? html`<main class="login"><h1>Rolo</h1><p>${fail}</p><button class="btn primary" onClick=${load}>Tentar de novo</button></main>`
    : html`<main class="login"><p class="muted">Carregando…</p></main>`;
  if (!session.authed) return html`<${Login} session=${session} onDone=${load} />`;

  const [name, id] = route.split('/');
  const Screen = SCREENS[name] || Home;
  const open = (type, props = {}) => setSheet({ type, props });
  const tab = name === 'item' ? (data.items.find((i) => i.id === id)?.sold ? 'vendas' : 'estoque') : name === 'caixa' ? '' : name;
  const Form = sheet && FORMS[sheet.type];
  const logout = async () => { try { await api('POST', 'logout'); setRaw(null); load(); } catch (e) { toast(e.message); } };
  return html`
    <main key=${route}><${Screen} ...${{ data, id, open, act, toast, logout }} /></main>
    <nav aria-label="Principal">${TABS.map(([k, t, ic]) => k === '+'
      ? html`<button class="fab" aria-label="Nova compra" onClick=${() => open('item')}><${Icon} n="plus" /></button>`
      : html`<a href=${'#/' + k} aria-current=${k === tab ? 'page' : undefined}><${Icon} n=${ic} />${t}</a>`)}</nav>
    ${Form && html`<${Form} ...${sheet.props} act=${act} toast=${toast} close=${() => setSheet(null)} categories=${[...new Set(data.items.map((i) => i.category).filter(Boolean))].sort()} />`}
    <div class="toast ${message ? 'show' : ''}" role="status">${message}</div>`;
}
render(html`<${App} />`, document.getElementById('app'));
