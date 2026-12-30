/* The decision rules behind the three demos.
 *
 * These are ports of the rule engines in the real projects, kept as pure
 * functions: same input, same answer, no network and no clock.
 *
 *   Verity    FinAP-AR      server/src/rules/verify.ts, route.ts
 *   Bilty     bilty         packages/shared/src/{lanes,auction,policy,money}.ts, apps/carriers
 *   Faregate  web3Faregate  packages/shared/src/{pricing,policy}.ts
 *
 * Money is always a whole number of the smallest unit: rupees for Verity,
 * millionths of a dollar for the other two.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------- Verity
  const norm = (s) => String(s).toLowerCase().trim();

  function matchVendor(vendors, name) {
    const wanted = norm(name);
    const exact = vendors.filter((v) => norm(v.name) === wanted);
    if (exact.length) return { kind: 'found', vendor: exact[0] };
    const partial = vendors.filter((v) => norm(v.name).includes(wanted) || wanted.includes(norm(v.name)));
    if (partial.length === 1) return { kind: 'found', vendor: partial[0] };
    if (partial.length > 1) return { kind: 'ambiguous', candidates: partial.map((v) => v.name) };
    return { kind: 'none' };
  }

  // Returns { ok, rule } where rule is the check that stopped it, or 0 when all five passed.
  function verify(inv, erp) {
    if (!inv.vendorName || !inv.invoiceNo || !inv.amount) return { ok: false, rule: 1, why: 'incomplete' };
    const m = matchVendor(erp.vendors, inv.vendorName);
    if (m.kind === 'none') return { ok: false, rule: 2, why: 'unknown' };
    if (m.kind === 'ambiguous') return { ok: false, rule: 2, why: 'ambiguous', candidates: m.candidates };
    if (!inv.poNumber) return { ok: false, rule: 3, why: 'no-po' };
    const po = erp.orders.find((p) => p.status === 'OPEN' && p.poNumber.toLowerCase() === inv.poNumber.toLowerCase());
    if (!po) return { ok: false, rule: 3, why: 'not-open' };
    if (po.vendorId !== m.vendor.id) return { ok: false, rule: 4, why: 'other-vendor', vendor: m.vendor, po };
    if (Number(po.amount) !== inv.amount) return { ok: false, rule: 5, why: 'amount', vendor: m.vendor, po };
    return { ok: true, rule: 0, vendor: m.vendor, po };
  }

  const route = (amount) => (amount < 50000 ? 'AUTO_APPROVE' : amount > 500000 ? 'CFO' : 'FINANCE_HEAD');

  // -------------------------------------------------------------- Bilty
  const LANES = [
    { id: 'BHIWANDI', from: 'Nhava Sheva', to: 'Bhiwandi', km: 55 },
    { id: 'CHAKAN', from: 'Nhava Sheva', to: 'Chakan, Pune', km: 150 },
    { id: 'SRIPERUMBUDUR', from: 'Chennai Port', to: 'Sriperumbudur', km: 45 },
    { id: 'AHMEDABAD', from: 'Mundra Port', to: 'Ahmedabad', km: 330 },
  ];
  const CARRIERS = [
    { id: 'steady', name: 'Steady', margin: 1200, minMargin: 600, ready: 60, kmh: 35, sizes: ['20ft', '40ft'] },
    { id: 'hustler', name: 'Hustler', margin: 400, minMargin: 100, ready: 45, kmh: 40, sizes: ['20ft', '40ft'] },
    { id: 'express', name: 'Express', margin: 2500, minMargin: 1500, ready: 20, kmh: 45, sizes: ['40ft'] },
  ];
  const BPS = 10000, CENT = 10000, WEIGHTS = { price: 5000, eta: 2000, reputation: 3000 };
  const share = (amount, bps) => Math.floor((amount * bps) / BPS);
  const toCent = (amount) => Math.floor(amount / CENT) * CENT;

  const laneCost = (km, size) => 800000 + (size === '40ft' ? 12000 : 9000) * Math.round(km);

  function quote(carrier, km, size) {
    if (!carrier.sizes.includes(size)) return null;
    const cost = laneCost(km, size);
    return {
      price: toCent(share(cost, BPS + carrier.margin)),
      floor: toCent(share(cost, BPS + carrier.minMargin)),
      eta: carrier.ready + Math.round((km / carrier.kmh) * 60),
    };
  }

  function median(prices) {
    const s = [...prices].sort((a, b) => a - b), mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : Math.floor((s[mid - 1] + s[mid]) / 2);
  }
  const counterTarget = (prices) => share(median(prices), BPS - 500);
  const reputationScore = (r) => Math.min(BPS, Math.max(0, Math.trunc(r.onTimeBps) - Math.max(0, Math.trunc(r.disputes)) * 1000));

  function rank(bids) {
    if (!bids.length) return [];
    const low = Math.min(...bids.map((b) => b.price)), fast = Math.min(...bids.map((b) => b.eta));
    return bids.map((b) => {
      const p = Math.floor((low * BPS) / b.price), e = Math.floor((fast * BPS) / b.eta), r = reputationScore(b.reputation);
      return Object.assign({}, b, { priceScore: p, etaScore: e, repScore: r, score: Math.floor((WEIGHTS.price * p + WEIGHTS.eta * e + WEIGHTS.reputation * r) / BPS) });
    }).sort((a, b) => b.score - a.score || a.price - b.price || (a.at || 0) - (b.at || 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  // Rules R1 to R8. Dropped bids carry the reason they were dropped.
  function award(bids, o) {
    const fee = o.feeBps === undefined ? 500 : o.feeBps, dropped = [];
    if (o.paused) return { decision: 'reject', rule: 'R1', ranking: [], dropped };
    if (!bids.length) return { decision: 'reject', rule: 'R2', ranking: [], dropped };
    const fit = bids.filter((b) => {
      if (reputationScore(b.reputation) < o.minReputationBps) { dropped.push({ id: b.id, rule: 'R3' }); return false; }
      if (b.price + share(b.price, fee) > o.budget) { dropped.push({ id: b.id, rule: 'R4' }); return false; }
      return true;
    });
    if (!fit.length) return { decision: 'reject', rule: 'R5', ranking: [], dropped };
    const ranking = rank(fit), w = ranking[0], f = share(w.price, fee);
    const winner = { id: w.id, name: w.name, price: w.price, fee: f, total: w.price + f, score: w.score };
    const wait = winner.total >= o.approvalThreshold;
    return { decision: wait ? 'needs_approval' : 'award', rule: wait ? 'R7' : 'R8', winner, ranking, dropped };
  }

  // One whole auction: first bids, one counter-offer at the median less 5%, then the rules.
  function auction(o) {
    const bids = [], declined = [];
    for (const c of CARRIERS) {
      const q = quote(c, o.km, o.size);
      if (!q) { declined.push(c.id); continue; }
      bids.push({ id: c.id, name: c.name, first: q.price, price: q.price, floor: q.floor, eta: q.eta, reputation: { onTimeBps: o.onTime[c.id], disputes: 0 } });
    }
    let target = null;
    if (bids.length > 1) {
      target = toCent(counterTarget(bids.map((b) => b.price)));
      for (const b of bids) if (b.price > target) { b.asked = true; b.accepted = target >= b.floor; if (b.accepted) b.price = target; }
    }
    const result = award(bids, { budget: 6000000, approvalThreshold: 5000000, minReputationBps: 5000, feeBps: 500 });
    return { bids, declined, target, result };
  }

  const split = (price) => { const pickup = share(price, 3000); return { pickup, delivery: price - pickup }; };

  // ----------------------------------------------------------- Faregate
  const RESOURCES = {
    'wallet.balances': { base: 10000, label: 'Token balances' },
    'wallet.transfers': { base: 20000, label: 'Token transfers' },
    'wallet.activity': { base: 30000, label: 'Wallet activity' },
    'protocol.positions': { base: 40000, label: 'Lending positions' },
    'protocol.markets': { base: 50000, label: 'Market state' },
  };
  const micros = (usd) => Math.round(usd * 1000000);
  const clampDays = (d) => (Number.isFinite(d) ? Math.min(365, Math.max(1, Math.floor(d))) : 1);
  const priceQuery = (q) => RESOURCES[q.resource].base + clampDays(q.lookbackDays) * 200;

  // Ten checks in a fixed order. `check` is the one that settled it.
  function gate(o) {
    const cost = o.query ? priceQuery(o.query) : 0, spent = Math.max(0, Math.floor(o.spentTodayMicros)), p = o.policy;
    const no = (check, code) => ({ allowed: false, approval: false, check, code, cost });
    if (!o.agent) return no(1, 'agent_unknown');
    if (o.agent.status === 'revoked') return no(2, 'agent_revoked');
    if (o.agent.status === 'expired') return no(3, 'agent_expired');
    if (!p) return no(4, 'agent_unknown');
    if (p.expired) return no(5, 'policy_expired');
    if (!o.query) return no(6, 'invalid_query');
    if (!p.allowedResources.includes(o.query.resource)) return no(7, 'resource_not_allowed');
    if (cost > micros(p.maxCostPerQueryUsd)) return no(8, 'exceeds_per_query_limit');
    if (spent + cost > micros(p.dailyLimitUsd)) return no(9, 'exceeds_daily_limit');
    const approval = cost > micros(p.humanApprovalAboveUsd);
    return { allowed: true, approval, check: 10, code: approval ? 'requires_human_approval' : 'within_limits', cost };
  }

  // -------------------------------------------- container numbers, ISO 6346
  function checkDigit(code) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const c = code.charCodeAt(i);
      let v = c - 48;
      if (c >= 65) { v = c - 55; v += Math.floor((v - 1) / 10); } // letters skip multiples of 11
      sum += v * Math.pow(2, i);
    }
    return (sum % 11) % 10;
  }

  const Rules = {
    matchVendor, verify, route,
    LANES, CARRIERS, laneCost, quote, median, counterTarget, reputationScore, rank, award, auction, split,
    RESOURCES, priceQuery, gate, checkDigit,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Rules;
  else root.Rules = Rules;
})(typeof window !== 'undefined' ? window : globalThis);
