import { CURRENCIES, parse, minor, number, money, signed, editable, empty, history, balance, total, rateOf, matches, validate, typed, navasanRate, farApart } from './logic.js';

const KEY = 'exchange.data', BACKUP_KEY = 'exchange.lastBackup';
const $view = document.getElementById('view'), $tabs = document.getElementById('tabs'), $dialog = document.getElementById('dialog');

/* ---------- data ---------- */

let data = empty();
let damaged = false;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    data = raw ? validate(JSON.parse(raw)) : empty();
    damaged = false;
  } catch { damaged = true; }
}

/** Saves first and shows it after, so the screen never shows money that was not saved. */
function change(edit) {
  if (damaged) { notice('Not saved', 'The saved data could not be read. Restore a backup in the Total tab.'); return false; }
  const next = structuredClone(data);
  edit(next);
  return store(next);
}

function store(next) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { notice('Not saved', 'The phone did not let the app save this change.'); return false; }
  data = next;
  damaged = false;
  return true;
}

/* ---------- rate: typed by hand, or from Navasan ---------- */

// Kept apart from the money data, so the key is never in a backup file.
const NAVASAN_KEY = 'exchange.navasan', AUTO_UPDATE = 12 * 3600 * 1000; // the free plan allows 120 updates a month
let nav = { source: 'mine', key: '', rate: null, time: null, checked: 0 };
try { nav = { ...nav, ...JSON.parse(localStorage.getItem(NAVASAN_KEY)) }; } catch { /* start fresh */ }
let navMessage = '', navBusy = false, onNavasan = null;

function setNav(next) {
  nav = { ...nav, ...next };
  try { localStorage.setItem(NAVASAN_KEY, JSON.stringify(nav)); } catch { notice('Not saved', 'The phone did not let the app save this change.'); }
}
const currentRate = () => nav.source === 'navasan' ? nav.rate : rateOf(data);
const rateText = () => nav.source === 'navasan' ? `Navasan rate${nav.time ? ' from ' + when(nav.time) : ''}` : 'your rate';

async function updateNavasan() {
  if (!nav.key || navBusy) return;
  const key = nav.key;
  navBusy = true; navMessage = 'Updating…'; onNavasan?.();
  try {
    const r = await fetch(`https://api.navasan.tech/latest/?item=sek&api_key=${encodeURIComponent(key)}`,
      { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) });
    if (r.status === 401 || r.status === 403) navMessage = 'Navasan did not accept the key. Check it, or get a new one if it has expired.';
    else if (r.status === 429) navMessage = 'The free updates for now are used up. The last rate is kept.';
    else if (!r.ok) navMessage = 'Navasan has a problem right now. The last rate is kept.';
    else {
      const found = navasanRate(await r.json());
      if (!found) navMessage = 'Navasan sent no krona price. The last rate is kept.';
      else if (key === nav.key) { setNav(found); navMessage = ''; }
    }
  } catch { navMessage = 'Could not reach Navasan. The last rate is kept.'; }
  setNav({ checked: Date.now() });
  navBusy = false; onNavasan?.();
}
function autoUpdate() {
  if (nav.source === 'navasan' && navigator.onLine && Date.now() - nav.checked > AUTO_UPDATE) updateNavasan();
}

/* ---------- small helpers ---------- */

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  cards: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5zM3 10h18M6.5 15H10',
  calculator: 'M20 8H4m0 0 4-4M4 8l4 4M4 16h16m0 0-4-4m4 4-4 4',
  total: 'M18 7V4H6l7 8-7 8h12v-3',
  transactions: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
};
function icon(name) {
  const svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]); svg.append(path);
  return svg;
}

