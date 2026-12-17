// v2.js — новий інтерфейс «Моя стата». Дані: версія 'new' (ver: v2) в тій самій Firestore.
import * as db from './db.js?v=58';
import {
  PAY_METHODS, NEW_RULES_FROM, CONTRACT, toNum, round2, monthKey, shiftMonth, todayStr, isValidDateStr,
  computeStatusByPaidAmount, normalizeLead, normalizePayment, normalizePayout, normalizeSetting,
  createCalc, baseCommissionPct, USD_DIRECTIONS, DEFAULT_USD_PER_EUR
} from './calc.js?v=58';

const CFG = window.APP_CONFIG || {};
db.setVersion('new');
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => toNum(n).toLocaleString('uk-UA', { minimumFractionDigits: d, maximumFractionDigits: d });
const uah = n => nf(n, 0) + ' ₴';
const genId = p => p + '-' + ((window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2, 10));

const S = { user: null, leads: [], payments: [], payouts: [], settings: [], meta: {}, loaded: {}, month: monthKey(new Date()), q: '', openId: null, unsub: null };
const rate = () => toNum(S.meta.app && S.meta.app.uahRate) || toNum(CFG.UAH_RATE) || 1;
const usdRate = () => toNum(S.meta.app && S.meta.app.usdPerEur) || toNum(CFG.USD_PER_EUR) || DEFAULT_USD_PER_EUR;
const isUsd = l => !!l && l.currency === 'USD';
const sym = l => (isUsd(l) ? '$' : '€');
const money = (l, n) => nf(n, Math.abs(n % 1) > 0.004 ? 2 : 0) + ' ' + sym(l);
let C = null;
const calc = () => C || (C = createCalc({ leads: S.leads, payments: S.payments, payouts: S.payouts, settings: S.settings, meta: S.meta, manualContractsAll: true }, new Date()));

function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'toast'; }, 4500); }
const guard = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); return true; } catch (e) { console.error(e); toast('Помилка: ' + ((e && e.code) || (e && e.message) || e), true); return false; } };

