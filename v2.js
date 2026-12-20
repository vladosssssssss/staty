// v2.js — новий інтерфейс «Моя стата». Дані: версія 'new' (ver: v2) в тій самій Firestore.
import * as db from './db.js?v=59';
import {
  PAY_METHODS, NEW_RULES_FROM, CONTRACT, toNum, round2, monthKey, shiftMonth, todayStr, isValidDateStr,
  computeStatusByPaidAmount, normalizeLead, normalizePayment, normalizePayout, normalizeSetting,
  createCalc, baseCommissionPct, USD_DIRECTIONS, DEFAULT_USD_PER_EUR
} from './calc.js?v=59';

const CFG = window.APP_CONFIG || {};
db.setVersion('new');
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => toNum(n).toLocaleString('uk-UA', { minimumFractionDigits: d, maximumFractionDigits: d });
const uah = n => nf(n, 0) + ' ₴';
const genId = p => p + '-' + ((window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2, 10));

const S = { user: null, leads: [], payments: [], legacyLeads: [], legacyPayments: [], payouts: [], settings: [], meta: {}, loaded: {}, month: monthKey(new Date()), q: '', openId: null, unsub: null };
const rate = () => toNum(S.meta.app && S.meta.app.uahRate) || toNum(CFG.UAH_RATE) || 1;
const usdRate = () => toNum(S.meta.app && S.meta.app.usdPerEur) || toNum(CFG.USD_PER_EUR) || DEFAULT_USD_PER_EUR;
const isUsd = l => !!l && l.currency === 'USD';
const sym = l => (isUsd(l) ? '$' : '€');
const money = (l, n) => nf(n, Math.abs(n % 1) > 0.004 ? 2 : 0) + ' ' + sym(l);
let C = null;
const calc = () => C || (C = createCalc({ leads: allLeads(), payments: S.payments, payouts: S.payouts, settings: S.settings, meta: S.meta, manualContractsAll: true }, new Date()));

function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'toast'; }, 4500); }
const guard = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); return true; } catch (e) { console.error(e); toast('Помилка: ' + ((e && e.code) || (e && e.message) || e), true); return false; } };

/* ---------- розрахунки ---------- */
// стара база: клієнти й оплати з попередньої версії (читаємо, щоб знаходити їх і додавати нові оплати)
const getLead = id => S.leads.find(x => x.id === id) || S.legacyLeads.find(x => x.id === id);
const isLegacy = l => !!l && !S.leads.some(x => x.id === l.id);
const activeLegacy = () => S.legacyLeads.filter(l => S.payments.some(p => p.leadId === l.id));
const allLeads = () => [...S.leads, ...activeLegacy()];
const paidRaw = id => [...S.payments, ...S.legacyPayments].filter(p => p.leadId === id && !p.cancelled).reduce((s, p) => s + toNum(p.amount), 0);
const leadPays = id => [...S.legacyPayments, ...S.payments].filter(p => p.leadId === id).sort((a, b) => String(a.date).localeCompare(String(b.date)));
// комісія менеджера з одного платежу, ₴ (після збору способу оплати)
function payCommissionUAH(l, amountRaw, feePct) {
  const net = toNum(amountRaw) * (1 - toNum(feePct) / 100);
  const eur = isUsd(l) ? net / usdRate() : net;
  return eur * calc().factor(l) * rate();
}
function statusOf(l) {
  const paid = paidRaw(l.id), price = toNum(l.price);
  if (l.cancelled) return ['Скасовано', 'r'];
  if (price > 0 && paid >= price - 0.005) return ['Оплачено', 'g'];
  if (l.status === CONTRACT) return ['Договір', 'c'];
  if (paid > 0) return ['Часткова', ''];
  return ['Бронь', 'n'];
}

/* ---------- відмальовка ---------- */
let queued = false;
const render = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; C = null; paint(); }); };

function monthTitle(m) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' }); }