const tone = m => m > 0 ? 'plus' : m < 0 ? 'minus' : '';
const when = t => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const section = (title, ...rows) => h('section', {}, title && h('h2', {}, title), h('div', { className: 'group' }, rows));
/** A number field that puts a comma between every 3 digits while typing. */
function amountInput(props) {
  const el = h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', className: 'amount', ...props });
  const apply = e => {
    const r = typed({ value: el.value, caret: el.selectionStart ?? el.value.length, before, inputType: e?.inputType, data: e?.data });
    if (el.value !== r.value) { el.value = r.value; if (document.activeElement === el) el.setSelectionRange(r.caret, r.caret); }
    before = el.value;
  };
  let before = '';
  if (el.value) apply();
  el.addEventListener('input', apply); // added first, so other listeners see the tidy text
  return el;
}
const field = (props, unit) => h('div', { className: 'row' }, amountInput(props), h('span', { className: 'muted' }, unit));

function openDialog(...content) {
  if ($dialog.open) $dialog.close();
  $dialog.replaceChildren(...content.filter(Boolean));
  $dialog.showModal();
}
const closeDialog = () => $dialog.close();

function notice(title, text) {
  openDialog(h('h3', {}, title), h('p', {}, text), h('div', { className: 'actions' }, h('button', { className: 'soft', onclick: closeDialog }, 'OK')));
}
function confirmDelete(title, text, label, action) {
  openDialog(h('h3', {}, title), h('p', {}, text), h('div', { className: 'actions' },
    h('button', { className: 'soft', onclick: closeDialog }, 'Cancel'),
    h('button', { className: 'soft minus', onclick: () => { closeDialog(); action(); } }, label)));
}

/* ---------- screens ---------- */

const TABS = { cards: 'Cards', calculator: 'Calculator', total: 'Total', transactions: 'Transactions' };
let tab = 'cards', openCard = null, fromSEK = true, calcAmount = '';
const filter = { sign: 'all', dates: 'any', from: '', to: '' };

function show(next, card = null) {
  tab = next; openCard = card;
  render(); window.scrollTo(0, 0);
}

function render() {
  onNavasan = null;
  const card = data.cards.find(c => c.id === openCard);
  const screen = card ? cardScreen(card) : { cards: cardsScreen, calculator: calculatorScreen, total: totalScreen, transactions: transactionsScreen }[tab]();
  $view.replaceChildren(...[damaged && h('p', { className: 'banner' }, 'The saved data could not be read. Restore a backup in the Total tab.'), ...screen].filter(Boolean));
  $tabs.replaceChildren(...Object.entries(TABS).map(([id, name]) => {
    const b = h('button', { onclick: () => show(id) }, icon(id), h('span', {}, name));
    if (id === tab) b.setAttribute('aria-current', 'page');
    return b;
  }));
}

const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

function cardsScreen() {
  return [
    h('h1', {}, 'Cards'),
    !installed && h('p', { className: 'banner' },
      'Install first: in Safari tap Share, then Add to Home Screen, and open Exchange from its icon. Amounts typed here in the browser do not move to the installed app.'),
    ...Object.entries(CURRENCIES).map(([cur, c]) => section(c.title,
      data.cards.filter(x => x.currency === cur).map(x => {
        const b = balance(data, x);
        return h('button', { className: 'row link', onclick: () => show('cards', x.id) },
          h('span', { className: 'chip ' + cur }, icon('cards')), h('span', { className: 'grow name' }, x.name),
          h('strong', { className: 'num ' + (b < 0 ? 'minus' : '') }, money(b, cur)), h('span', { className: 'chevron', ariaHidden: 'true' }, '›'));
      }),
      h('button', { className: 'row accent', onclick: () => cardForm(cur) }, `+  Add ${c.unit} card`))),
  ];
}