/* ---------- розрахунки ---------- */
const paidRaw = id => S.payments.filter(p => p.leadId === id && !p.cancelled).reduce((s, p) => s + toNum(p.amount), 0);
const leadPays = id => S.payments.filter(p => p.leadId === id).sort((a, b) => String(a.date).localeCompare(String(b.date)));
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
  const earnEUR = S.leads.reduce((s, l) => s + c.leadCommissionFact(l, m), 0);
  const allEUR = S.leads.reduce((s, l) => s + c.leadCommissionFact(l), 0);
  const potEUR = S.leads.reduce((s, l) => s + c.leadCommissionPotential(l), 0);
  const gotUAH = S.payouts.reduce((s, p) => s + toNum(p.amountUAH), 0);
  const bal = allEUR * R - gotUAH;
  $('tEarn').textContent = uah(earnEUR * R);
  $('tEarnSub').textContent = nf(earnEUR, 2) + ' € · лише платежі цього місяця';
  $('tPot').textContent = uah(potEUR * R);
  $('tBal').textContent = uah(bal);
  $('tBal').classList.toggle('bad', bal < -0.5);
  $('tBalSub').textContent = 'зароблено всього ' + uah(allEUR * R) + ' · отримано ' + uah(gotUAH);

  const rows = c.monthRows(m); let list = [...rows.thisMonth, ...rows.extra];
  const q = S.q.trim().toLowerCase().replace(/^[@#]/, '');
  if (q) list = S.leads.filter(l => (l.clientName + ' ' + l.nickname + ' ' + l.number).toLowerCase().includes(q)).sort((a, b) => String(b.createdDate).localeCompare(String(a.createdDate)));
  $('list').innerHTML = list.length ? list.map(l => {
    const paid = paidRaw(l.id), price = toNum(l.price), pct = price > 0 ? Math.min(100, paid / price * 100) : 0;
    const [st, cls] = statusOf(l);
    const mEarn = c.leadCommissionFact(l, m) * R, tEarn = c.leadCommissionFact(l) * R;
    return `<div class="row ${l.cancelled ? 'off' : ''}" data-id="${esc(l.id)}">
      <div class="cell"><div class="nm">${esc(l.clientName || l.nickname || '—')}</div><div class="nick">${esc(l.nickname)} · #${l.number} · ${esc(l.createdDate)}</div></div>
      <div class="cell"><span class="tag n">${esc(l.direction)}</span><span class="tag">${esc(l.tariff)}</span></div>
      <div class="cell"><span class="mono">${money(l, paid)}</span> <span class="muted">/ ${money(l, price)}</span><div class="prog"><i style="width:${pct}%"></i></div></div>
      <div class="cell right"><span class="mono ${mEarn > 0 ? 'ok' : 'muted'}">${uah(mEarn)}</span><small>всього ${uah(tEarn)}</small></div>
      <div class="cell right"><span class="tag ${cls}">${st}</span></div></div>`;
  }).join('') : `<div class="empty">${q ? 'Нічого не знайдено' : 'У цьому місяці ще немає клієнтів. Натисни «+ Новий клієнт», або перегорни місяць.'}</div>`;

  if (S.pendingOpen && S.leads.some(l => l.id === S.pendingOpen)) { const id = S.pendingOpen; S.pendingOpen = null; openDrawer(id); }
  else if (S.openId) paintDrawerTop();
}

/* ---------- панель клієнта ---------- */
const form = { cur: '€', method: 'fop', fee: 0 };

function openDrawer(id) {
  const l = S.leads.find(x => x.id === id); if (!l) return;
  S.openId = id; Object.assign(form, { cur: isUsd(l) ? '$' : '€', method: 'fop', fee: 0 });
  const d = $('drawer');
  d.innerHTML = `<button class="x" data-act="close">✕</button>
    <h3>${esc(l.clientName || l.nickname)}</h3><div class="nick">${esc(l.nickname)} · #${l.number} · ${esc(l.direction)} / ${esc(l.tariff)}</div>
    <div id="dwTop"></div>
    <div class="sec"><h4>Новий платіж</h4><div class="addbox">
      <div class="g2"><div><label class="f">Сума</label><input class="in mono" id="pAmt" type="number" min="0" step="0.01" placeholder="0"></div>
        <div><label class="f">Валюта</label><div class="seg" id="pCur">${isUsd(l) ? '<button class="on" data-cur="$">$</button>' : '<button class="on" data-cur="€">€</button><button data-cur="₴">₴</button>'}</div></div></div>
      <div><label class="f">Як оплатив клієнт</label><div class="seg" id="pMeth">${Object.entries(PAY_METHODS).map(([k, v]) => `<button data-m="${k}" class="${k === 'fop' ? 'on' : ''}">${esc(v.label)}</button>`).join('')}</div></div>
      <div class="g2"><div><label class="f">Збір, %</label><input class="in mono" id="pFee" type="number" min="0" max="100" step="0.1" value="0"></div>
        <div><label class="f">Дата</label><input class="in" id="pDate" type="date" value="${todayStr()}"></div></div>
      <div class="preview" id="pPrev"></div>
      <button class="btn pri" data-act="addpay">Додати платіж</button></div></div>
    <div class="sec"><h4>Дані клієнта</h4><div class="addbox">
      <div class="g2"><div><label class="f">Імʼя</label><input class="in" id="eName" value="${esc(l.clientName)}"></div><div><label class="f">Нік</label><input class="in" id="eNick" value="${esc(l.nickname)}"></div></div>
      <div class="g2"><div><label class="f">Ціна тарифу, ${sym(l)}</label><input class="in mono" id="ePrice" type="number" step="0.01" value="${toNum(l.price)}"></div><div><label class="f">Дата</label><input class="in" id="eDate" type="date" value="${esc(l.createdDate)}"></div></div>
      <div class="seg" id="eFlags"><button data-flag="contract" class="${l.status === CONTRACT ? 'on' : ''}">Договір</button><button data-flag="cancelled" class="${l.cancelled ? 'on' : ''}">Скасовано</button></div>
      <div class="g2"><button class="btn" data-act="savelead">Зберегти</button><button class="btn danger" data-act="dellead">Видалити клієнта</button></div></div></div>`;
  $('shade').hidden = false; d.hidden = false; paintDrawerTop(); updatePreview();
}
function closeDrawer() { S.openId = null; $('drawer').hidden = true; $('shade').hidden = true; }

function paintDrawerTop() {
  const l = S.leads.find(x => x.id === S.openId), box = $('dwTop'); if (!l || !box) return;
  const c = calc(), R = rate(), paid = paidRaw(l.id), price = toNum(l.price);
  const mine = c.leadCommissionFact(l) * R, full = price * (isUsd(l) ? 1 / usdRate() : 1) * c.factor(l) * R;
  box.innerHTML = `<div class="sec"><div class="kv">
      <div><small>Оплачено</small><b>${money(l, paid)}</b></div><div><small>Залишок</small><b>${money(l, Math.max(price - paid, 0))}</b></div><div><small>Ціна</small><b>${money(l, price)}</b></div>
      <div><small>Моя комісія зараз</small><b class="ok">${uah(mine)}</b></div><div><small>Якщо оплатить все</small><b>${uah(full)}</b></div><div><small>Ставка</small><b>${nf(c.factor(l) * 100, 1)}%</b></div></div></div>
    <div class="sec"><h4>Платежі</h4>${leadPays(l.id).map(p => {
      const fee = toNum(p.feePct), meth = PAY_METHODS[p.method];
      return `<div class="pay ${p.cancelled ? 'off' : ''}"><span class="muted mono">${esc(p.date)}</span>
        <span><b class="mono">${money(l, p.amount)}</b> <span class="tag n">${meth ? esc(meth.label.split(' ')[0]) : 'ФОП'}${fee ? ' −' + fee + '%' : ''}</span></span>
        <span class="mono ok">${uah(payCommissionUAH(l, p.amount, fee))}</span><button class="btn sm danger" data-act="delpay" data-pid="${esc(p.id)}">✕</button></div>`;
    }).join('') || '<div class="muted">Платежів ще немає</div>'}</div>`;
}

function formAmountRaw(l) {
  const v = toNum($('pAmt').value);
  if (form.cur === '₴') return round2((v / rate()) * (isUsd(l) ? usdRate() : 1));
  return round2(v);
}
function updatePreview() {
  const l = S.leads.find(x => x.id === S.openId); if (!l || !$('pPrev')) return;
  const raw = formAmountRaw(l), fee = toNum($('pFee').value);
  $('pPrev').innerHTML = raw > 0 ? `${form.cur === '₴' ? '= ' + money(l, raw) + ' за курсом ' + nf(rate(), 3) + '. ' : ''}Моя комісія з цього платежу: <b>${uah(payCommissionUAH(l, raw, fee))}</b>` : 'Введи суму — покажу, скільки це тобі';
}

/* ---------- події ---------- */
async function addPayment() {
  const l = S.leads.find(x => x.id === S.openId); if (!l) return;
  const raw = formAmountRaw(l); if (!(raw > 0)) { toast('Вкажи суму', true); return; }
  const date = isValidDateStr($('pDate').value) ? $('pDate').value : todayStr();
  const fee = Math.min(100, Math.max(0, toNum($('pFee').value)));
  const payment = { id: genId('pay'), leadId: l.id, amount: raw, date, comment: form.cur === '₴' ? `${nf(toNum($('pAmt').value), 0)} ₴` : '', method: form.method, feePct: fee, cancelled: false };
  const status = computeStatusByPaidAmount(l.status, l.price, paidRaw(l.id) + raw);
  if (await guard(() => db.savePayment({ payment, isNew: true, leadId: l.id, leadStatus: status }), 'Платіж додано')) { $('pAmt').value = ''; updatePreview(); }
}

document.addEventListener('click', async e => {
  const t = e.target;
  const row = t.closest('.row'); if (row && !$('drawer').contains(t)) { openDrawer(row.dataset.id); return; }
  const act = t.closest('[data-act]'); const l = S.leads.find(x => x.id === S.openId);
  if (t.id === 'shade') { closeDrawer(); closeModal(); return; }
  if (t.closest('#pCur [data-cur]')) { form.cur = t.closest('[data-cur]').dataset.cur; document.querySelectorAll('#pCur button').forEach(b => b.classList.toggle('on', b.dataset.cur === form.cur)); updatePreview(); return; }
  if (t.closest('#pMeth [data-m]')) { form.method = t.closest('[data-m]').dataset.m; $('pFee').value = PAY_METHODS[form.method].fee; document.querySelectorAll('#pMeth button').forEach(b => b.classList.toggle('on', b.dataset.m === form.method)); updatePreview(); return; }
  if (t.closest('#eFlags [data-flag]')) { t.closest('[data-flag]').classList.toggle('on'); return; }
  if (!act) return;
  const a = act.dataset.act;
  if (a === 'close') closeDrawer();
  else if (a === 'addpay') await addPayment();
  else if (a === 'delpay') {
    if (!sureClick(act)) return;
    const pid = act.dataset.pid; const rest = paidRaw(l.id) - toNum((S.payments.find(p => p.id === pid) || {}).amount);
    await guard(() => db.deletePayment({ id: pid, leadId: l.id, leadStatus: computeStatusByPaidAmount(l.status, l.price, rest) }), 'Платіж видалено');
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
  else if (a === 'savepayout') await savePayout();
  else if (a === 'delpayout') { if (sureClick(act)) await guard(() => db.deletePayout(act.dataset.pid), 'Видалено'); }
  else if (a === 'saverate') { const v = toNum($('rIn').value); if (v > 0 && await guard(() => db.saveRate(v), 'Курс збережено')) closeModal(); }
});
document.addEventListener('input', e => { if (e.target.id === 'pAmt' || e.target.id === 'pFee') updatePreview(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeDrawer(); closeModal(); } });

function sureClick(btn, text) {
  if (btn.dataset.sure) { delete btn.dataset.sure; return true; }
  btn.dataset.sure = '1'; const old = btn.textContent; btn.textContent = text || 'Точно?';
  setTimeout(() => { delete btn.dataset.sure; btn.textContent = old; }, 3000); return false;
}

/* ---------- модалки ---------- */
function openModal(html) { $('modal').innerHTML = html; $('modal').hidden = false; $('shade').hidden = false; }
function closeModal() { $('modal').hidden = true; if (!S.openId) $('shade').hidden = true; }

const dirs = () => [...new Set(S.settings.map(s => s.direction))];
const tariffs = d => S.settings.filter(s => s.direction === d).sort((a, b) => a.order - b.order);

$('btnNew').addEventListener('click', () => {
  const ds = dirs();
  openModal(`<h3>Новий клієнт</h3>
    <div class="g2"><div><label class="f">Імʼя</label><input class="in" id="nName"></div><div><label class="f">Нік (@…)</label><input class="in" id="nNick"></div></div>
    <div class="g2"><div><label class="f">Напрямок</label><select class="sel" id="nDir">${ds.map(d => `<option>${esc(d)}</option>`).join('')}</select></div><div><label class="f">Тариф</label><select class="sel" id="nTar"></select></div></div>
    <div class="g2"><div><label class="f">Ціна</label><input class="in mono" id="nPrice" type="number" step="0.01"><div class="seg" id="nChips" style="margin-top:6px"></div></div><div><label class="f">Дата</label><input class="in" id="nDate" type="date" value="${todayStr()}"></div></div>
    <div class="seg" id="nFlags"><button data-flag="contract">Договір (вноситиму платежі вручну)</button></div>
    <div class="g2"><button class="btn" data-act="closemodal">Скасувати</button><button class="btn pri" data-act="savenew">Додати</button></div>`);
  const fillT = () => { $('nTar').innerHTML = tariffs($('nDir').value).map(s => `<option>${esc(s.tariff)}</option>`).join(''); fillP(); };
  const fillP = () => { const s = tariffs($('nDir').value).find(x => x.tariff === $('nTar').value); if (!s) return; const ps = [s.price1, s.price2, s.price3].filter(v => v > 0); $('nPrice').value = ps[0] || ''; $('nChips').innerHTML = ps.length > 1 ? ps.map(v => `<button data-price="${v}">${v}</button>`).join('') : ''; };
  $('nDir').onchange = fillT; $('nTar').onchange = fillP; fillT();
  $('nChips').onclick = e => { const b = e.target.closest('[data-price]'); if (b) $('nPrice').value = b.dataset.price; };
  $('nFlags').onclick = e => { const b = e.target.closest('button'); if (b) b.classList.toggle('on'); };
});

async function saveNewLead() {
  const name = $('nName').value.trim(), nick = $('nNick').value.trim(), direction = $('nDir').value, tariff = $('nTar').value, price = toNum($('nPrice').value);
  if (!name && !nick) { toast('Вкажи імʼя або нік', true); return; }
  if (!(price > 0)) { toast('Вкажи ціну', true); return; }
  const s = tariffs(direction).find(x => x.tariff === tariff);
  const date = isValidDateStr($('nDate').value) ? $('nDate').value : todayStr();
  const contract = $('nFlags').firstElementChild.classList.contains('on');
  const lead = { id: genId('lead'), clientName: name, nickname: nick, direction, tariff, price, currency: USD_DIRECTIONS.includes(direction) ? 'USD' : 'EUR',
    commissionPercent: date.substring(0, 7) >= NEW_RULES_FROM ? baseCommissionPct(direction, tariff) : toNum(s && s.percent),
    status: contract ? CONTRACT : 'Бронь', comment: '', createdDate: date, month: date.substring(0, 7), cancelled: false };
  const maxN = Math.max(0, ...S.leads.map(l => toNum(l.number)), toNum(S.meta.counters && S.meta.counters.lastLeadNumber));
  if (await guard(() => db.addLead({ lead, payment: null, localMaxNumber: maxN }), 'Клієнта додано')) { closeModal(); S.month = lead.month; S.pendingOpen = lead.id; render(); }
}

function payoutModal() {
  const hist = [...S.payouts].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  openModal(`<h3>Отримано від команди</h3>
    <div class="g3"><div><label class="f">Сума, ₴</label><input class="in mono" id="oAmt" type="number" step="0.01"></div><div><label class="f">Дата</label><input class="in" id="oDate" type="date" value="${todayStr()}"></div><div><label class="f">Коментар</label><input class="in" id="oCom" placeholder="за що"></div></div>
    <button class="btn pri" data-act="savepayout">Записати</button>
    <div class="sec" style="margin-top:4px"><h4>Історія</h4>${hist.map(p => `<div class="pay" style="grid-template-columns:90px 1fr auto"><span class="muted mono">${esc(p.date)}</span><span><b class="mono">${uah(p.amountUAH)}</b> <span class="muted">${esc(p.comment)}</span></span><button class="btn sm danger" data-act="delpayout" data-pid="${esc(p.id)}">✕</button></div>`).join('') || '<div class="muted">Поки порожньо</div>'}</div>
    <button class="btn" data-act="closemodal">Закрити</button>`);
}
$('btnPayout').addEventListener('click', payoutModal); $('btnPayoutList').addEventListener('click', payoutModal);
async function savePayout() {
  const amountUAH = round2(toNum($('oAmt').value)); if (!(amountUAH > 0)) { toast('Вкажи суму', true); return; }
  const R = rate(), date = isValidDateStr($('oDate').value) ? $('oDate').value : todayStr();
  const payout = { id: genId('out'), date, amount: Math.round(amountUAH / R * 1e6) / 1e6, amountUAH, rate: R, comment: $('oCom').value.trim(), bonus: 0, extraPercent: 0, extraAmount: 0 };
  if (await guard(() => db.savePayout({ payout, isNew: true }), 'Записано')) payoutModal();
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
  S.unsub = db.subscribe({ leads: on('leads'), payments: on('payments'), payouts: on('payouts'), settings: on('settings'), meta: on('meta'), error: (e, n) => { console.error(n, e); toast('Помилка даних: ' + (e.code || e.message), true); } });
}
$('lEmail').value = CFG.OWNER_EMAIL || '';
$('lGo').addEventListener('click', async () => { try { await db.signInWithPassword($('lEmail').value, $('lPass').value); $('lPass').value = ''; } catch (e) { showLogin('Не вдалося увійти: ' + (e.code || e.message)); } });
$('logout').addEventListener('click', async () => { if (S.unsub) S.unsub(); S.user = null; try { await db.signOutUser(); } catch (e) { console.error(e); } showLogin(''); });

try { db.init(CFG.FIREBASE); } catch (e) { showLogin('Firebase: ' + e.message); }
db.onAuthChange(user => {
  if (!user) { showLogin(''); return; }
  if (CFG.OWNER_EMAIL && String(user.email).toLowerCase() !== CFG.OWNER_EMAIL.toLowerCase()) { db.signOutUser(); showLogin('Доступ лише для ' + CFG.OWNER_EMAIL); return; }
  if (!S.user) start(user);
});