function paint() {
  if (!S.user) return;
  const c = calc(), R = rate(), m = S.month;
  $('mLabel').textContent = monthTitle(m);
  $('rateBtn').textContent = 'Курс ' + nf(R, 3);
  const rows = c.monthRows(m);
  const earnEUR = allLeads().reduce((s, l) => s + c.leadCommissionFact(l, m), 0);
  const potEUR = rows.thisMonth.reduce((s, l) => s + c.leadCommissionPotential(l), 0);
  const gotUAH = S.payouts.filter(p => String(p.date).startsWith(m)).reduce((s, p) => s + toNum(p.amountUAH), 0);
  const left = earnEUR * R - gotUAH;
  $('tEarn').textContent = uah(earnEUR * R);
  $('tEarnSub').textContent = nf(earnEUR, 2) + ' € · платежі цього місяця';
  const paidEUR = allLeads().reduce((s, l) => { const v = c.actualPaidInMonth(l, m); return s + (isUsd(l) ? c.usdToEur(v) : v); }, 0);
  $('tPaidSub').textContent = 'клієнти сплатили: ' + nf(paidEUR, 2) + ' € (≈ ' + nf(paidEUR * R) + ' ₴)';
  $('tPot').textContent = uah(potEUR * R);
  const oweEUR = rows.thisMonth.reduce((s, l) => { const v = c.leadClientPotential(l); return s + (isUsd(l) ? c.usdToEur(v) : v); }, 0);
  $('tOweSub').textContent = 'клієнти ще винні: ' + nf(oweEUR, 2) + ' € (≈ ' + nf(oweEUR * R) + ' ₴)';
  $('tGot').textContent = uah(gotUAH);
  $('tGotSub').textContent = (left >= 0 ? 'ще не отримано: ' : 'отримано більше на ') + uah(Math.abs(left)) + ' (лише цей місяць)';
  $('tGotSub').classList.toggle('bad', left < -0.5);
  let list = [...rows.thisMonth, ...rows.extra]; const seen = new Set(list.map(l => l.id));
  allLeads().forEach(l => { if (!seen.has(l.id) && S.payments.some(p => p.leadId === l.id && !p.cancelled && String(p.date).startsWith(m))) { list.push(l); seen.add(l.id); } });
  const q = S.q.trim().toLowerCase().replace(/^[@#]/, '');
  if (q) list = [...S.leads, ...S.legacyLeads].filter(l => (l.clientName + ' ' + l.nickname + ' ' + l.number).toLowerCase().includes(q)).sort((a, b) => String(b.createdDate).localeCompare(String(a.createdDate)));
  $('list').innerHTML = list.length ? list.map(l => {
    const paid = paidRaw(l.id), price = toNum(l.price), pct = price > 0 ? Math.min(100, paid / price * 100) : 0;
    const [st, cls] = statusOf(l);
    const mEarn = c.leadCommissionFact(l, m) * R, tEarn = c.leadCommissionFact(l) * R;
    return `<div class="row ${l.cancelled ? 'off' : ''}" data-id="${esc(l.id)}">
      <div class="cell"><div class="nm">${esc(l.clientName || l.nickname || '—')}</div><div class="nick">${esc(l.nickname)} · #${l.number} · ${esc(l.createdDate)}</div></div>
      <div class="cell"><span class="tag n">${esc(l.direction)}</span><span class="tag">${esc(l.tariff)}</span>${isLegacy(l) ? '<span class="tag c">стара база</span>' : ''}</div>
      <div class="cell"><span class="mono">${money(l, paid)}</span> <span class="muted">/ ${money(l, price)}</span><div class="prog"><i style="width:${pct}%"></i></div></div>
      <div class="cell right"><span class="mono ${mEarn > 0 ? 'ok' : 'muted'}">${uah(mEarn)}</span><small>всього ${uah(tEarn)}</small></div>
      <div class="cell right"><span class="tag ${cls}">${st}</span></div></div>`;
  }).join('') : `<div class="empty">${q ? 'Нічого не знайдено' : 'У цьому місяці ще немає клієнтів. Натисни «+ Новий клієнт», або перегорни місяць.'}</div>`;

  if (S.pendingOpen && getLead(S.pendingOpen)) { const id = S.pendingOpen; S.pendingOpen = null; openDrawer(id); }
  else if (S.openId) paintDrawerTop();
}

/* ---------- панель клієнта ---------- */
const FS = { p: { cur: '€', method: 'fop', fee: 0, kind: 'full', contract: false, months: null }, n: { cur: '€', method: 'fop', fee: 0, kind: 'none', contract: false, months: null } };
// розстрочка monobank через Wayforpay: комісія банку за кількістю платежів (3–12) + 2% Wayforpay; для 12 міс. лишив 17% як у твоїх відомостях
const INSTALL_FEES = { 3: 5.2, 4: 6.4, 5: 8.2, 6: 9.5, 7: 10.6, 8: 11.8, 9: 13.1, 10: 14.3, 11: 15.5, 12: 17 };
const MONTH_OPTS = { installment: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], klarna: [3, 4, 6, 9, 12, 18, 24] };
const DEF_MONTHS = { installment: 12, klarna: 3 };
const feeFor = (m, mo) => (m === 'installment' ? (INSTALL_FEES[mo] != null ? INSTALL_FEES[mo] : 17) : (PAY_METHODS[m] ? PAY_METHODS[m].fee : 0));
const mLabel = k => (k === 'installment' ? 'Розстрочка monobank' : k === 'klarna' ? 'Klarna' : (PAY_METHODS[k] ? PAY_METHODS[k].label : 'ФОП'));
const monthsHTML = st => (MONTH_OPTS[st.method] ? `<label class="f">Кількість платежів (місяців)</label><div class="seg">${MONTH_OPTS[st.method].map(n => `<button data-mo="${n}" class="${st.months === n ? 'on' : ''}">${n}</button>`).join('')}</div>` : '');
const KINDS = { none: 'Без оплати', booking: 'Бронь', prepay: 'Передоплата', rest: 'Доплата', full: 'Повна оплата' };
const markOn = (root, attr, val) => root.querySelectorAll('[' + attr + ']').forEach(x => x.classList.toggle('on', x.getAttribute(attr) === String(val)));
const ctxLead = pre => (pre === 'p' ? getLead(S.openId) : draftLead());
const ctxPaid = pre => (pre === 'p' ? paidRaw(S.openId) : 0);
// блок «як оплатила клієнтка»: тип (бронь/передоплата/доплата/повна), сума, валюта, спосіб (ФОП / Wayforpay / розстрочка), збір, дата
function payBox(pre, l, o = {}) {
  const st = FS[pre], usd = isUsd(l);
  const kinds = o.none ? ['none', 'booking', 'prepay', 'full'] : ['booking', 'prepay', 'rest', 'full'];
  return `<div class="paybox" data-pre="${pre}">
    <div><label class="f">Що це за оплата</label><div class="seg" id="${pre}Kinds">${kinds.map(k => `<button data-k="${k}" class="${st.kind === k ? 'on' : ''}">${KINDS[k]}</button>`).join('')}</div></div>
    <div class="payfields" ${st.kind === 'none' ? 'hidden' : ''}>
      <button type="button" class="sw ${st.contract ? 'on' : ''}" data-ctr ${st.kind === 'booking' ? 'hidden' : ''}><i></i><span>Через договір<small>цей платіж — частина договору (доплата за договором)</small></span></button>
      <div class="g2"><div><label class="f">Сума</label><input class="in mono" id="${pre}Amt" type="number" min="0" step="0.01" placeholder="0"></div>
        <div><label class="f">Валюта</label><div class="seg">${usd ? '<button data-c="$" class="on">$</button>' : `<button data-c="€" class="${st.cur === '€' ? 'on' : ''}">€</button><button data-c="₴" class="${st.cur === '₴' ? 'on' : ''}">₴</button>`}</div></div></div>
      <div><label class="f">Як оплатила клієнтка</label><div class="seg">${Object.entries(PAY_METHODS).map(([k, v]) => `<button data-m="${k}" class="${st.method === k ? 'on' : ''}">${esc(mLabel(k))}</button>`).join('')}</div><div class="mo-box">${monthsHTML(st)}</div></div>
      <div class="${o.date ? 'g2' : ''}"><div><label class="f">Збір, % (з суми віднімається)</label><input class="in mono" id="${pre}Fee" type="number" min="0" max="100" step="0.1" value="${st.fee}"></div>
        ${o.date ? `<div><label class="f">Дата оплати</label><input class="in" id="${pre}Date" type="date" value="${todayStr()}"></div>` : ''}</div>
      <div class="preview" id="${pre}Prev"></div>
    </div></div>`;
}
function fillAmount(pre) {
  const st = FS[pre]; if (st.kind !== 'full' && st.kind !== 'rest') return;
  const l = ctxLead(pre), inp = $(pre + 'Amt'); if (!l || !inp) return;
  const rem = Math.max(toNum(l.price) - ctxPaid(pre), 0);
  inp.value = rem > 0 ? String(st.cur === '₴' ? round2(rem * rate() / (isUsd(l) ? usdRate() : 1)) : round2(rem)) : '';
}
const kindComment = pre => { const st = FS[pre], v = toNum($(pre + 'Amt').value); return (st.kind !== 'none' ? KINDS[st.kind] : '') + (st.contract && st.kind !== 'booking' ? ' · договір' : '') + (MONTH_OPTS[st.method] && st.months ? ' · ' + st.months + ' міс' : '') + (st.cur === '₴' ? ' · ' + nf(v, 0) + ' ₴' : ''); };
const chipsHTML = (direction, tariff, target) => { const t = tariffs(direction).find(x => x.tariff === tariff); const ps = t ? [t.price1, t.price2, t.price3].filter(v => v > 0) : []; return ps.length > 1 ? `<div class="chips" data-for="${target}">${ps.map(v => `<button type="button" data-price="${v}">${v}</button>`).join('')}</div>` : ''; };
const markChips = (target, val) => document.querySelectorAll(`.chips[data-for="${target}"] button`).forEach(b => b.classList.toggle('on', toNum(b.dataset.price) === toNum(val)));

function openDrawer(id) {
  const l = getLead(id); if (!l) return;
  S.openId = id; FS.p = { cur: isUsd(l) ? '$' : '€', method: 'fop', fee: 0, kind: paidRaw(l.id) > 0 ? 'rest' : 'full', contract: l.status === CONTRACT, months: null };
  const d = $('drawer');
  d.innerHTML = `<button class="x" data-act="close">✕</button>
    <h3>${esc(l.clientName || l.nickname)}</h3><div class="nick">${esc(l.nickname)} · #${l.number} · ${esc(l.direction)} / ${esc(l.tariff)}</div>${isLegacy(l) ? '<div class="hint">Клієнт зі старої бази. Нові оплати рахуються по-новому — в місяць дати платежу. Старі оплати можна виправити (✎). Дані клієнта не змінюються.</div>' : ''}
    <div id="dwTop"></div>
    <div class="sec"><h4>Новий платіж</h4><div class="addbox">${l.status === CONTRACT ? '<div class="hint">Договір: кожну частину (половину) вноси окремим платежем — тим способом, яким вона реально прийшла.</div>' : ''}<div id="pWrap">${payBox('p', l, { date: true })}</div>
      <button class="btn pri" data-act="addpay">Додати платіж</button></div></div>
    ${isLegacy(l) ? '' : `<div class="sec"><h4>Дані клієнта</h4><div class="addbox">
      <div class="g2"><div><label class="f">Імʼя</label><input class="in" id="eName" value="${esc(l.clientName)}"></div><div><label class="f">Нік</label><input class="in" id="eNick" value="${esc(l.nickname)}"></div></div>
      <div class="g2"><div><label class="f">Ціна тарифу, ${sym(l)}</label><input class="in mono" id="ePrice" type="number" step="0.01" value="${toNum(l.price)}">${chipsHTML(l.direction, l.tariff, 'ePrice')}</div><div><label class="f">Дата</label><input class="in" id="eDate" type="date" value="${esc(l.createdDate)}"></div></div>
      <div class="flags" id="eFlags"><button class="sw ${l.status === CONTRACT ? 'on' : ''}" data-flag="contract"><i></i><span>Договір<small>платежі вношу вручну</small></span></button><button class="sw bad ${l.cancelled ? 'on' : ''}" data-flag="cancelled"><i></i><span>Скасовано<small>клієнт відмовився</small></span></button></div>
      <div class="g2"><button class="btn" data-act="savelead">Зберегти</button><button class="btn danger" data-act="dellead">Видалити клієнта</button></div></div></div>`}`;
  $('shade').hidden = false; d.hidden = false; paintDrawerTop(); updatePreview('p'); markChips('ePrice', l.price);
}
function closeDrawer() { S.openId = null; $('drawer').hidden = true; $('shade').hidden = true; }

function paintDrawerTop() {
  const l = getLead(S.openId), box = $('dwTop'); if (!l || !box) return;
  const c = calc(), R = rate(), paid = paidRaw(l.id), price = toNum(l.price);
  const mine = c.leadCommissionFact(l) * R, remEur = Math.max(price - paid, 0) * (isUsd(l) ? 1 / usdRate() : 1), full = isLegacy(l) ? mine + remEur * c.factor(l) * R : price * (isUsd(l) ? 1 / usdRate() : 1) * c.factor(l) * R;
  box.innerHTML = `<div class="sec"><div class="kv">
      <div><small>Оплачено</small><b>${money(l, paid)}</b></div><div><small>Залишок</small><b>${money(l, Math.max(price - paid, 0))}</b></div><div><small>Ціна</small><b>${money(l, price)}</b></div>
      <div><small>${isLegacy(l) ? 'Комісія з нових оплат' : 'Моя комісія зараз'}</small><b class="ok">${uah(mine)}</b></div><div><small>Якщо оплатить все</small><b>${uah(full)}</b></div><div><small>Ставка</small><b>${nf(c.factor(l) * 100, 1)}%</b></div></div></div>
    <div class="sec"><h4>Платежі</h4>${leadPays(l.id).map(p => {
      const fee = toNum(p.feePct), meth = PAY_METHODS[p.method], old = !!p._old, editing = S.editPay === p.id;
      return `<div class="pay ${p.cancelled ? 'off' : ''}"><span class="muted mono">${esc(p.date)}</span>
        <span><b class="mono">${money(l, p.amount)}</b> <span class="tag n">${meth ? esc(mLabel(p.method).split(' ')[0]) : 'ФОП'}${p.months ? ' ' + p.months + ' міс' : ''}${fee ? ' −' + fee + '%' : ''}</span>${old ? ' <span class="tag c">стара</span>' : ''}${p.contract ? ' <span class="tag c">договір</span>' : ''}${p.comment ? `<small class="cm">${esc(p.comment)}</small>` : ''}</span>
        <span class="mono ${old ? 'muted' : 'ok'}">${uah(payCommissionUAH(l, p.amount, fee))}</span>
        <button class="btn sm" data-act="editpay" data-pid="${esc(p.id)}" title="Змінити спосіб оплати">✎</button>
        ${old ? '<span></span>' : `<button class="btn sm danger" data-act="delpay" data-pid="${esc(p.id)}">✕</button>`}</div>
        ${editing ? `<div class="pay-edit"><span class="muted">Як вона оплатила:</span><div class="seg">${Object.keys(PAY_METHODS).map(k => `<button data-pmeth="${k}" data-pid="${esc(p.id)}" class="${(p.method || 'fop') === k ? 'on' : ''}">${esc(mLabel(k))}</button>`).join('')}</div>${MONTH_OPTS[p.method] ? `<span class="muted">Платежів:</span><div class="seg">${MONTH_OPTS[p.method].map(n => `<button data-pmo="${n}" data-pid="${esc(p.id)}" data-pm="${esc(p.method)}" class="${p.months === n ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''}${old ? '<small class="muted">Змінюється і в старій версії.</small>' : ''}</div>` : ''}`;
    }).join('') || '<div class="muted">Платежів ще немає</div>'}</div>`;
}

function formAmountRaw(pre) {
  const l = ctxLead(pre), v = toNum($(pre + 'Amt').value);
  if (FS[pre].cur === '₴') return round2((v / rate()) * (isUsd(l) ? usdRate() : 1));
  return round2(v);
}
function updatePreview(pre) {
  const el = $(pre + 'Prev'); if (!el) return; const l = ctxLead(pre); if (!l) return;
  const raw = formAmountRaw(pre), fee = toNum($(pre + 'Fee').value);
  el.innerHTML = raw > 0 ? `${FS[pre].cur === '₴' ? '= ' + money(l, raw) + ' за курсом ' + nf(rate(), 3) + '. ' : ''}Моя комісія з цього платежу: <b>${uah(payCommissionUAH(l, raw, fee))}</b> · ставка ${nf(calc().factor(l) * 100, 1)}%` : 'Введи суму — покажу, скільки це тобі';
}

/* ---------- події ---------- */
async function addPayment() {
  const l = getLead(S.openId); if (!l) return;
  const raw = formAmountRaw('p'); if (!(raw > 0)) { toast('Вкажи суму', true); return; }
  const date = isValidDateStr($('pDate').value) ? $('pDate').value : todayStr();
  const fee = Math.min(100, Math.max(0, toNum($('pFee').value)));
  const payment = { id: genId('pay'), leadId: l.id, amount: raw, date, comment: kindComment('p'), method: FS.p.method, months: MONTH_OPTS[FS.p.method] ? FS.p.months : null, feePct: fee, contract: !!FS.p.contract && FS.p.kind !== 'booking', cancelled: false };
  const status = computeStatusByPaidAmount(payment.contract ? CONTRACT : l.status, l.price, paidRaw(l.id) + raw);
  if (await guard(() => db.savePayment({ payment, isNew: true, leadId: l.id, leadStatus: isLegacy(l) ? undefined : status }), 'Платіж додано')) { FS.p.kind = 'rest'; $('pWrap').innerHTML = payBox('p', l, { date: true }); updatePreview('p'); }
}

document.addEventListener('click', async e => {
  const t = e.target;
  const row = t.closest('.row'); if (row && !$('drawer').contains(t)) { openDrawer(row.dataset.id); return; }
  const act = t.closest('[data-act]'); const l = getLead(S.openId);
  if (t.id === 'shade') { closeDrawer(); closeModal(); return; }
  const bx = t.closest('.paybox'), pb = bx && t.closest('button[data-k],button[data-c],button[data-m],button[data-mo],button[data-ctr]');
  if (pb) {
    const pre = bx.dataset.pre, st = FS[pre];
    if (pb.hasAttribute('data-ctr')) { st.contract = !st.contract; pb.classList.toggle('on', st.contract); return; }
    if (pb.dataset.k) {
      st.kind = pb.dataset.k; bx.querySelector('.payfields').hidden = st.kind === 'none'; markOn(bx, 'data-k', st.kind); fillAmount(pre);
      const cb = bx.querySelector('[data-ctr]'); if (cb) { cb.hidden = st.kind === 'booking'; if (st.kind === 'booking') { st.contract = false; cb.classList.remove('on'); } }
    }
    else if (pb.dataset.c) { st.cur = pb.dataset.c; markOn(bx, 'data-c', st.cur); fillAmount(pre); }
    else if (pb.dataset.mo) { st.months = +pb.dataset.mo; st.fee = feeFor(st.method, st.months); $(pre + 'Fee').value = st.fee; markOn(bx, 'data-mo', st.months); }
    else { st.method = pb.dataset.m; st.months = DEF_MONTHS[st.method] || null; st.fee = feeFor(st.method, st.months); $(pre + 'Fee').value = st.fee; markOn(bx, 'data-m', st.method); bx.querySelector('.mo-box').innerHTML = monthsHTML(st); }
    updatePreview(pre); return;
  }
  const pm = t.closest('[data-pmeth],[data-pmo]');
  if (pm) { const pid = pm.dataset.pid, lead = getLead(S.openId); const k = pm.dataset.pmeth || pm.dataset.pm, mo = pm.dataset.pmo ? +pm.dataset.pmo : (DEF_MONTHS[k] || null);
    await guard(() => db.savePayment({ payment: { id: pid, method: k, months: MONTH_OPTS[k] ? mo : null, feePct: feeFor(k, mo) }, isNew: false, leadId: lead.id }), 'Спосіб оплати змінено'); return; }
  const ch = t.closest('.chips [data-price]');
  if (ch) { const tg = ch.closest('.chips').dataset.for; $(tg).value = ch.dataset.price; markChips(tg, ch.dataset.price); if (tg === 'nPrice') { fillAmount('n'); updatePreview('n'); } return; }
  if (t.closest('#eFlags [data-flag]')) { t.closest('[data-flag]').classList.toggle('on'); return; }
  if (!act) return;
  const a = act.dataset.act;
  if (a === 'close') closeDrawer();
  else if (a === 'addpay') await addPayment();
  else if (a === 'editpay') { S.editPay = S.editPay === act.dataset.pid ? null : act.dataset.pid; paintDrawerTop(); }
  else if (a === 'delpay') {
    if (!sureClick(act)) return;
    const pid = act.dataset.pid; const rest = paidRaw(l.id) - toNum((S.payments.find(p => p.id === pid) || {}).amount);
    await guard(() => db.deletePayment({ id: pid, leadId: l.id, leadStatus: isLegacy(l) ? undefined : computeStatusByPaidAmount(l.status, l.price, rest) }), 'Платіж видалено');
  } else if (a === 'savelead') {
    const flags = {}; document.querySelectorAll('#eFlags button').forEach(b => { flags[b.dataset.flag] = b.classList.contains('on'); });
    const date = isValidDateStr($('eDate').value) ? $('eDate').value : l.createdDate;
    const fields = { clientName: $('eName').value.trim(), nickname: $('eNick').value.trim(), price: toNum($('ePrice').value), cancelled: !!flags.cancelled, createdDate: date, month: date.substring(0, 7),
      status: flags.contract ? CONTRACT : computeStatusByPaidAmount('Бронь', toNum($('ePrice').value), paidRaw(l.id)) };
    await guard(() => db.saveLead({ id: l.id, fields }), 'Збережено');
  } else if (a === 'dellead') {
    if (!sureClick(act, 'Точно видалити?')) return;
    if (await guard(() => db.deleteLead(l.id), 'Клієнта видалено')) closeDrawer();
  } else if (a === 'closemodal') closeModal();
  else if (a === 'savenew') await saveNewLead();
  else if (a === 'saveprices') await savePrices();
  else if (a === 'savepayout') await savePayout();
  else if (a === 'delpayout') { if (sureClick(act)) await guard(() => db.deletePayout(act.dataset.pid), 'Видалено'); }
  else if (a === 'saverate') { const v = toNum($('rIn').value); if (v > 0 && await guard(() => db.saveRate(v), 'Курс збережено')) closeModal(); }
});
document.addEventListener('input', e => {
  const id = e.target.id, bx = e.target.closest('.paybox');
  if (bx && (id.endsWith('Amt') || id.endsWith('Fee'))) updatePreview(bx.dataset.pre);
  else if (id === 'nPrice') { markChips('nPrice', e.target.value); fillAmount('n'); updatePreview('n'); }
  else if (id === 'ePrice') markChips('ePrice', e.target.value);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeDrawer(); closeModal(); } });

function sureClick(btn, text) {
  if (btn.dataset.sure) { delete btn.dataset.sure; return true; }
  btn.dataset.sure = '1'; const old = btn.textContent; btn.textContent = text || 'Точно?';
  setTimeout(() => { delete btn.dataset.sure; btn.textContent = old; }, 3000); return false;
}

/* ---------- модалки ---------- */
function openModal(html, wide) { $('modal').innerHTML = html; $('modal').className = 'modal' + (wide ? ' wide' : ''); $('modal').hidden = false; $('shade').hidden = false; enhanceSelects($('modal')); }

/* власні випадаючі списки замість системних <select> (щоб був наш стиль) */
function closeSelects(except) { document.querySelectorAll('.cs').forEach(w => { if (w !== except) { w.querySelector('.cs-list').hidden = true; w.querySelector('.cs-btn').classList.remove('open'); } }); }
document.addEventListener('click', e => { if (!e.target.closest('.cs')) closeSelects(); });
function enhanceSelects(root) {
  root.querySelectorAll('select.sel:not([data-cs])').forEach(sel => {
    sel.dataset.cs = '1'; sel.style.display = 'none';
    const wrap = document.createElement('div'); wrap.className = 'cs';
    wrap.innerHTML = '<button type="button" class="cs-btn"><span></span><i></i></button><div class="cs-list" hidden></div>';
    sel.after(wrap);
    const btn = wrap.querySelector('.cs-btn'), list = wrap.querySelector('.cs-list');
    const sync = () => {
      btn.firstElementChild.textContent = (sel.options[sel.selectedIndex] || {}).text || '';
      list.innerHTML = [...sel.options].map((o, i) => `<div class="cs-opt ${i === sel.selectedIndex ? 'on' : ''}" data-i="${i}">${esc(o.text)}</div>`).join('');
    };
    sync();
    new MutationObserver(sync).observe(sel, { childList: true });
    sel.addEventListener('change', sync);
    btn.addEventListener('click', e => { e.stopPropagation(); const open = list.hidden; closeSelects(wrap); list.hidden = !open; btn.classList.toggle('open', open); });
    list.addEventListener('click', e => { const o = e.target.closest('.cs-opt'); if (!o) return; sel.selectedIndex = +o.dataset.i; sel.dispatchEvent(new Event('change')); list.hidden = true; btn.classList.remove('open'); });
  });
}
function closeModal() { $('modal').hidden = true; if (!S.openId) $('shade').hidden = true; }

const dirs = () => [...new Set(S.settings.map(s => s.direction))];
const tariffs = d => S.settings.filter(s => s.direction === d).sort((a, b) => a.order - b.order);

function draftLead() {
  const direction = $('nDir').value, tariff = $('nTar').value, price = toNum($('nPrice').value);
  const sRow = tariffs(direction).find(x => x.tariff === tariff);
  const date = isValidDateStr($('nDate').value) ? $('nDate').value : todayStr();
  const contract = FS.n.contract && FS.n.kind !== 'none' && FS.n.kind !== 'booking';
  return { id: S.draftId || (S.draftId = genId('lead')), clientName: $('nName').value.trim(), nickname: $('nNick').value.trim(), direction, tariff, price, currency: 'EUR',
    commissionPercent: date.substring(0, 7) >= NEW_RULES_FROM ? baseCommissionPct(direction, tariff) : toNum(sRow && sRow.percent),
    status: contract ? CONTRACT : 'Бронь', comment: '', createdDate: date, month: date.substring(0, 7), cancelled: false };
}
function renderNPay() {
  const l = draftLead(); FS.n.cur = isUsd(l) ? '$' : (FS.n.cur === '$' ? '€' : FS.n.cur);
  $('nPay').innerHTML = payBox('n', l, { none: true }); fillAmount('n'); updatePreview('n');
}
$('btnNew').addEventListener('click', () => {
  const ds = dirs(); S.draftId = null; FS.n = { cur: '€', method: 'fop', fee: 0, kind: 'none' };
  openModal(`<h3>Новий клієнт</h3>
    <div class="g2"><div><label class="f">Імʼя</label><input class="in" id="nName"></div><div><label class="f">Нік (@…)</label><input class="in" id="nNick"></div></div>
    <div class="g2"><div><label class="f">Напрямок</label><select class="sel" id="nDir">${ds.map(d => `<option>${esc(d)}</option>`).join('')}</select></div><div><label class="f">Тариф</label><select class="sel" id="nTar"></select></div></div>
    <div class="g2"><div><label class="f">Ціна</label><input class="in mono" id="nPrice" type="number" step="0.01"><div id="nChipsBox"></div></div><div><label class="f">Дата</label><input class="in" id="nDate" type="date" value="${todayStr()}"></div></div>
    <div class="sec2"><h4>Оплата</h4><div class="addbox" id="nPay"></div></div>
    <div class="g2"><button class="btn" data-act="closemodal">Скасувати</button><button class="btn pri" data-act="savenew">Додати</button></div>`, true);
  const fillP = () => { const sRow = tariffs($('nDir').value).find(x => x.tariff === $('nTar').value); if (!sRow) return; const ps = [sRow.price1, sRow.price2, sRow.price3].filter(v => v > 0); $('nPrice').value = ps[0] || ''; $('nChipsBox').innerHTML = chipsHTML($('nDir').value, $('nTar').value, 'nPrice'); markChips('nPrice', $('nPrice').value); renderNPay(); };
  const fillT = () => { $('nTar').innerHTML = tariffs($('nDir').value).map(x => `<option>${esc(x.tariff)}</option>`).join(''); fillP(); };
  $('nDir').onchange = fillT; $('nTar').onchange = fillP; fillT();
});

async function saveNewLead() {
  const lead = draftLead(), { price } = lead; S.draftId = null;
  if (!lead.clientName && !lead.nickname) { toast('Вкажи імʼя або нік', true); return; }
  if (!(price > 0)) { toast('Вкажи ціну', true); return; }
  let payment = null; const st = FS.n;
  if (st.kind !== 'none') {
    const raw = formAmountRaw('n'); if (!(raw > 0)) { toast('Вкажи суму оплати або обери «Без оплати»', true); return; }
    payment = { id: genId('pay'), leadId: lead.id, amount: raw, date: lead.createdDate, comment: kindComment('n'), method: st.method, months: MONTH_OPTS[st.method] ? st.months : null, feePct: Math.min(100, Math.max(0, toNum($('nFee').value))), contract: lead.status === CONTRACT, cancelled: false };
    lead.status = computeStatusByPaidAmount(lead.status, price, raw);
  }
  const maxN = Math.max(0, ...S.leads.map(l => toNum(l.number)), toNum(S.meta.counters && S.meta.counters.lastLeadNumber));
  if (await guard(() => db.addLead({ lead, payment, localMaxNumber: maxN }), 'Клієнта додано')) { closeModal(); S.month = lead.month; S.pendingOpen = lead.id; render(); }
}

function payoutModal() {
  const hist = S.payouts.filter(p => String(p.date).startsWith(S.month)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  openModal(`<h3>Отримано від команди · ${esc(monthTitle(S.month))}</h3>
    <div class="g3"><div><label class="f">Сума, ₴</label><input class="in mono" id="oAmt" type="number" step="0.01"></div><div><label class="f">Дата</label><input class="in" id="oDate" type="date" value="${todayStr().startsWith(S.month) ? todayStr() : S.month + '-01'}"></div><div><label class="f">Коментар</label><input class="in" id="oCom" placeholder="за що"></div></div>
    <button class="btn pri" data-act="savepayout">Записати</button>
    <div class="sec" style="margin-top:4px"><h4>За цей місяць</h4>${hist.map(p => `<div class="pay" style="grid-template-columns:90px 1fr auto"><span class="muted mono">${esc(p.date)}</span><span><b class="mono">${uah(p.amountUAH)}</b> <span class="muted">${esc(p.comment)}</span></span><button class="btn sm danger" data-act="delpayout" data-pid="${esc(p.id)}">✕</button></div>`).join('') || '<div class="muted">Поки порожньо</div>'}</div>
    <button class="btn" data-act="closemodal">Закрити</button>`);
}
$('btnPayout').addEventListener('click', payoutModal); $('btnPayoutList').addEventListener('click', payoutModal);
async function savePayout() {
  const amountUAH = round2(toNum($('oAmt').value)); if (!(amountUAH > 0)) { toast('Вкажи суму', true); return; }
  const R = rate(), date = isValidDateStr($('oDate').value) ? $('oDate').value : todayStr();
  const payout = { id: genId('out'), date, amount: Math.round(amountUAH / R * 1e6) / 1e6, amountUAH, rate: R, comment: $('oCom').value.trim(), bonus: 0, extraPercent: 0, extraAmount: 0 };
  if (await guard(() => db.savePayout({ payout, isNew: true }), 'Записано')) payoutModal();
}
/* ---------- тарифи та ціни ---------- */
$('pricesBtn').addEventListener('click', () => {
  const ds = dirs();
  openModal(`<h3>Тарифи та ціни</h3><div class="muted">Ціни, що підставляються в нового клієнта. Старих клієнтів не чіпають.</div>
    <div class="pr-scroll">${ds.map(d => `<div class="pr-dir"><h4>${esc(d)}${USD_DIRECTIONS.includes(d) ? '' : ''}</h4>
      <div class="pr-head"><span></span><span>Повна</span><span>Завдаток</span><span>Розстрочка / зараз</span></div>
      ${tariffs(d).map(t => `<div class="pr-row" data-dir="${esc(d)}" data-tar="${esc(t.tariff)}"><b>${esc(t.tariff)}</b>
        <input class="in mono" type="number" min="0" step="1" data-k="price1" value="${t.price1 || ''}"><input class="in mono" type="number" min="0" step="1" data-k="price2" value="${t.price2 || ''}"><input class="in mono" type="number" min="0" step="1" data-k="price3" value="${t.price3 || ''}"></div>`).join('')}</div>`).join('')}</div>
    <div class="g2"><button class="btn" data-act="closemodal">Скасувати</button><button class="btn pri" data-act="saveprices">Зберегти ціни</button></div>`, true);
});
async function savePrices() {
  const changes = [];
  document.querySelectorAll('#modal .pr-row').forEach(row => {
    const t = S.settings.find(x => x.direction === row.dataset.dir && x.tariff === row.dataset.tar); if (!t) return;
    const v = k => toNum(row.querySelector(`[data-k="${k}"]`).value);
    const n = { price1: v('price1'), price2: v('price2'), price3: v('price3') };
    if (n.price1 !== t.price1 || n.price2 !== t.price2 || n.price3 !== t.price3) changes.push({ direction: t.direction, tariff: t.tariff, percent: t.percent, order: t.order, ...n });
  });
  if (!changes.length) { toast('Нічого не змінено'); closeModal(); return; }
  if (await guard(async () => { for (const c of changes) await db.saveSetting(c); }, 'Ціни збережено: ' + changes.length)) closeModal();
}
$('rateBtn').addEventListener('click', () => openModal(`<h3>Курс ₴ за 1 €</h3><input class="in mono" id="rIn" type="number" step="0.001" value="${rate()}"><div class="muted">Спільний для старої та нової версії. Використовується для переведення € → ₴.</div><div class="g2"><button class="btn" data-act="closemodal">Скасувати</button><button class="btn pri" data-act="saverate">Зберегти</button></div>`));

$('mPrev').addEventListener('click', () => { S.month = shiftMonth(S.month, -1); render(); });
$('mNext').addEventListener('click', () => { S.month = shiftMonth(S.month, 1); render(); });
$('q').addEventListener('input', e => { S.q = e.target.value; render(); });
$('oldLink').addEventListener('click', () => { try { localStorage.setItem('staty.ver', 'old'); } catch (e) { /* без localStorage */ } });

/* ---------- вхід і дані ---------- */
function showLogin(msg) { $('app').hidden = true; $('loginBox').hidden = false; $('lErr').hidden = !msg; $('lErr').textContent = msg || ''; }
function start(user) {
  S.user = user; $('loginBox').hidden = true; $('app').hidden = false;
  const on = key => docs => {
    if (key === 'meta') { S.meta = {}; docs.forEach(d => { S.meta[d.id] = d; }); }
    else if (key === 'leads') S.leads = docs.map(normalizeLead);
    else if (key === 'payments') S.payments = docs.map(normalizePayment);
    else if (key === 'payouts') S.payouts = docs.map(d => normalizePayout(d, rate()));
    else if (key === 'settings') S.settings = docs.map(normalizeSetting);
    render();
  };
  S.unsubLegacy = db.subscribeLegacy({ leads: docs => { S.legacyLeads = docs.map(normalizeLead); render(); }, payments: docs => { S.legacyPayments = docs.map(normalizePayment).map(p => ({ ...p, _old: true })); render(); }, error: (e, n) => console.error('legacy', n, e) });
  S.unsub = db.subscribe({ leads: on('leads'), payments: on('payments'), payouts: on('payouts'), settings: on('settings'), meta: on('meta'), error: (e, n) => { console.error(n, e); toast('Помилка даних: ' + (e.code || e.message), true); } });
}
$('lEmail').value = CFG.OWNER_EMAIL || '';
$('lGo').addEventListener('click', async () => { try { await db.signInWithPassword($('lEmail').value, $('lPass').value); $('lPass').value = ''; } catch (e) { showLogin('Не вдалося увійти: ' + (e.code || e.message)); } });
$('logout').addEventListener('click', async () => { if (S.unsub) S.unsub(); if (S.unsubLegacy) S.unsubLegacy(); S.user = null; try { await db.signOutUser(); } catch (e) { console.error(e); } showLogin(''); });

try { db.init(CFG.FIREBASE); } catch (e) { showLogin('Firebase: ' + e.message); }
db.onAuthChange(user => {
  if (!user) { showLogin(''); return; }
  if (CFG.OWNER_EMAIL && String(user.email).toLowerCase() !== CFG.OWNER_EMAIL.toLowerCase()) { db.signOutUser(); showLogin('Доступ лише для ' + CFG.OWNER_EMAIL); return; }
  if (!S.user) start(user);
});