function cardForm(cur, card) {
  const unit = CURRENCIES[cur].unit;
  const name = h('input', { type: 'text', maxLength: 60, autocomplete: 'off', placeholder: cur === 'toman' ? 'Bank Melli' : 'Swedbank', value: card?.name ?? '', ariaLabel: 'Card name' });
  const amount = field({ placeholder: '0', value: card ? editable(card.opening) : '', ariaLabel: 'Amount' }, unit);
  const input = amount.querySelector('input'), hint = h('p', { className: 'hint' });
  const opening = () => input.value.trim() === '' ? 0 : parse(input.value);
  const save = h('button', { className: 'solid', type: 'submit' }, 'Save');
  const check = () => {
    const o = opening();
    save.disabled = !name.value.trim() || o === null;
    hint.classList.toggle('minus', o === null);
    hint.textContent = o === null ? 'Enter a number, for example 1500.50'
      : card ? 'The amount before any transactions. Changing it changes the balance.'
      : o ? `${number(o)} ${unit}` : '';
  };
  name.addEventListener('input', check); input.addEventListener('input', check);
  openDialog(h('form', {
    onsubmit: e => {
      e.preventDefault();
      if (save.disabled) return;
      const n = name.value.trim(), o = minor(opening());
      closeDialog();
      change(d => {
        if (!card) { d.cards.push({ id: crypto.randomUUID(), name: n, currency: cur, opening: o }); return; }
        Object.assign(d.cards.find(c => c.id === card.id), { name: n, opening: o });
        history(d, card.id).forEach(t => { t.cardName = n; });
      });
      render();
    },
  }, h('h3', {}, card ? 'Edit card' : `New ${unit} card`),
    h('label', {}, 'Card name'), h('div', { className: 'row boxed' }, name),
    h('label', {}, card ? 'Starting amount' : 'Money in the card now'), h('div', { className: 'boxed' }, amount), hint,
    h('div', { className: 'actions' }, h('button', { className: 'soft', type: 'button', onclick: closeDialog }, 'Cancel'), save)));
  check();
}

function cardScreen(card) {
  const cur = card.currency, b = balance(data, card), list = history(data, card.id);
  const amount = field({ placeholder: 'Amount', ariaLabel: 'Amount' }, CURRENCIES[cur].unit);
  const input = amount.querySelector('input');
  const note = h('input', { type: 'text', placeholder: 'Note (optional)', maxLength: 200, autocomplete: 'off', ariaLabel: 'Note' });
  const hint = h('p', { className: 'hint minus' });

  const make = sign => {
    const main = h('strong'), sub = h('small');
    const button = h('button', { className: sign > 0 ? 'entry in' : 'entry out' }, main, sub);
    let value = 0;
    const update = () => {
      const m = minor(parse(input.value) ?? 0);
      // A typed "-23.5" or "+23.5" only allows the matching button.
      const blocked = sign > 0 ? m < 0 : input.value.trim().startsWith('+');
      value = blocked ? 0 : Math.abs(m) * sign;
      if (!Number.isSafeInteger(b + value)) value = 0;
      button.disabled = value === 0;
      main.textContent = value ? signed(value) : sign > 0 ? '+ Add' : '− Take out';
      sub.textContent = value ? 'Balance: ' + money(b + value) : '';
    };
    button.addEventListener('click', () => {
      if (!value) return;
      const t = { id: crypto.randomUUID(), cardID: card.id, cardName: card.name, currency: cur, amount: value, note: note.value.trim(), date: Date.now() };
      if (change(d => { d.transactions.unshift(t); d.transactions.sort((x, y) => y.date - x.date); })) render();
    });
    return { button, update };
  };
  const plus = make(1), minus = make(-1);
  const update = () => {
    plus.update(); minus.update();
    hint.textContent = input.value.trim() && parse(input.value) === null ? 'Enter a number, for example 23.5' : '';
  };
  input.addEventListener('input', update); update();

  return [
    h('button', { className: 'back', onclick: () => show('cards') }, '‹ Cards'),
    h('h1', {}, card.name),
    section('', h('div', { className: 'stack' }, h('span', { className: 'muted' }, 'Balance'), h('span', { className: 'big num ' + (b < 0 ? 'minus' : '') }, money(b, cur)))),
    section('Add or take out', amount, h('div', { className: 'row' }, note), h('div', { className: 'pair' }, plus.button, minus.button), hint),
    section('History', list.length ? list.map(t => transactionRow(t, false)) : h('p', { className: 'row muted' }, 'Nothing yet. Amounts you add or take out appear here.')),
    section('Card', h('button', { className: 'row accent', onclick: () => cardForm(cur, card) }, 'Edit card'),
      h('button', {
        className: 'row minus', onclick: () => confirmDelete(`Delete ${card.name}?`,
          `Its ${money(b, cur)} leaves your total. Its transactions stay in the Transactions tab.`, 'Delete',
          () => { if (change(d => { d.cards = d.cards.filter(c => c.id !== card.id); })) show('cards'); }),
      }, 'Delete card')),
  ];
}

