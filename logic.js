// Money rules and data, with no screen code, so it can be tested by itself.
// All money is stored as whole hundredths, so adding and subtracting is exact.

export const CURRENCIES = {
  toman: { title: 'Iranian Toman', unit: 'Toman' },
  sek: { title: 'Swedish Krona', unit: 'kr' },
};
export const LIMIT = 1e12;

/** Reads "23.5", "23,5", "1 500 000", "1,500,000", "-23.5" and Persian digits. Returns null if it is not a number. */
export function parse(text) {
  let s = '';
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (ch >= '0' && ch <= '9') s += ch;
    else if (c >= 0x6f0 && c <= 0x6f9) s += c - 0x6f0;
    else if (c >= 0x660 && c <= 0x669) s += c - 0x660;
    else if (ch === '٫') s += '.';
    else if (ch === '٬' || ch === "'" || ch === '’' || /\s/.test(ch)) continue;
    else if (ch === '−' || ch === '-') s += '-';
    else if ('+.,'.includes(ch)) s += ch;
    else return null;
  }
  let sign = 1;
  if (s[0] === '-' || s[0] === '+') { if (s[0] === '-') sign = -1; s = s.slice(1); }
  if (/[-+]/.test(s) || !/\d/.test(s)) return null;

  const seps = s.replace(/\d/g, '');
  if (seps) {
    const last = seps.at(-1), i = s.lastIndexOf(last);
    const whole = s.slice(0, i), tail = s.slice(i + 1);
    let grouping;
    if (new Set(seps).size === 2) {
      if ([...seps].filter(x => x === last).length !== 1) return null; // the decimal sign appears once
      grouping = false;
    } else if (seps.length > 1) grouping = true;
    else grouping = tail.length === 3 && whole !== '' && whole[0] !== '0'; // "1,500" is fifteen hundred, "0.005" is not
    const digits = whole.replace(/\D/g, '');
    s = grouping ? digits + tail : (digits || '0') + '.' + (tail || '0');
  }
  const n = Number(s);
  return n <= LIMIT ? sign * n : null;
}

export const minor = n => Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(15)));

export const number = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n === 0 ? 0 : n).replace(/^-/, '−');
export const money = (m, cur) => number(m / 100) + (cur ? ' ' + CURRENCIES[cur].unit : '');
export const signed = (m, cur) => (m > 0 ? '+' : '') + money(m, cur);
export const editable = m => number(m / 100).replace('−', '-');

/** "1234567.5" -> "1,234,567.5". Expects only digits, one leading sign and "." as the decimal sign. */
function group(plain) {
  const [, sign, whole, rest] = plain.match(/^([-+]?)(\d*)(.*)$/);
  return sign + whole.replace(/\B(?=(\d{3})+$)/g, ',') + rest;
}

/**
 * Keeps a comma between every 3 digits while typing. The commas in the field are always ours, so a "," or "."
 * the person types is the decimal sign (a Swedish keypad only has ","). Returns the new text and cursor position.
 */
export function typed({ value, caret, before = '', inputType = '', data = null }) {
  if (inputType !== 'insertText' && !inputType.startsWith('delete')) {
    // Pasted or filled in: read it as a whole number text.
    const n = parse(value);
    const text = n === null ? value : (value.trim().startsWith('+') ? '+' : '') + editable(minor(n));
    return { value: text, caret: text.length };
  }
  let left = value.slice(0, caret), right = value.slice(caret);
  if (inputType === 'insertText' && data && /[.,٫]$/.test(data)) left = left.slice(0, -1) + '.';
  // Backspace on one of our commas removes the digit before it.
  if (inputType === 'deleteContentBackward' && value.replaceAll(',', '') === before.replaceAll(',', '')) left = left.slice(0, -1);

  const clean = t => [...t].map(ch => {
    const c = ch.codePointAt(0);
    if (c >= 0x6f0 && c <= 0x6f9) return String(c - 0x6f0);
    if (c >= 0x660 && c <= 0x669) return String(c - 0x660);
    return ch === '−' ? '-' : /[\d.+-]/.test(ch) ? ch : '';
  }).join('');
  const L = clean(left), all = L + clean(right);
  let plain = '', keep = 0, dot = -1;
  [...all].forEach((ch, i) => {
    if ('+-'.includes(ch) && plain !== '') return;
    if (ch === '.') { if (dot >= 0) return; dot = plain.length; }
    else if (dot >= 0 && plain.length - dot > 2) return; // two decimals, like the saved money
    plain += ch;
    if (i < L.length) keep = plain.length;
  });
  const text = group(plain);
  let pos = 0;
  for (let n = 0; n < keep; pos++) if (text[pos] !== ',') n++;
  return { value: text, caret: pos };
}

