// Formulários: produto, custo, venda e caixa.
import { html, useState } from './vendor/preact.js';
import { Sheet, Field, Money, Seg, Icon, Danger } from './ui.js';
import { preparePhoto, photoForm, R, signed, days, dateFull } from './lib.js';
import { today, diffDays } from './calc.js';

const COSTS = ['Transporte', 'Manutenção', 'Peças', 'Limpeza', 'Taxa', 'Outro'];
const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const DateInput = ({ value, onChange, min }) => html`<input type="date" value=${value} min=${min} max=${today()} onInput=${(e) => onChange(e.target.value)} />`;
const checkDate = (d, label) => { need(d, `Escolha ${label}.`); need(d <= today(), `${label[0].toUpperCase() + label.slice(1)} não pode ser no futuro.`); };
const Text = ({ value, onChange, ...p }) => html`<input type="text" value=${value} onInput=${(e) => onChange(e.target.value)} ...${p} />`;

export function PhotoPicker({ onPick, children, disabled }) {
  return html`<label class="photo-add ${disabled ? 'busy' : ''}"><${Icon} n="camera" /><span>${children}</span>
    <input type="file" accept="image/*" multiple disabled=${disabled} onChange=${(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) onPick(files); }} /></label>`;
}

export function ItemForm({ item, categories, act, close, toast }) {
  const [f, setF] = useState(() => item ? { ...item } : {
    id: crypto.randomUUID(), name: '', category: '', notes: '', status: 'prep',
    purchase_price: null, purchase_date: today(), target_price: null,
  });
  const [costs, setCosts] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [photoError, setPhotoError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (k) => (v) => setF((o) => ({ ...o, [k]: v }));
  const setCost = (id, k) => (v) => setCosts((l) => l.map((c) => (c.id === id ? { ...c, [k]: v } : c)));
  const total = (f.purchase_price || 0) + costs.reduce((s, c) => s + (c.amount || 0), 0) + (item?.extra || 0);

  const pick = async (files) => {
    setPhotoError(''); setLoading(true);
    for (const file of files) {
      try { const p = await preparePhoto(file); setPhotos((l) => [...l, p]); } catch (e) { setPhotoError(e.message); }
    }
    setLoading(false);
  };
  const save = async () => {
    need(f.name.trim(), 'Dê um nome pro produto.');
    need(f.purchase_price != null, 'Informe quanto você pagou.');
    checkDate(f.purchase_date, 'a data da compra');
    need(!loading, 'Espere as fotos terminarem de carregar.');
    if (item) {
      need(!item.sold || item.origin || f.purchase_date <= item.sold_date, 'A compra não pode ser depois da venda.');
      const { name, category, notes, purchase_price, purchase_date, target_price } = f;
      await act('PUT', 'items/' + item.id, { name, category, notes, purchase_price, purchase_date, target_price });
      toast('Alterações salvas');
    } else {
      const { sold_price, sold_date, ...body } = f;
      await act('POST', 'items', { ...body, costs: costs.filter((c) => c.amount).map((c) => ({ ...c, date: f.purchase_date })) });
      let failed = 0;
      for (const p of photos) { try { await act('POST', `items/${f.id}/photos`, photoForm(p)); } catch { failed++; } }
      toast(failed ? `Produto salvo, mas ${failed} foto(s) não subiram. Adicione de novo na página dele.` : 'Produto no estoque');
    }
    close();
  };
  return html`
    <${Sheet} title=${item ? 'Editar produto' : 'Nova compra'} action="Salvar" onSubmit=${save} onClose=${close}>
      ${!item && html`
        <div class="photo-strip">
          ${photos.map((p) => html`<div class="pick" key=${p.id}><img src=${p.url} alt="Foto escolhida" /><button type="button" aria-label="Remover foto" onClick=${() => setPhotos((l) => l.filter((x) => x.id !== p.id))}><${Icon} n="x" /></button></div>`)}
          <${PhotoPicker} onPick=${pick} disabled=${loading}>${loading ? 'Preparando…' : 'Adicionar foto'}<//>
        </div>
        ${photoError && html`<p class="error" role="alert">${photoError}</p>`}`}
      <${Field} label="Produto"><${Text} value=${f.name} onChange=${set('name')} placeholder="Ex.: Bicicleta aro 29" maxlength="120" /><//>
      <div class="two">
        <${Field} label=${item?.origin ? "Valor na troca" : "Paguei"}><${Money} value=${f.purchase_price} onChange=${set('purchase_price')} /><//>
        ${item?.origin ? html`<div class="field"><span>Chegou em</span><p class="fixed">${dateFull(item.purchase_date)}</p></div>` : html`<${Field} label="Comprei em"><${DateInput} value=${f.purchase_date} onChange=${set('purchase_date')} /><//>`}
      </div>
      <${Field} label="Quero vender por" hint=${f.target_price != null && total ? `Lucro esperado: ${signed(f.target_price - total)}` : 'Pode deixar em branco e definir depois.'}>
        <${Money} value=${f.target_price} onChange=${set('target_price')} /><//>
      ${!item && html`
        <div class="field"><span>Situação</span>
          <${Seg} label="Situação" value=${f.status} onChange=${set('status')} options=${[['prep', 'Em preparo'], ['ready', 'Pronto pra venda']]} /></div>
        <div class="field"><span>Custos adicionais</span>
          ${costs.map((c) => html`<div class="cost-line" key=${c.id}>
            <select aria-label="Tipo de custo" value=${c.kind} onChange=${(e) => setCost(c.id, 'kind')(e.target.value)}>${COSTS.map((k) => html`<option value=${k}>${k}</option>`)}</select>
            <${Money} aria-label="Valor do custo" value=${c.amount} onChange=${setCost(c.id, 'amount')} />
            <button type="button" class="icon-btn" aria-label="Remover custo" onClick=${() => setCosts((l) => l.filter((x) => x.id !== c.id))}><${Icon} n="x" /></button>
          </div>`)}
          <button type="button" class="btn quiet" onClick=${() => setCosts((l) => [...l, { id: crypto.randomUUID(), kind: COSTS[l.length % 3], description: '', amount: null }])}><${Icon} n="plus" />Adicionar custo</button>
          ${costs.length > 0 && html`<small>Custo total: <b>${R(total)}</b></small>`}
        </div>`}
      <${Field} label="Categoria (opcional)"><${Text} value=${f.category} onChange=${set('category')} list="cats" placeholder="Ex.: Eletrônicos" maxlength="60" /><//>
      <datalist id="cats">${categories.map((c) => html`<option value=${c} />`)}</datalist>
      <${Field} label="Observações (opcional)"><textarea rows="3" value=${f.notes} onInput=${(e) => set('notes')(e.target.value)} maxlength="4000" /><//>
    <//>`;
}

export function CostForm({ item, cost, act, close, toast }) {
  const [f, setF] = useState(() => cost ? { ...cost } : { id: crypto.randomUUID(), kind: 'Transporte', description: '', amount: null, date: today() });
  const set = (k) => (v) => setF((o) => ({ ...o, [k]: v }));
  const save = async () => {
    need(f.amount, 'Informe o valor do custo.');
    checkDate(f.date, 'a data');
    await act(cost ? 'PUT' : 'POST', cost ? 'costs/' + cost.id : `items/${item.id}/costs`, f);
    toast(cost ? 'Custo atualizado' : 'Custo adicionado'); close();
  };
  return html`
    <${Sheet} title=${cost ? 'Editar custo' : 'Novo custo'} action="Salvar" onSubmit=${save} onClose=${close}>
      <${Field} label="Tipo"><select value=${f.kind} onChange=${(e) => set('kind')(e.target.value)}>${COSTS.map((k) => html`<option value=${k}>${k}</option>`)}</select><//>
      <div class="two">
        <${Field} label="Valor"><${Money} value=${f.amount} onChange=${set('amount')} /><//>
        <${Field} label="Data"><${DateInput} value=${f.date} onChange=${set('date')} /><//>
      </div>
      <${Field} label="Descrição (opcional)"><${Text} value=${f.description} onChange=${set('description')} maxlength="200" /><//>
      ${cost && html`<${Danger} label="Apagar custo" confirm="Toque de novo para apagar" onConfirm=${() => act('DELETE', 'costs/' + cost.id).then(() => { toast('Custo apagado'); close(); }, (e) => toast(e.message))} />`}
    <//>`;
}

export function SellForm({ item, act, close, toast }) {
  const [mode, setMode] = useState(item.trade ? 'trade' : 'sale');
  const [price, setPrice] = useState(item.sold && !item.trade ? item.sold_price : item.target_price);
  const [date, setDate] = useState(item.sold_date || today());
  const blank = () => ({ id: crypto.randomUUID(), name: '', value: null });
  const [got, setGot] = useState(() => (item.received.length ? item.received.map((r) => ({ id: r.id, name: r.name, value: r.purchase_price })) : [blank()]));
  const [side, setSide] = useState(item.trade_cash < 0 ? 'out' : 'in');
  const [extra, setExtra] = useState(item.trade_cash ? Math.abs(item.trade_cash) : null);
  const setItem = (id, k) => (v) => setGot((l) => l.map((g) => (g.id === id ? { ...g, [k]: v } : g)));

  const trade = mode === 'trade';
  const cash = (side === 'out' ? -1 : 1) * (extra || 0);
  const goods = got.reduce((s, g) => s + (g.value || 0), 0);
  const total = trade ? (got.some((g) => g.value != null) ? goods + cash : null) : price;
  const profit = total == null ? null : total - item.total;
  const save = async () => {
    checkDate(date, trade ? 'a data da troca' : 'a data da venda');
    need(date >= item.purchase_date, `A ${trade ? 'troca' : 'venda'} não pode ser antes da compra.`);
    if (trade) {
      need(got.every((g) => g.name.trim()), 'Diga qual produto você recebeu.');
      need(got.every((g) => g.value != null), 'Informe quanto vale o produto que você recebeu.');
      need(total >= 0, 'A volta que você pagou é maior que o valor do que recebeu. Confira os valores.');
      await act('POST', `items/${item.id}/trade`, { date, cash, items: got });
      toast(item.trade ? 'Troca atualizada' : `Troca feita! ${got.map((g) => g.name.trim()).join(' e ')} no estoque`);
    } else {
      need(price != null, 'Informe quanto você recebeu.');
      await act('PUT', 'items/' + item.id, { status: 'sold', sold_price: price, sold_date: date });
      toast(item.sold ? 'Venda atualizada' : `Vendido! ${profit < 0 ? 'Prejuízo' : 'Lucro'} de ${R(Math.abs(profit))}`);
    }
    close();
  };
  return html`
    <${Sheet} title=${item.trade ? 'Editar troca' : item.sold ? 'Editar venda' : trade ? 'Troquei!' : 'Vendi!'} action="Confirmar" onSubmit=${save} onClose=${close}>
      <p class="lead">${item.name}</p>
      <${Seg} label="Como saiu" value=${mode} onChange=${setMode} options=${[['sale', 'Vendi'], ['trade', 'Troquei']]} />
      ${!trade && html`
        ${item.trade && html`<p class="note">Ao virar venda, ${item.received.map((r) => r.name).join(' e ')} sai do estoque, com fotos e custos.</p>`}
        <${Field} label="Quanto recebi de verdade" hint=${item.target_price != null ? `Seu alvo era ${R(item.target_price)}.` : null}><${Money} value=${price} onChange=${setPrice} /><//>`}
      ${trade && html`
        ${got.map((g, n) => html`<div class="got" key=${g.id}>
          <${Field} label=${n ? 'E também' : 'Recebi este produto'}><${Text} value=${g.name} onChange=${setItem(g.id, 'name')} placeholder="Ex.: iPhone 11 64GB" maxlength="120" /><//>
          <${Field} label="Vale quanto pra você" hint=${n ? null : 'Esse valor vira o custo dele no estoque. Seja realista.'}><${Money} value=${g.value} onChange=${setItem(g.id, 'value')} /><//>
          ${got.length > 1 && html`<button type="button" class="link" onClick=${() => setGot((l) => l.filter((x) => x.id !== g.id))}>Remover ${g.name.trim() || 'este produto'}</button>`}
        </div>`)}
        <button type="button" class="btn quiet" onClick=${() => setGot((l) => [...l, blank()])}><${Icon} n="plus" />Recebi mais um produto</button>
        <div class="field"><span>Volta em dinheiro</span>
          <${Seg} label="Quem pagou a volta" value=${side} onChange=${setSide} options=${[['in', 'Eu recebi'], ['out', 'Eu paguei']]} />
          <${Money} aria-label="Valor da volta" value=${extra} onChange=${setExtra} />
          <small>Deixe em branco se foi troca seca.</small></div>`}
      <${Field} label=${trade ? 'Troquei em' : 'Vendi em'}><${DateInput} value=${date} onChange=${setDate} min=${item.purchase_date} /><//>
      <dl class="rows">
        ${trade && html`<div><dt>Produto + volta</dt><dd>${total == null ? '–' : R(total)}</dd></div>`}
        <div><dt>Custo total</dt><dd>${R(item.total)}</dd></div>
        <div class="total"><dt>Lucro</dt><dd class=${profit < 0 ? 'bad' : 'good'}>${profit == null ? '–' : signed(profit)}</dd></div>
        ${date >= item.purchase_date && html`<div><dt>Tempo em estoque</dt><dd>${days(diffDays(item.purchase_date, date))}</dd></div>`}
      </dl>
    <//>`;
}

const KINDS = [['deposit', 'Coloquei'], ['withdraw', 'Tirei'], ['expense', 'Despesa']];
const KIND_HINT = {
  deposit: 'Dinheiro seu que entrou no rolo. Não conta como lucro.',
  withdraw: 'Dinheiro que você tirou pra uso pessoal. Não reduz o lucro.',
  expense: 'Gasto que não é de um produto só (internet, ferramenta). Reduz o lucro.',
};
export function CashForm({ entry, act, close, toast }) {
  const [f, setF] = useState(() => entry ? { ...entry } : { id: crypto.randomUUID(), kind: 'deposit', description: '', amount: null, date: today() });
  const set = (k) => (v) => setF((o) => ({ ...o, [k]: v }));
  const save = async () => {
    need(f.amount, 'Informe o valor.');
    checkDate(f.date, 'a data');
    await act(entry ? 'PUT' : 'POST', entry ? 'cash/' + entry.id : 'cash', f);
    toast('Caixa atualizado'); close();
  };
  return html`
    <${Sheet} title=${entry ? 'Editar movimento' : 'Movimentar caixa'} action="Salvar" onSubmit=${save} onClose=${close}>
      <div class="field"><${Seg} label="Tipo" value=${f.kind} onChange=${set('kind')} options=${KINDS} /><small>${KIND_HINT[f.kind]}</small></div>
      <div class="two">
        <${Field} label="Valor"><${Money} value=${f.amount} onChange=${set('amount')} /><//>
        <${Field} label="Data"><${DateInput} value=${f.date} onChange=${set('date')} /><//>
      </div>
      <${Field} label="Descrição (opcional)"><${Text} value=${f.description} onChange=${set('description')} maxlength="200" /><//>
      ${entry && html`<${Danger} label="Apagar movimento" confirm="Toque de novo para apagar" onConfirm=${() => act('DELETE', 'cash/' + entry.id).then(() => { toast('Movimento apagado'); close(); }, (e) => toast(e.message))} />`}
    <//>`;
}

export function AdjustForm({ current, act, close, toast }) {
  const [id] = useState(() => crypto.randomUUID());
  const [v, setV] = useState(null);
  const diff = (v ?? 0) - current;
  const save = async () => {
    need(v != null || current !== 0, 'Informe quanto você tem hoje.');
    if (diff) await act('POST', 'cash', { id, kind: diff > 0 ? 'deposit' : 'withdraw', amount: Math.abs(diff), date: today(), description: 'Acerto de saldo' });
    toast('Saldo acertado'); close();
  };
  return html`
    <${Sheet} title="Acertar saldo" action="Salvar" onSubmit=${save} onClose=${close}>
      <${Field} label="Quanto você tem em caixa agora" hint="Some conta, Pix e dinheiro vivo que você usa no rolo."><${Money} value=${v} onChange=${setV} /><//>
      <dl class="rows">
        <div><dt>Saldo no app</dt><dd>${R(current)}</dd></div>
        <div class="total"><dt>Acerto</dt><dd>${signed(diff)}</dd></div>
      </dl>
    <//>`;
}