function transactionRow(t, withCard = true) {
  const exists = data.cards.some(c => c.id === t.cardID);
  return h('div', { className: 'row' },
    h('div', { className: 'grow stackline' }, withCard && h('span', { className: 'name' }, t.cardName), t.note && h('span', { className: withCard ? 'muted' : '' }, t.note), h('small', { className: 'muted' }, when(t.date))),
    h('strong', { className: 'num ' + tone(t.amount) }, signed(t.amount, t.currency)),
    h('button', {
      className: 'remove', ariaLabel: `Delete ${signed(t.amount, t.currency)}`,
      onclick: () => confirmDelete('Delete this transaction?',
        exists ? `${signed(t.amount, t.currency)} will be reversed on ${t.cardName}.` : `${signed(t.amount, t.currency)} will be removed from the history.`, 'Delete',
        () => { if (change(d => { d.transactions = d.transactions.filter(x => x.id !== t.id); })) render(); }),
    }, '×'));
}

function calculatorScreen() {
  const from = fromSEK ? 'sek' : 'toman', to = fromSEK ? 'toman' : 'sek';
  const rateInput = amountInput({ maxLength: 30, placeholder: 'Your rate', value: data.rate, ariaLabel: 'Toman for one krona' });
  const amount = field({ placeholder: '0', value: calcAmount, ariaLabel: `Amount in ${CURRENCIES[from].unit}` }, CURRENCIES[from].unit);
  const input = amount.querySelector('input');
  const hint = h('p', { className: 'hint' }), result = h('span', { className: 'big num ' + to, ariaLive: 'polite' }), rial = h('span', { className: 'muted num' });
  const update = () => {
    const rate = currentRate(), mine = rateOf(data), live = nav.source === 'navasan', a = parse(input.value);
    sources.forEach(s => s.setAttribute('aria-pressed', String(s.value === nav.source)));
    mineRow.hidden = live; liveRows.hidden = !live;
    liveRate.textContent = nav.rate ? `${number(nav.rate)} Toman` : '—';
    refresh.hidden = !nav.key; refresh.disabled = navBusy;
    keyButton.textContent = nav.key ? 'Change Navasan key' : 'Add Navasan key';
    hint.textContent = live
      ? navMessage || (nav.rate ? `Navasan price from ${nav.time ? when(nav.time) : 'an unknown time'}.` : nav.key ? 'Tap Update now.' : 'Navasan needs a free key. Get it from @navasan_contact_bot in Telegram.')
      : rate ? `1 kr = ${number(rate)} Toman. Saved until you change it.` : data.rate ? 'Enter a number above zero.' : 'Type how many Toman one krona is worth.';
    warning.textContent = live && nav.rate && mine && farApart(nav.rate, mine)
      ? `Check before you use it: this is very different from your own rate, ${number(mine)} Toman.` : '';
    const r = rate && a !== null ? (fromSEK ? a * rate : a / rate) : null;
    result.textContent = r === null ? '—' : `${number(r)} ${CURRENCIES[to].unit}`;
    rial.textContent = r !== null && to === 'toman' ? `${number(r * 10)} Rial` : '';
  };
  const mineRow = h('div', { className: 'row' }, h('span', {}, '1 kr ='), rateInput, h('span', { className: 'muted' }, 'Toman'));
  const liveRate = h('strong', { className: 'amount num' }), warning = h('p', { className: 'hint minus' });
  const refresh = h('button', { className: 'row accent', onclick: updateNavasan }, 'Update now');
  const keyButton = h('button', { className: 'row accent', onclick: keyForm });
  const liveRows = h('div', { className: 'rows' }, h('div', { className: 'row' }, h('span', { className: 'grow' }, '1 kr ='), liveRate), refresh, keyButton);
  const sources = Object.entries({ mine: 'My rate', navasan: 'Navasan' }).map(([id, name]) =>
    h('button', { value: id, onclick: () => { setNav({ source: id }); update(); autoUpdate(); } }, name));
  onNavasan = () => update();
  rateInput.addEventListener('input', () => { if (!change(d => { d.rate = rateInput.value.trim(); })) rateInput.value = data.rate; update(); });
  input.addEventListener('input', () => { calcAmount = input.value; update(); });
  update();
  return [
    h('h1', {}, 'Calculator'),
    section('Rate', h('div', { className: 'segments two' }, sources), mineRow, liveRows), hint, warning,
    section('Amount', amount, h('button', { className: 'row accent', onclick: () => { fromSEK = !fromSEK; render(); } }, `⇅  Change to ${CURRENCIES[to].unit} → ${CURRENCIES[from].unit}`)),
    section('Result', h('div', { className: 'stack' }, result, rial)),
  ];
}