export const empty = () => ({ app: 'exchange', version: 1, cards: [], transactions: [], rate: '' });

export const history = (d, id) => d.transactions.filter(t => t.cardID === id);
export const balance = (d, card) => history(d, card.id).reduce((sum, t) => sum + t.amount, card.opening);
export const total = (d, cur) => d.cards.filter(c => c.currency === cur).reduce((sum, c) => sum + balance(d, c), 0);
export const rateOf = d => { const r = parse(d.rate); return r > 0 ? r : null; };

const startOfDay = (d, plus = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime();
const fromInput = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

/** f: { sign: all|plus|minus, dates: any|today|week|month|custom, from, to } with from/to as "YYYY-MM-DD" or "". */
export function matches(t, f, now = new Date()) {
  if (f.sign === 'plus' && t.amount < 0) return false;
  if (f.sign === 'minus' && t.amount > 0) return false;
  const d = new Date(t.date);
  switch (f.dates) {
    case 'today': return startOfDay(d) === startOfDay(now);
    case 'week': return t.date >= startOfDay(now, -6);
    case 'month': return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    case 'custom': {
      let { from, to } = f;
      if (from && to && from > to) [from, to] = [to, from];
      return (!from || t.date >= startOfDay(fromInput(from))) && (!to || t.date < startOfDay(fromInput(to), 1));
    }
    default: return true;
  }
}

/** Checks a backup or saved data completely. Throws if anything is wrong, so bad data never replaces good data. */
export function validate(x) {
  const text = (v, max) => typeof v === 'string' && v.length <= max;
  const fail = () => { throw new Error('This is not a valid Exchange backup.'); };
  if (!x || x.app !== 'exchange' || x.version !== 1 || !Array.isArray(x.cards) || !Array.isArray(x.transactions) || !text(x.rate, 50)) fail();
  const ids = new Set();
  const newID = id => { if (!text(id, 100) || !id || ids.has(id)) fail(); ids.add(id); return id; };
  const cards = x.cards.map(c => {
    if (!c || !text(c.name, 200) || !Object.hasOwn(CURRENCIES, c.currency) || !Number.isSafeInteger(c.opening)) fail();
    return { id: newID(c.id), name: c.name, currency: c.currency, opening: c.opening };
  });
  const transactions = x.transactions.map(t => {
    if (!t || !text(t.cardID, 100) || !text(t.cardName, 200) || !text(t.note, 1000) || !Object.hasOwn(CURRENCIES, t.currency)
      || !Number.isSafeInteger(t.amount) || t.amount === 0 || !Number.isFinite(t.date)) fail();
    return { id: newID(t.id), cardID: t.cardID, cardName: t.cardName, currency: t.currency, amount: t.amount, note: t.note, date: t.date };
  });
  transactions.sort((a, b) => b.date - a.date);
  return { app: 'exchange', version: 1, cards, transactions, rate: x.rate };
}

/** Reads Navasan's answer for the krona. Its prices are in Toman. Returns null if there is no usable price. */
export function navasanRate(json) {
  const item = json?.sek;
  const rate = Number(String(item?.value ?? '').replace(/,/g, ''));
  if (!(rate > 0 && rate <= LIMIT)) return null;
  const time = Number(item.timestamp) * 1000;
  return { rate, time: time > 0 ? time : null };
}

/** True when two rates are more than 20% apart. */
export const farApart = (a, b) => Math.max(a, b) / Math.min(a, b) > 1.2;
