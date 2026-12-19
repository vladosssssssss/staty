// calc.js — вся бизнес-логика подсчётов (без DOM и без Firebase).
// Подключается и в браузере (ES-модуль), и в тестах Node.
// Логика подсчётов сохранена из оригинальной версии; исправлены только явные баги (см. README).

export const CONTRACT = 'Оплачено повністю (договір)';
export const BRON_THRESHOLD_EUR = 150;

// Нові умови співпраці діють для лідів, створених з цього місяця (раніші — за старими умовами).
export const NEW_RULES_FROM = '2026-11';
// Податок ФОП 3 групи: комісія рахується від суми оплати мінус 5 %.
export const TAX_RATE = 0.05;
// З грудня 2026 договори вносяться вручну (платежами): авто-поділ 50/50 діє лише для лідів до цього місяця.
export const MANUAL_CONTRACTS_FROM = '2026-12';
// Способи оплати клієнта: збір береться з суми платежу, комісія менеджера рахується від суми після збору.
export const PAY_METHODS = { fop: { label: 'ФОП (без збору)', fee: 0 }, wfp: { label: 'Wayforpay (2%)', fee: 2 }, installment: { label: 'Розстрочка (17%)', fee: 17 }, klarna: { label: 'Klarna', fee: 4 } };
// Агенція веде розрахунки з клієнтами в доларах: суми ліда й платежів зберігаються в $ (lead.currency === 'USD'),
// а всі підсумки CRM рахуються в € за курсом (скільки $ за 1 €).
export const USD_DIRECTIONS = ['Агенція'];
export const DEFAULT_USD_PER_EUR = 1.1165;
export const isUsdLead = l => !!l && l.currency === 'USD';
// Базовий відсоток за новими умовами (перша ступінь). Додаткові відсотки за оборот
// (10/12 %, 14/16 %) не рахуються автоматично — їх вносять окремо у виплату зарплати.
export function baseCommissionPct(direction, tariff) {
  if (direction === 'Агенція') return 10;
  if (direction === 'Big Money') return tariff === 'Менторство' ? 10 : 12;
  return 8;
}
export const usesNewRules = lead => String((lead && lead.month) || '') >= NEW_RULES_FROM;
export const STATUSES = ['Бронь', 'Часткова оплата', 'Оплачено повністю', CONTRACT];

export function toNum(v) {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  return Number(String(v == null ? '' : v).replace(',', '.').replace(/\s+/g, '')) || 0;
}

export function round2(n) {
  return Math.round((toNum(n) + Number.EPSILON) * 100) / 100;
}

export function pad2(n) { return String(n).padStart(2, '0'); }
export function monthKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
export function todayStr(d = new Date()) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

export function shiftMonth(key, delta) {
  const [y, m] = String(key || '').split('-').map(Number);
  if (!y || !m) return monthKey(new Date());
  return monthKey(new Date(y, m - 1 + delta, 1));
}

// 'YYYY-MM-DD' -> Date у локальному часовому поясі (без зсуву UTC)
export function parseDateStr(s) {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

export function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = parseDateStr(s);
  return todayStr(d) === s;
}

export function computeStatusByPaidAmount(status, price, paid, threshold = BRON_THRESHOLD_EUR) {
  if (status === CONTRACT) return CONTRACT;
  const numPrice = toNum(price);
  const numPaid = toNum(paid);
  if (numPrice > 0 && numPaid >= numPrice) return 'Оплачено повністю';
  if (numPaid >= threshold) return 'Часткова оплата';
  return 'Бронь';
}

export function normalizeLead(l) {
  const createdDate = l.createdDate == null ? '' : String(l.createdDate).substring(0, 10);
  return {
    ...l,
    number: toNum(l.number),
    price: toNum(l.price),
    commissionPercent: toNum(l.commissionPercent),
    clientName: l.clientName == null ? '' : String(l.clientName),
    nickname: l.nickname == null ? '' : String(l.nickname),
    direction: l.direction == null ? '' : String(l.direction),
    tariff: l.tariff == null ? '' : String(l.tariff),
    comment: l.comment == null ? '' : String(l.comment),
    status: l.status || 'Бронь',
    createdDate,
    month: createdDate.substring(0, 7) || String(l.month || '').substring(0, 7),
    cancelled: l.cancelled === true || String(l.cancelled).toLowerCase() === 'true'
  };
}