function keyForm() {
  const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, maxLength: 200, value: nav.key, ariaLabel: 'Navasan key' });
  openDialog(h('form', {
    onsubmit: e => {
      e.preventDefault();
      const key = input.value.trim();
      closeDialog();
      if (key !== nav.key) { navMessage = ''; setNav({ key }); }
      onNavasan?.();
      updateNavasan();
    },
  }, h('h3', {}, 'Navasan key'), h('p', {}, 'Get a free key in Telegram from @navasan_contact_bot and paste it here. It is saved only on this phone and is not in your backup.'),
    h('label', {}, 'Key'), h('div', { className: 'row boxed' }, input),
    h('div', { className: 'actions' }, h('button', { className: 'soft', type: 'button', onclick: closeDialog }, 'Cancel'), h('button', { className: 'solid', type: 'submit' }, 'Save'))));
}

function totalScreen() {
  const toman = total(data, 'toman'), sek = total(data, 'sek'), rate = currentRate();
  onNavasan = () => { if (!navBusy) render(); };
  const all = rate && toman / 100 + sek / 100 * rate;
  const last = Number(localStorage.getItem(BACKUP_KEY));
  const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => { if (picker.files[0]) restore(picker.files[0]); picker.value = ''; } });
  return [
    h('h1', {}, 'Total'),
    ...Object.entries(CURRENCIES).map(([cur, c]) => {
      const m = cur === 'toman' ? toman : sek, n = data.cards.filter(x => x.currency === cur).length;
      return section(c.title, h('div', { className: 'stack' }, h('span', { className: 'big num ' + (m < 0 ? 'minus' : cur) }, money(m, cur)),
        cur === 'toman' && h('span', { className: 'muted num' }, `${number(m / 10)} Rial`), h('small', { className: 'muted' }, n === 1 ? '1 card' : `${n} cards`)));
    }),
    section('Everything together', ...(rate ? [
      h('div', { className: 'row' }, h('span', { className: 'grow' }, 'In Toman'), h('span', { className: 'num' }, `${number(all)} Toman`)),
      h('div', { className: 'row' }, h('span', { className: 'grow' }, 'In krona'), h('span', { className: 'num' }, `${number(all / rate)} kr`)),
    ] : [h('p', { className: 'row muted' }, 'Set your rate in the Calculator tab to see both currencies as one amount.')])),
    rate && h('p', { className: 'hint' }, `Using ${rateText()}: 1 kr = ${number(rate)} Toman`),
    section('Backup', h('button', { className: 'row accent', disabled: damaged, onclick: backup }, 'Save a backup'),
      h('button', { className: 'row accent', onclick: () => picker.click() }, 'Restore a backup'), picker),
    h('p', { className: 'hint' }, (last ? `Last backup: ${when(last)}. ` : 'No backup yet. ') + 'Your data is only on this phone, and deleting the app can erase it. The backup file shows your amounts, so keep it private.'),
  ];
}

async function backup() {
  const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const file = new File([JSON.stringify(data, null, 1)], `exchange-backup-${day}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const url = URL.createObjectURL(file), a = h('a', { href: url, download: file.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    localStorage.setItem(BACKUP_KEY, String(Date.now()));
    render();
  } catch (e) { if (e.name !== 'AbortError') notice('No backup saved', 'The phone could not share the file. Try again.'); }
}

async function restore(file) {
  let next;
  try { next = validate(JSON.parse(await file.text())); }
  catch { notice('Not restored', 'This file is not a valid Exchange backup. Nothing was changed.'); return; }
  confirmDelete('Replace everything?', `The backup has ${next.cards.length} cards and ${next.transactions.length} transactions. It replaces the ${data.cards.length} cards and ${data.transactions.length} transactions in the app now.`, 'Replace',
    () => { if (store(next)) render(); });
}

function transactionsScreen() {
  const summary = h('div', { className: 'group' }), list = h('section');
  const custom = h('div', { className: 'dates' }, ...['from', 'to'].map(k => h('label', { className: 'row' }, h('span', { className: 'grow' }, k === 'from' ? 'From' : 'To'),
    h('input', { type: 'date', value: filter[k], onchange: e => { filter[k] = e.target.value; update(); } }))));
  const segments = Object.entries({ all: 'All', plus: '+ In', minus: '− Out' }).map(([id, name]) =>
    h('button', { value: id, onclick: () => { filter.sign = id; update(); } }, name));
  const select = h('select', { ariaLabel: 'Date', onchange: () => { filter.dates = select.value; update(); } },
    Object.entries({ any: 'Any date', today: 'Today', week: 'Last 7 days', month: 'This month', custom: 'Choose dates' }).map(([v, n]) => h('option', { value: v }, n)));
  select.value = filter.dates;

  const update = () => {
    const shown = data.transactions.filter(t => matches(t, filter));
    segments.forEach(s => s.setAttribute('aria-pressed', String(s.value === filter.sign)));
    custom.hidden = filter.dates !== 'custom';
    summary.replaceChildren(...Object.entries(CURRENCIES).map(([cur, c]) => {
      const a = shown.filter(t => t.currency === cur).map(t => t.amount), add = f => a.filter(f).reduce((x, y) => x + y, 0);
      const plus = add(x => x > 0), minus = add(x => x < 0);
      return h('div', { className: 'stack' }, h('span', { className: 'muted' }, c.title), h('strong', { className: 'mid num ' + tone(plus + minus) }, signed(plus + minus, cur)),
        h('small', { className: 'muted split num' }, h('span', {}, 'In ' + signed(plus, cur)), h('span', {}, 'Out ' + signed(minus, cur))));
    }));
    list.replaceChildren(h('h2', {}, shown.length === 1 ? '1 transaction' : `${shown.length} transactions`), h('div', { className: 'group' },
      ...(shown.length ? shown.map(t => transactionRow(t)) : [h('p', { className: 'row muted' }, data.transactions.length ? 'No transactions match this filter.' : 'Open a card and add or take out an amount. It appears here.')])));
  };
  update();
  return [h('h1', {}, 'Transactions'), h('section', {}, h('h2', {}, 'Combined'), summary),
    section('Filter', h('div', { className: 'segments' }, segments), h('label', { className: 'row' }, h('span', { className: 'grow' }, 'Date'), select), custom), list];
}

/* ---------- start ---------- */

load();
render();
autoUpdate();
document.addEventListener('visibilitychange', () => { if (!document.hidden) autoUpdate(); });
// Another open copy of the app changed the data.
window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) { load(); render(); } });
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