export function normalizePayment(p) {
  return {
    ...p,
    amount: toNum(p.amount),
    method: p.method == null ? '' : String(p.method),
    feePct: toNum(p.feePct),
    date: p.date == null ? '' : String(p.date).substring(0, 10),
    comment: p.comment == null ? '' : String(p.comment),
    cancelled: p.cancelled === true || String(p.cancelled).toLowerCase() === 'true'
  };
}

export function normalizePayout(p, defaultRate) {
  const amount = toNum(p.amount);
  const rate = toNum(p.rate) || toNum(defaultRate) || 0;
  const hasUah = p.amountUAH != null && p.amountUAH !== '';
  return {
    ...p,
    amount,
    amountUAH: hasUah ? toNum(p.amountUAH) : round2(amount * rate),
    rate,
    bonus: toNum(p.bonus),
    extraPercent: toNum(p.extraPercent),
    extraAmount: toNum(p.extraAmount),
    date: p.date == null ? '' : String(p.date).substring(0, 10),
    comment: p.comment == null ? '' : String(p.comment)
  };
}

export function normalizeSetting(s) {
  return {
    ...s,
    direction: String(s.direction || ''),
    tariff: String(s.tariff || ''),
    price1: toNum(s.price1), price2: toNum(s.price2), price3: toNum(s.price3),
    percent: toNum(s.percent), order: toNum(s.order)
  };
}

export function createCalc(data, now = new Date()) {
  // $-ліди (Агенція) переводимо в € на вході: решта розрахунків працює лише з €.
  const usdPerEur = toNum(data.meta && data.meta.app && data.meta.app.usdPerEur) || DEFAULT_USD_PER_EUR;
  const usdToEur = 1 / usdPerEur;
  const rawLeads = data.leads || [];
  const usdIds = new Set(rawLeads.filter(isUsdLead).map(l => l.id));
  const leads = rawLeads.map(l => usdIds.has(l.id) ? { ...l, price: toNum(l.price) * usdToEur } : l);
  const payments = (data.payments || []).map(p => usdIds.has(p.leadId) ? { ...p, amount: toNum(p.amount) * usdToEur } : p);
  const payouts = data.payouts || [];
  const realMonth = monthKey(now);

  const byLead = new Map();
  for (const p of payments) {
    if (!byLead.has(p.leadId)) byLead.set(p.leadId, []);
    byLead.get(p.leadId).push(p);
  }
  const leadById = new Map(leads.map(l => [l.id, l]));

  const paymentsOf = id => byLead.get(id) || [];
  // Авто-договір (50/50 по місяцях) лише до MANUAL_CONTRACTS_FROM; далі договір — звичайні платежі, які вносяться вручну.
  // У «новій версії» (data.manualContractsAll) договори вносяться вручну для всіх місяців.
  const manualFrom = data.manualContractsAll ? '' : MANUAL_CONTRACTS_FROM;
  const isContract = l => l.status === CONTRACT && String(l.month || '') < manualFrom;
  const netOf = p => toNum(p.amount) * (1 - toNum(p.feePct) / 100);
  // Множник комісії від суми оплати: старі ліди — % ліда; нові — базовий % × (1 − 5 % податку).
  const factor = l => usesNewRules(l)
    ? (1 - TAX_RATE) * baseCommissionPct(l.direction, l.tariff) / 100
    : toNum(l.commissionPercent) / 100;
  // Договір (50/50 по місяцях) діє лише для активного ліда. Скасований лід рахується
  // за фактично внесеними платежами (бронь/передоплата залишається), без залишку й потенціалу.
  const isContractActive = l => isContract(l) && !l.cancelled;

  function paymentMonth(p, lead) {
    const m = String(p.date || '').substring(0, 7);
    if (m && m.length === 7) return m;
    return lead ? String(lead.month || '') : '';
  }

  function actualPaidTotal(leadId) {
    return paymentsOf(leadId).filter(p => !p.cancelled).reduce((s, p) => s + toNum(p.amount), 0);
  }

  function actualPaidInMonth(lead, targetMonth) {
    if (!lead) return 0;
    const valid = paymentsOf(lead.id).filter(p => !p.cancelled);
    if (!targetMonth) return valid.reduce((s, p) => s + toNum(p.amount), 0);
    return valid.filter(p => paymentMonth(p, lead) === targetMonth).reduce((s, p) => s + toNum(p.amount), 0);
  }

  // Платежі клієнта після збору (Wayforpay/розстрочка) — від цієї суми рахується комісія менеджера.
  function leadNetPaid(lead, targetMonth) {
    if (!lead) return 0;
    const valid = paymentsOf(lead.id).filter(p => !p.cancelled);
    const list = targetMonth ? valid.filter(p => paymentMonth(p, lead) === targetMonth) : valid;
    return list.reduce((s, p) => s + netOf(p), 0);
  }

  function leadPaidTotal(lead, targetMonth) {
    if (!lead) return 0;
    const price = toNum(lead.price);
    if (isContractActive(lead)) {
      const m2 = shiftMonth(lead.month, 1);
      if (targetMonth) return (targetMonth === lead.month || targetMonth === m2) ? price / 2 : 0;
      return realMonth < m2 ? price / 2 : price;
    }
    if (targetMonth) return actualPaidInMonth(lead, targetMonth);
    return actualPaidTotal(lead.id);
  }

  function leadRemaining(lead, targetMonth) {
    if (!lead || lead.cancelled) return 0;
    const price = toNum(lead.price);
    if (isContract(lead)) {
      const m2 = shiftMonth(lead.month, 1);
      const refMonth = targetMonth || realMonth;
      return (refMonth < m2 && realMonth < m2) ? price / 2 : 0;
    }
    return Math.max(price - actualPaidTotal(lead.id), 0);
  }

  function leadClientPotential(lead) {
    if (!lead || lead.cancelled) return 0;
    if (isContract(lead)) return 0;
    return leadRemaining(lead);
  }

  function leadCommissionFact(lead, targetMonth) {
    if (!lead) return 0;
    const pct = factor(lead);
    const price = toNum(lead.price);
    if (isContractActive(lead)) {
      const total = price * pct;
      const m2 = shiftMonth(lead.month, 1);
      if (targetMonth) return (targetMonth === lead.month || targetMonth === m2) ? total / 2 : 0;
      return realMonth < m2 ? total / 2 : total;
    }
    return leadNetPaid(lead, targetMonth) * pct;
  }

  function leadCommissionPotential(lead, targetMonth) {
    if (!lead || lead.cancelled) return 0;
    if (isContract(lead)) return 0;
    if (targetMonth && lead.month !== targetMonth) return 0;
    return leadRemaining(lead) * factor(lead);
  }

  function leadStatusDisplay(lead) {
    if (lead.cancelled) return 'Скасовано';
    return computeStatusByPaidAmount(lead.status, lead.price, actualPaidTotal(lead.id), isUsdLead(lead) ? BRON_THRESHOLD_EUR * usdToEur : BRON_THRESHOLD_EUR);
  }

  function allLeadsCountForMonth(m) {
    return leads.filter(l => l.month === m && !l.cancelled).length;
  }

  function confirmedInWorkCountForMonth(m) {
    return leads.filter(l => l.month === m && !l.cancelled && leadStatusDisplay(l) !== 'Бронь').length;
  }

  // Обʼєм ліда: договір — повна ціна; інакше — усе, що фактично сплатив клієнт (включно з доплатами пізніших місяців).
  function leadVolume(lead) {
    if (isContractActive(lead)) return toNum(lead.price);
    return actualPaidTotal(lead.id);
  }
  // Обʼєм місяця рахується лише для нових умов і відноситься до місяця СТВОРЕННЯ ліда.
  function monthVolume(m) {
    return leads.filter(l => l.month === m && usesNewRules(l)).reduce((s, l) => s + leadVolume(l), 0);
  }

  function dashboard(month, today = now) {
    const monthLeads = leads.filter(l => l.month === month);
    const contractPrev = leads.filter(l => isContractActive(l) && shiftMonth(l.month, 1) === month);
    const doplataPrev = leads.filter(l => l.month !== month && !isContractActive(l) && actualPaidInMonth(l, month) > 0);

    const newMoneyLeads = [...monthLeads, ...doplataPrev];
    const all = [...monthLeads, ...doplataPrev, ...contractPrev];

    const newMonth = month >= NEW_RULES_FROM;
    const clientPaidFact = newMonth ? monthVolume(month) : all.reduce((s, l) => s + leadPaidTotal(l, month), 0);
    const clientPotentialMonth = monthLeads.reduce((s, l) => s + leadClientPotential(l), 0);

    const myFact = all.reduce((s, l) => s + leadCommissionFact(l, month), 0);
    const myFactNewMonth = newMoneyLeads.reduce((s, l) => s + leadCommissionFact(l, month), 0);

    const myPotentialMonth = monthLeads.reduce((s, l) => s + leadCommissionPotential(l, month), 0);
    const myTotalMonth = myFact + myPotentialMonth;

    // Розбивка факту місяця: нові ліди / договори минулого місяця / доплати з минулих місяців
    const sumFact = arr => arr.reduce((s, l) => s + leadCommissionFact(l, month), 0);
    const newFact = sumFact(monthLeads);
    const contractCarryFact = sumFact(contractPrev);
    const contractCarryMoney = contractPrev.reduce((s, l) => s + toNum(l.price) / 2, 0);
    const newClientsCount = monthLeads.filter(l => !l.cancelled).length;
    const newPaid = newMonth ? monthVolume(month) : monthLeads.reduce((s, l) => s + leadPaidTotal(l, month), 0);
    const topupFact = sumFact(doplataPrev);
    const topupMoney = doplataPrev.reduce((s, l) => s + actualPaidInMonth(l, month), 0);
    // що перейде на наступний місяць з договорів цього місяця
    const nextContracts = monthLeads.filter(isContractActive);
    const contractNextFact = nextContracts.reduce((s, l) => s + toNum(l.price) * factor(l) / 2, 0);
    const contractNextMoney = nextContracts.reduce((s, l) => s + toNum(l.price) / 2, 0);

    const active = leads;
    const clientPaidAllTime = active.reduce((s, l) => s + leadPaidTotal(l), 0);
    const clientPotentialFull = active.reduce((s, l) => s + leadClientPotential(l), 0);
    const myFactAllTime = active.reduce((s, l) => s + leadCommissionFact(l), 0);
    const myPotentialFull = active.reduce((s, l) => s + leadCommissionPotential(l), 0);

    const paidOutEUR = payouts.reduce((s, p) => s + toNum(p.amount), 0);
    const expectedPayout = myFactAllTime - paidOutEUR;

    const [selYear, selMonth] = month.split('-').map(Number);
    const daysInMonth = new Date(selYear, selMonth, 0).getDate();
    let forecastEUR;
    if (month === monthKey(today)) forecastEUR = (myFactNewMonth / today.getDate()) * daysInMonth;
    else forecastEUR = myFactNewMonth; // минулий або майбутній місяць — екстраполяція не потрібна

    return {
      clientPaidFact, clientPotentialMonth, myFact, myPotentialMonth, myTotalMonth,
      clientPaidAllTime, clientPotentialFull, myFactAllTime, myPotentialFull,
      expectedPayout, forecastEUR, paidOutEUR,
      newMonth, newClientsCount, newPaid, newFact, contractCarryFact, contractCarryMoney, topupFact, topupMoney, contractNextFact, contractNextMoney
    };
  }

  const byNewest = (a, b) =>
    String(b.createdDate || '').localeCompare(String(a.createdDate || '')) || toNum(b.number) - toNum(a.number);

  function monthRows(month) {
    const thisMonth = leads.filter(l => l.month === month).sort(byNewest);
    const extra = leads.filter(l => {
      if (l.month === month) return false;
      const carry = isContractActive(l) && shiftMonth(l.month, 1) === month;
      const doplata = !isContractActive(l) && actualPaidInMonth(l, month) > 0;
      return carry || doplata;
    }).sort(byNewest);
    return { thisMonth, extra };
  }

  function searchLeads(rawQueryInput) {
    const rawQuery = String(rawQueryInput || '').trim().toLowerCase();
    if (!rawQuery) return [];
    const cleanQ = rawQuery.replace(/^[@#]+/, '');
    const exactNum = rawQuery.startsWith('#') && /^\d+$/.test(cleanQ);
    const list = leads.filter(l => {
      const numStr = String(l.number || '');
      if (exactNum) return numStr === cleanQ;
      const name = String(l.clientName || '').toLowerCase();
      const nick = String(l.nickname || '').toLowerCase();
      const nickClean = nick.replace(/^@+/, '');
      return (
        name.includes(rawQuery) || nick.includes(rawQuery) ||
        (cleanQ && nickClean.includes(cleanQ)) ||
        numStr.includes(cleanQ || rawQuery) ||
        String(l.direction || '').toLowerCase().includes(rawQuery) ||
        String(l.tariff || '').toLowerCase().includes(rawQuery) ||
        String(l.comment || '').toLowerCase().includes(rawQuery) ||
        String(l.createdDate || '').toLowerCase().includes(rawQuery) ||
        String(leadStatusDisplay(l) || '').toLowerCase().includes(rawQuery)
      );
    });
    return list.sort((a, b) => {
      const ae = String(a.number) === cleanQ ? 1 : 0;
      const be = String(b.number) === cleanQ ? 1 : 0;
      if (ae !== be) return be - ae;
      return byNewest(a, b);
    });
  }

  // Зріз за довільний період (кнопка «Сформувати зріз за обрані дати»)
  function periodSummary(fromStr, toStr) {
    const periodLeads = leads.filter(l => !l.cancelled && l.createdDate >= fromStr && l.createdDate <= toStr);
    const carryOverLeads = leads.filter(l => {
      if (!isContractActive(l)) return false;
      const nextFirst = shiftMonth(l.month, 1) + '-01';
      return nextFirst >= fromStr && nextFirst <= toStr;
    });

    let myFact = 0, myPotential = 0, contractCount = 0, contractThisMonth = 0, contractNextMonth = 0, carryOverAmount = 0;

    payments.forEach(p => {
      if (p.cancelled) return;
      const lead = leadById.get(p.leadId);
      if (!lead || isContractActive(lead)) return;
      const pDate = String(p.date || lead.createdDate || '');
      if (pDate >= fromStr && pDate <= toStr) myFact += netOf(p) * factor(lead);
    });

    periodLeads.forEach(l => {
      if (isContract(l)) {
        contractCount++;
        const total = toNum(l.price) * factor(l);
        myFact += total / 2;
        contractThisMonth += total / 2;
        // друга половина «переходить на наступний місяць» лише якщо вона ще не потрапила в цей період
        const nextFirst = shiftMonth(l.month, 1) + '-01';
        if (nextFirst > toStr) contractNextMonth += total / 2;
      } else {
        myPotential += leadRemaining(l) * factor(l);
      }
    });

    carryOverLeads.forEach(l => {
      const total = toNum(l.price) * factor(l);
      myFact += total / 2;
      carryOverAmount += total / 2;
    });

    const pureTotal = myFact + myPotential;
    const grossTotal = pureTotal + contractNextMonth;
    return { myFact, myPotential, contractCount, contractThisMonth, contractNextMonth, carryOverAmount, pureTotal, grossTotal };
  }

  return {
    realMonth, factor, usdPerEur, usdToEur, monthVolume, paymentsOf, actualPaidTotal, actualPaidInMonth, leadPaidTotal, leadRemaining,
    leadNetPaid, leadClientPotential, leadCommissionFact, leadCommissionPotential, leadStatusDisplay,
    allLeadsCountForMonth, confirmedInWorkCountForMonth, dashboard, monthRows, searchLeads, periodSummary
  };
}

export function calcConversion(paymentsCount, knownPercent, confirmedCount) {
  const totalPool = paymentsCount / (knownPercent / 100);
  const confirmedPercent = totalPool > 0 ? (confirmedCount / totalPool) * 100 : 0;
  return { totalPool, confirmedPercent };
}

export function statusClass(st) {
  if (st === CONTRACT) return 'badge--blue';
  if (st === 'Оплачено повністю') return 'badge--green';
  if (st === 'Часткова оплата') return 'badge--amber';
  if (st === 'Скасовано') return 'badge--red';
  return 'badge--muted';
}
