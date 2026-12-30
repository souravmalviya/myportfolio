/* Everything on the page that moves or answers.
 *
 *   Shift     day or night, remembered between visits
 *   Camera    scroll position in, camera position out
 *   Demos     Verity, Bilty and Faregate: rules.js decides, this file shows it
 *   Contact   a message that opens in the visitor's own email app
 *
 * The page reads fine without this file, and without the 3D scene.
 */
(function () {
  'use strict';

  const $ = (s, from) => (from || document).querySelector(s);
  const $$ = (s, from) => Array.from((from || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const root = document.documentElement, port = window.Port, rules = window.Rules;
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-width: 56.25em)');
  const wait = (ms) => new Promise((done) => setTimeout(done, calm.matches ? 0 : ms));

  let live = false; // is the 3D scene running?
  const scene = (name, value) => { if (live) port.set(name, value); };

  // el('p', { class: 'x', onclick: fn }, 'text', node)
  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const k in props) {
      if (k.startsWith('on')) node.addEventListener(k.slice(2), props[k]);
      else if (props[k] !== false && props[k] != null) node.setAttribute(k, props[k] === true ? '' : props[k]);
    }
    node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
    return node;
  }

  // ---------------------------------------------------------------- shift
  const shift = $('#shift');
  const isNight = () => root.dataset.theme === 'dark';

  // The button names the shift you get by pressing it, not the one you are in.
  function paintShift() {
    const night = isNight();
    $('span', shift).textContent = night ? 'Day shift' : 'Night shift';
    $('use', shift).setAttribute('href', night ? '#i-sun' : '#i-moon');
    shift.setAttribute('aria-label', 'Switch to the ' + (night ? 'day' : 'night') + ' shift');
    $('meta[name="theme-color"]').content = night ? '#0b1a28' : '#cfe6ea';
    if (live) port.night(night, calm.matches);
  }
  shift.addEventListener('click', () => {
    const next = isNight() ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* storage is blocked: the choice lasts until reload */ }
  });
  new MutationObserver(paintShift).observe(root, { attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    let saved = null;
    try { saved = localStorage.getItem('theme'); } catch (err) { /* nothing saved */ }
    if (!saved) root.dataset.theme = e.matches ? 'dark' : 'light';
  });
  paintShift();

  // ---------------------------------------------------------------- camera
  // Each section with data-stop is a place in the port. While its panel is on
  // screen the camera rests there; in the gaps between panels it flies.
  const canvas = $('#port'), bar = $('#bar'), pins = $('.papers');
  const stops = $$('[data-stop]').map((section) => ({
    section, name: section.dataset.stop, side: section.dataset.side,
    holes: $$('.hole', section), panels: $$('.panel', section), band: $('.band', section),
  }));
  const NAV = { yard: 'work', verity: 'work', bilty: 'work', faregate: 'work', work: 'experience', contact: 'contact' };
  let W = 1, H = 1, view = 1, barH = 56;

  function measure() {
    W = root.clientWidth; view = innerHeight; H = canvas.clientHeight || view; barH = bar.offsetHeight;
    const y = scrollY, box = (n) => { const r = n.getBoundingClientRect(); return { top: r.top + y, bottom: r.bottom + y, h: r.height, w: r.width }; };
    for (const s of stops) {
      const all = box(s.section);
      s.open = s.holes.map(box).filter((h) => h.h > 1);
      if (!s.open.length) s.open = [{ top: all.top, bottom: all.top, h: 0, w: all.w }];
      s.bandH = s.band ? s.band.offsetHeight : 0;
      if (s.name === 'home') { s.arrive = 0; s.leave = view * 0.06; continue; }
      if (s.band) { s.arrive = all.top - view * 0.06; s.leave = all.bottom - view * (wide.matches ? 1.1 : 0.96); continue; }
      const first = box(s.panels[0]);
      s.free = 1 - first.w / W;
      if (wide.matches) { s.arrive = first.top - view * 0.6; s.leave = all.bottom - view * 0.58; }
      else { s.arrive = s.open[0].top + s.open[0].h / 2 - view * 0.52; s.leave = all.bottom - view * 0.98; }
    }
  }

  // Where are we along the tour? 2.4 means 40% of the way from stop 2 to stop 3.
  function progress(y) {
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i], prev = stops[i - 1];
      if (i && y < s.arrive) { const t = clamp((y - prev.leave) / (s.arrive - prev.leave), 0, 1); return { at: i - 1 + t, pan: lerp(0.5, -0.5, t) }; }
      if (y <= s.leave || i === stops.length - 1) return { at: i, pan: clamp((y - s.arrive) / Math.max(1, s.leave - s.arrive), 0, 1) - 0.5 };
    }
  }

  // Which part of the screen is clear, so the camera can frame its subject there?
  function clearing(s) {
    if (s.band) return [0, 1, barH / H, 1 - s.bandH / H];
    return s.side === 'left' ? [1 - s.free, 1, barH / H, 1] : [0, s.free, barH / H, 1];
  }
  // On a phone the scene shows through windows in the page. Follow the one that shows the most.
  let lastWindow = [0, 1, 0.1, 0.9];
  function openWindow(y) {
    let sum = 0, mid = 0, tall = 0;
    for (const s of stops) for (const h of s.open) {
      const top = Math.max(h.top, y + barH), bottom = Math.min(h.bottom, y + view), seen = bottom - top;
      if (seen > 0) { const w = Math.pow(seen, 5); sum += w; mid += w * ((top + bottom) / 2 - y); tall += w * h.h * 0.94; }
    }
    if (sum) lastWindow = [0, 1, (mid - tall / 2) / sum / H, (mid + tall / 2) / sum / H];
    return lastWindow;
  }

  let at = null, running = false, then = 0, lastY = 0;
  function aim(now) {
    // In-app browsers and hidden frames can start with no size at all. Wait for the resize that gives them one.
    if (W < 2 || view < 2) { running = false; return; }
    const y = scrollY, want = progress(y), dt = clamp((now - then) / 1000, 0, 0.05); then = now; // a frame's timestamp can predate the scroll that asked for it
    if (at === null || calm.matches) at = calm.matches ? Math.round(want.at) : want.at;
    else at += (want.at - at) * (1 - Math.exp(-dt * 9));
    const still = calm.matches || Math.abs(want.at - at) < 0.0005; if (still && !calm.matches) at = want.at;

    if (live) {
      const i = clamp(Math.floor(at), 0, stops.length - 2), a = stops[i], b = stops[i + 1];
      const gap = wide.matches ? null : openWindow(y);
      port.regions({ [a.name]: gap || clearing(a), [b.name]: gap || clearing(b) });
      port.goTo(a.name, b.name, at - i, calm.matches ? 0 : want.pan);
      port.visible(wide.matches || stops.some((s) => s.open.some((h) => h.bottom > y && h.top < y + view)));
    }
    bar.classList.toggle('solid', y + barH > stops[0].open[0].bottom);
    pins.classList.toggle('up', Math.abs(at - 1) < 0.22);
    const here = NAV[stops[Math.round(want.at)].name];
    for (const a of $$('[data-nav]', bar)) if (a.dataset.nav === here) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    if (still) running = false; else requestAnimationFrame(aim);
  }
  function follow() { if (!running) { running = true; then = performance.now(); requestAnimationFrame(aim); } }

  addEventListener('scroll', () => {
    // A menu link, the End key or a search result: fly straight there instead of racing past everything between.
    if (Math.abs(scrollY - lastY) > view * 0.95 && live) { port.jump(1600); at = progress(scrollY).at; }
    lastY = scrollY; follow();
  }, { passive: true });
  const remeasure = () => { measure(); follow(); };
  addEventListener('resize', remeasure);
  wide.addEventListener('change', remeasure);
  if (window.ResizeObserver) new ResizeObserver(remeasure).observe($('main'));

  // The three signs in the aerial view.
  const signs = $$('[data-pin]').map((a) => ({ a, li: a.parentNode, p: a.dataset.pin.split(',').map(Number) }));
  function placeSigns() {
    if (!wide.matches || !pins.classList.contains('up')) return;
    for (const { a, li, p } of signs) {
      const q = port.project(...p); if (!q) continue;
      const x = q[0] * W, half = a.offsetWidth / 2 + 12; // the post stays put, the board slides to stay on screen
      li.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (q[1] * H).toFixed(1) + 'px)';
      a.style.setProperty('--slide', (clamp(x, half, W - half) - x).toFixed(1) + 'px');
    }
  }

  // The name wall answers the pointer.
  const wall = $('.hero .hole');
  const point = (e, inside) => { if (live) port.pointer((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2, inside); };
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') point(e, !e.target.closest || !e.target.closest('.panel, .band, .bar, .end')); }, { passive: true });
  root.addEventListener('pointerleave', (e) => point(e, false));
  wall.addEventListener('click', (e) => {
    if (!live) return;
    point(e, true);
    setTimeout(() => port.kick(), 60);
    if (!matchMedia('(hover: hover)').matches) setTimeout(() => point(e, false), 900);
  });

  const pause = $('#still');
  let playing = true;
  pause.addEventListener('click', () => {
    playing = !playing; port.play(playing);
    $('span', pause).textContent = playing ? 'Pause motion' : 'Play motion';
    $('use', pause).setAttribute('href', playing ? '#i-pause' : '#i-play');
  });

  function flat() { live = false; pause.hidden = true; root.classList.remove('live'); root.classList.add('flat'); }
  function begin() {
    if (!port) return flat();
    measure();
    live = port.start(canvas, {
      night: isNight(), play: !calm.matches, calm: calm.matches, skipIntro: scrollY > view * 0.4,
      onReady() { root.classList.add('live'); pause.hidden = calm.matches; },
      onFrame: placeSigns,
      onHover(i) { wall.style.cursor = i >= 0 ? 'pointer' : ''; },
      onLost: flat,
    });
    if (!live) return flat();
    at = null; follow();
  }
  measure(); lastY = scrollY; follow();
  const lettering = ['condensed', 'semi-condensed'].map((w) => document.fonts.load(w + ' 800 100px "Anek Latin"'));
  Promise.race([Promise.all(lettering), new Promise((r) => setTimeout(r, 4000))]).catch(() => {}).then(() => requestAnimationFrame(() => setTimeout(begin)));

  // ---------------------------------------------------------------- shared by the demos
  function checklist(list, names) {
    list.style.setProperty('--rows', Math.ceil(names.length / 2));
    const rows = names.map((n) => el('li', {}, n));
    list.replaceChildren(...rows);
    return {
      clear() { rows.forEach((r, i) => { r.className = ''; r.textContent = names[i]; }); },
      mark(i, state, text) { rows[i].className = state; rows[i].replaceChildren(text || names[i], el('span', { class: 'said' }, state === 'ok' ? ' (passed)' : state === 'bad' ? ' (failed)' : ' (needs a person)')); },
    };
  }
  // A step often takes away the very button that was pressed, so hand the keyboard to whatever comes next.
  function swap(box, nodes, next) {
    const held = box.contains(document.activeElement);
    box.replaceChildren(...nodes.filter(Boolean));
    if (held) { box.tabIndex = -1; (next || $('button', box) || box).focus({ preventScroll: true }); }
  }
  const say = (box, stamp, text, ...more) => {
    swap(box, [stamp && el('b', { class: 'stamp ' + stamp[1] }, stamp[0]), el('p', { class: stamp ? null : 'idle' }, text), ...more]);
    if (stamp) reveal(box.parentNode);
  };
  const reveal = (box) => box.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
  const button = (text, run, kind) => el('button', { type: 'button', class: kind || 'go', onclick: run }, text);

  // ---------------------------------------------------------------- Verity
  (function () {
    const form = $('#invoice'), f = form.elements, out = $('#invoice-result'), verdict = $('.verdict', out), tries = $$('[data-try]', form);
    const VENDORS = ['Konkan Paper Works', 'Konkan Paper Mills', 'Deccan Freight Lines', 'Sahyadri Machine Tools'].map((name, id) => ({ id, name }));
    const ORDERS = [['PO-2026-121', 2, 42000, 'OPEN'], ['PO-2026-118', 0, 250000, 'OPEN'], ['PO-2026-130', 3, 720000, 'OPEN'], ['PO-2026-097', 0, 80000, 'CLOSED']];
    const PREFIX = ['KPW', 'KPM', 'DFL', 'SMT'];
    const digits = (n) => Math.round(n).toLocaleString('en-IN'), rupees = (n) => '₹' + digits(n);
    const checks = checklist($('.checks', out), ['It hasn’t been sent before', 'Nothing important is missing', 'The company knows this supplier', 'The order is real and still open', 'The order belongs to this supplier', 'The amount matches the order']);
    let orders, received, sent, serial = 388, run = 0;

    function drawOrders() {
      $('#orders').replaceChildren(...orders.map((o) => el('tr', { class: o.status === 'OPEN' ? null : 'shut' },
        el('td', {}, el('button', { type: 'button', title: 'Fill in an honest invoice for this order', onclick: () => fill(o) }, o.poNumber), el('small', {}, VENDORS[o.vendorId].name)),
        el('td', {}, el('span', {}, rupees(o.amount)), o.status === 'OPEN' ? null : el('small', {}, el('br'), 'Paid, closed')))));
    }
    function fill(order, lie) {
      const v = Object.assign({ vendor: VENDORS[order.vendorId].name, no: PREFIX[order.vendorId] + '-0' + ++serial, po: order.poNumber, amount: digits(order.amount) }, lie);
      for (const k in v) { f[k].value = v[k]; f[k].classList.toggle('hit', !!lie && k in lie); }
    }
    const read = () => ({ vendorName: f.vendor.value.trim(), invoiceNo: f.no.value.trim(), poNumber: f.po.value.trim(), amount: Number(f.amount.value.replace(/[^\d.]/g, '')) || 0 });

    // The same fingerprint the real intake takes, over the invoice's text instead of its PDF.
    async function fingerprint(inv) {
      const text = JSON.stringify(inv);
      try { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))).map((b) => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return text; }
    }

    function explain(inv, r) {
      if (r.rule === 1) return 'Something is missing: the invoice needs a supplier, a number and an amount.';
      if (r.why === 'unknown') return 'No supplier called “' + inv.vendorName + '” exists in the company’s records.';
      if (r.why === 'ambiguous') return '“' + inv.vendorName + '” could be ' + r.candidates.join(' or ') + '. A person has to choose.';
      if (r.why === 'no-po') return 'There’s no order number, so there’s nothing to check the amount against.';
      if (r.rule === 3) { const old = orders.find((o) => o.poNumber.toLowerCase() === inv.poNumber.toLowerCase()); return old ? old.poNumber + ' was already paid and closed.' : 'The company never placed an order called ' + inv.poNumber + '.'; }
      if (r.rule === 4) return r.po.poNumber + ' belongs to ' + VENDORS[r.po.vendorId].name + ', not ' + r.vendor.name + '.';
      return 'The order says ' + rupees(r.po.amount) + ' and this invoice asks for ' + rupees(inv.amount) + '.';
    }
    function pay(order, text) { order.status = 'CLOSED'; drawOrders(); say(verdict, ['Cleared', ''], text); scene('verity', 1); }

    async function send() {
      const mine = ++run, inv = read(), print = await fingerprint(inv), repeat = received.has(print);
      if (mine !== run) return false;
      const r = repeat ? null : rules.verify(inv, { vendors: VENDORS, orders }), stop = repeat ? 0 : r.ok ? 6 : r.rule;
      received.add(print); sent = { vendor: f.vendor.value, no: f.no.value, po: f.po.value, amount: f.amount.value };
      checks.clear(); say(verdict, null, 'Checking…'); scene('verity', 0); reveal(out);
      for (let i = 0; i < 6; i++) {
        await wait(150); if (mine !== run) return false;
        checks.mark(i, i === stop ? 'bad' : 'ok', i === 0 && !repeat ? 'New file, fingerprint ' + print.slice(0, 8) : null);
        if (i === stop) break;
      }
      await wait(220); if (mine !== run) return false;
      if (repeat) { say(verdict, ['Held', 'no'], 'This exact invoice already came in, so it’s skipped. Nothing gets paid twice.'); scene('verity', -1); return true; }
      if (!r.ok) { say(verdict, ['Held', 'no'], explain(inv, r)); scene('verity', -1); return true; }
      const who = rules.route(inv.amount);
      if (who === 'AUTO_APPROVE') { pay(r.po, 'Every field matches and it’s under ₹50,000, so nobody has to approve it.'); return true; }
      const boss = who === 'CFO' ? 'the CFO' : 'the finance head', limit = who === 'CFO' ? '₹5,00,000' : '₹50,000';
      say(verdict, ['Waiting', 'wait'], 'Every field matches, but anything over ' + limit + ' needs ' + boss + '.',
        el('p', { class: 'press' }, button('Approve as ' + boss, () => { if (mine === run) pay(r.po, 'Approved by ' + boss + ', paid, and the order is closed.'); })));
      return true;
    }

    const TRICKS = {
      honest: () => fill(orders.find((o) => o.status === 'OPEN') || orders[0]),
      amount: () => { const o = orders[1]; fill(o, { amount: digits(o.amount + 40000) }); },
      name: () => fill(orders[1], { vendor: 'Konkan Paper Worx' }),
      closed: () => { const o = orders[3]; fill(o, { po: o.poNumber }); },
      twice: () => { if (sent) for (const k in sent) { f[k].value = sent[k]; f[k].classList.remove('hit'); } },
    };
    function restart() {
      run++; orders = ORDERS.map(([poNumber, vendorId, amount, status]) => ({ poNumber, vendorId, amount, status })); received = new Set(); sent = null;
      drawOrders(); checks.clear(); tries.forEach((t) => t.setAttribute('aria-pressed', 'false')); scene('verity', 0);
      say(verdict, null, 'Six checks run in order, and the first one that fails holds the invoice.');
    }
    tries.forEach((t) => t.addEventListener('click', async () => {
      tries.forEach((o) => o.setAttribute('aria-pressed', String(o === t)));
      const name = t.dataset.try;
      if (name === 'honest' && !orders.some((o) => o.status === 'OPEN')) restart();
      const first = name === 'twice' && !sent;
      if (first) TRICKS.honest(); else TRICKS[name]();
      if ((await send()) && first) { await wait(1100); if (sent) { TRICKS.twice(); send(); } }
    }));
    form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
    form.addEventListener('input', (e) => { e.target.classList.remove('hit'); tries.forEach((t) => t.setAttribute('aria-pressed', 'false')); });
    f.amount.addEventListener('change', () => { const n = read().amount; if (n) f.amount.value = digits(n); });
    $('#invoice-reset').addEventListener('click', () => { restart(); fill(orders[0]); });
    restart();
  })();

  // ---------------------------------------------------------------- Bilty
  (function () {
    const form = $('#load'), f = form.elements, out = $('#load-result'), text = $('.verdict', out), [above, below] = $$('.slip', out);
    const usd = (n) => '$' + (n / 1e6).toFixed(2), NUMBER = { steady: 0, hustler: 1, express: 2 };
    const time = (m) => [m >= 60 && Math.floor(m / 60) + 'h', m % 60 && (m % 60) + 'm'].filter(Boolean).join(' ');
    let run = 0;
    f.lane.append(...rules.LANES.map((l) => el('option', { value: l.id }, l.from.replace(' Port', '') + ' to ' + l.to + ', ' + l.km + ' km')));
    const ontime = () => { const said = f.ontime.value + '%'; $('#ontime-out').textContent = said; f.ontime.setAttribute('aria-valuetext', said); };
    f.ontime.addEventListener('input', ontime); ontime();

    function idle() {
      run++; scene('bilty', 'idle'); above.replaceChildren(); below.replaceChildren();
      say(text, null, 'Steady, Hustler and Express are waiting for a load. The score is half price, 30% track record and 20% speed.');
    }

    function why(win, rest) {
      const cheap = rest.find((b) => b.price < win.price), fast = rest.find((b) => b.eta < win.eta);
      if (cheap) return cheap.name + ' is ' + usd(win.price - cheap.price) + ' cheaper but only arrives on time ' + cheap.reputation.onTimeBps / 100 + '% of the time.';
      if (fast) return fast.name + ' would get there sooner, but asks ' + usd(fast.price - win.price) + ' more.';
      return rest.length ? 'It’s the cheapest and the quickest.' : 'Nobody else qualified.';
    }

    function table(a, stage) {
      const score = {}; if (stage > 1) a.result.ranking.forEach((r) => { score[r.id] = r.score; });
      const gone = {}; if (stage > 1) a.result.dropped.forEach((d) => { gone[d.id] = d.rule === 'R3' ? 'Too often late' : 'Over budget'; });
      return el('table', { class: 'bids' },
        el('thead', {}, el('tr', {}, ...['Truck', 'Price', 'Takes', 'On time', 'Score'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, rules.CARRIERS.map((c) => {
          const b = a.bids.find((x) => x.id === c.id);
          if (!b) return el('tr', { class: 'out' }, el('td', {}, c.name), el('td', { colspan: 4 }, 'Only carries 40 ft'));
          const cut = stage > 0 && b.price !== b.first;
          return el('tr', { class: stage > 1 && a.result.winner && a.result.winner.id === c.id ? 'win' : gone[c.id] ? 'out' : null },
            el('td', {}, c.name), el('td', {}, cut ? [el('s', {}, usd(b.first)), usd(b.price)] : usd(b.first)), el('td', {}, time(b.eta)), el('td', {}, b.reputation.onTimeBps / 100 + '%'),
            el('td', {}, gone[c.id] || (score[c.id] ? (score[c.id] / 100).toFixed(1) : '')));
        })));
    }

    async function auction() {
      const mine = ++run, lane = rules.LANES.find((l) => l.id === f.lane.value), size = f.size.value;
      const a = rules.auction({ km: lane.km, size, onTime: { steady: 9700, hustler: f.ontime.value * 100, express: 9200 } });
      const show = (stage, line, ...more) => { above.replaceChildren(table(a, stage)); swap(text, [el('p', {}, line), ...more]); reveal(out); };
      below.replaceChildren(); scene('bilty', 'idle'); scene('bilty', 'bid');
      show(0, a.bids.length + ' bids are in. The broker asks the dearer trucks to come down.');
      await wait(1300); if (mine !== run) return;
      const asked = a.bids.filter((b) => b.asked), took = asked.filter((b) => b.accepted).map((b) => b.name), kept = asked.filter((b) => !b.accepted).map((b) => b.name);
      show(1, 'The counter-offer is the middle bid less 5%, ' + usd(a.target) + '. ' + [took.length && took.join(' and ') + ' took it', kept.length && kept.join(' and ') + ' refused'].filter(Boolean).join(', ') + '.');
      await wait(1700); if (mine !== run) return;
      const r = a.result, w = r.winner, ask = r.decision === 'needs_approval';
      scene('winner', NUMBER[w.id]); scene('bilty', 'won');
      show(2, w.name + ' wins with ' + (w.score / 100).toFixed(1) + ' points. ' + why(a.bids.find((b) => b.id === w.id), r.ranking.slice(1)) + (ask ? ' At ' + usd(w.total) + ' with the fee, it’s over $5.00, so a person has to say yes.' : ''),
        el('p', { class: 'press' }, button(ask ? 'Approve ' + usd(w.total) + ' and load up' : 'Lock ' + usd(w.total) + ' and load up', () => { if (mine === run) carry(mine, w, lane, size); })));
    }

    function carry(mine, w, lane, size) {
      const part = rules.split(w.price);
      const tracks = [['At pickup', part.pickup, '#2b77b3', 30], ['On signature', part.delivery, '#17633c', 70], ['Broker’s 5% fee', w.fee, '#7b2231', 5]];
      const bars = tracks.map(([, , colour, grow]) => el('i', { style: '--part:' + colour + ';flex:' + grow })), notes = tracks.map(([n, v]) => el('li', {}, n + ' ' + usd(v)));
      const paid = (...n) => n.forEach((i) => { bars[i].className = 'paid'; notes[i].className = 'paid'; notes[i].append(', paid'); });
      const canvas = el('canvas', { 'aria-label': 'Sign here with a mouse or finger', role: 'img' }), pad = el('div', { class: 'pad' }, canvas, el('span', {}, 'Received in good order, ' + lane.to));
      const release = button('Release the last 70%', () => {
        if (mine !== run) return;
        const again = button('Run another load', () => { idle(); f.lane.focus(); });
        paid(1, 2); scene('bilty', 'done');
        text.replaceChildren(el('p', {}, 'Delivered. ' + w.name + ' was paid ' + usd(w.price) + ' in two parts, and nobody had to chase an invoice.'), el('p', { class: 'press' }, again));
        again.focus({ preventScroll: true }); below.replaceChildren(money);
      });
      release.disabled = true;
      const sign = signature(canvas, () => { release.disabled = false; if (document.activeElement === forMe) release.focus({ preventScroll: true }); });
      const forMe = button('Sign for me', () => sign.auto(), 'undo'), money = el('div', { class: 'money' }, el('div', { class: 'track', 'aria-hidden': 'true' }, bars), el('ul', {}, notes));
      above.replaceChildren(); below.replaceChildren(money, pad, el('p', { class: 'press' }, release, forMe));
      swap(text, [el('p', {}, w.name + ' has the container and its first 30%. The rest stays locked until someone signs for it.')], forMe);
      sign.size(); requestAnimationFrame(() => paid(0));
      scene('bilty', 'loaded'); reveal(out);
    }

    function signature(canvas, done) {
      const g = canvas.getContext('2d'); let last = null, length = 0;
      const line = (x, y) => { if (last) { g.beginPath(); g.moveTo(...last); g.lineTo(x, y); g.stroke(); length += Math.hypot(x - last[0], y - last[1]); if (length > 70) done(); } last = [x, y]; };
      const spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); last = null; line(...spot(e)); });
      canvas.addEventListener('pointermove', (e) => { if (e.buttons) (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach((c) => line(...spot(c))); });
      return {
        size() { const r = canvas.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1); canvas.width = r.width * d; canvas.height = r.height * d; g.scale(d, d); g.lineWidth = 2.6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#17325c'; },
        async auto() {
          const w = Math.min(260, canvas.clientWidth * 0.6), x0 = canvas.clientWidth * 0.16; last = null;
          for (let i = 0; i <= 70; i++) { const t = i / 70; line(x0 + w * (t + 0.05 * Math.sin(t * 31)), 58 - 30 * Math.exp(-t * 2.2) * Math.sin(t * 22) - 12 * Math.sin(t * 47) * (1 - t) - 8 * t); if (i % 3 === 0) await wait(8); }
          done();
        },
      };
    }

    form.addEventListener('submit', (e) => { e.preventDefault(); auction(); });
    form.addEventListener('input', () => { if (above.firstChild) idle(); });
    idle();
  })();

  // ---------------------------------------------------------------- Faregate
  (function () {
    const form = $('#pass'), f = form.elements, out = $('#pass-result'), verdict = $('.verdict', out), cut = $('#revoke');
    const POLICY = { allowedResources: ['wallet.balances', 'wallet.transfers', 'wallet.activity'], maxCostPerQueryUsd: 0.1, dailyLimitUsd: 1, humanApprovalAboveUsd: 0.02, expired: false };
    const usd = (n) => '$' + (n / 1e6).toFixed(4);
    const checks = checklist($('.checks', out), ['The gate knows this agent', 'It hasn’t been revoked', 'Its pass hasn’t run out', 'Its owner set limits', 'Those limits still apply', 'The request makes sense', 'This data is on its list', 'Under $0.10 for one question', 'Under $1.00 for the day', 'Small enough to skip a person']);
    let spent = 900000, status = 'active', run = 0;
    f.resource.append(...Object.keys(rules.RESOURCES).map((k) => el('option', { value: k, selected: k === 'wallet.activity' }, rules.RESOURCES[k].label)));

    const query = () => ({ resource: f.resource.value, lookbackDays: Number(f.days.value) });
    const ask = () => rules.gate({ agent: { status }, policy: POLICY, query: query(), spentTodayMicros: spent });
    function price() {
      const d = Number(f.days.value);
      const said = d + (d === 1 ? ' day' : ' days'); $('#days-out').textContent = said; f.days.setAttribute('aria-valuetext', said);
      $('#price-out').textContent = usd(rules.priceQuery(query()));
    }
    function purse() { $('#spent-out').textContent = '$' + (spent / 1e6).toFixed(spent % 1e4 ? 4 : 2) + ' spent today'; $('#spent-bar').style.width = Math.min(100, spent / 1e4) + '%'; }
    function idle() { run++; checks.clear(); scene('gate', 0); say(verdict, null, 'Ten checks run in a fixed order. The first one that fails turns the agent away.'); }

    function explain(r) {
      const name = rules.RESOURCES[f.resource.value].label;
      return {
        agent_revoked: 'Its owner revoked this agent. Nothing else matters.',
        resource_not_allowed: name + (/s$/.test(name) ? ' aren’t' : ' isn’t') + ' on this agent’s list.',
        exceeds_per_query_limit: usd(r.cost) + ' is over the $0.10 limit for one question.',
        exceeds_daily_limit: 'This would take today’s spending to ' + usd(spent + r.cost) + ', over the $1.00 limit.',
      }[r.code] || 'The gate stays shut.';
    }
    function turnAway(r) {
      say(verdict, ['Refused', 'no'], explain(r), r.code === 'exceeds_daily_limit' ? el('p', { class: 'press' }, button('Start a new day', () => { spent = 0; purse(); idle(); })) : null); scene('gate', -1);
    }
    function open(cost, text) { spent += cost; purse(); say(verdict, ['Paid', ''], text); scene('gate', 2); }

    async function send() {
      const mine = ++run, r = ask(); checks.clear(); say(verdict, null, 'At the gate…'); scene('gate', 0); reveal(out);
      for (let i = 0; i < 10; i++) {
        await wait(95); if (mine !== run) return;
        const last = i === r.check - 1;
        checks.mark(i, last && !r.allowed ? 'bad' : last && r.approval ? 'ask' : 'ok');
        if (last) break;
      }
      await wait(200); if (mine !== run) return;
      if (!r.allowed) return turnAway(r);
      if (!r.approval) return open(r.cost, 'The gate opens. The agent paid ' + usd(r.cost) + ' and has its data.');
      scene('gate', 1);
      const settle = (yes) => {
        if (mine !== run) return; run++;
        if (!yes) { say(verdict, ['Refused', 'no'], 'A person said no. Nothing was paid.'); return scene('gate', -1); }
        const again = ask(); // the rules run again: an approval is not a ticket
        if (!again.allowed) { checks.clear(); for (let i = 0; i < again.check; i++) checks.mark(i, i === again.check - 1 ? 'bad' : 'ok'); if (again.code === 'agent_revoked') { say(verdict, ['Refused', 'no'], 'You approved it, but the agent was revoked while it waited. Revoking wins.'); return scene('gate', -1); } return turnAway(again); }
        checks.mark(9, 'ok', 'Approved by a person'); open(again.cost, 'Approved. The agent paid ' + usd(again.cost) + ' and has its data.');
      };
      say(verdict, ['Waiting', 'wait'], usd(r.cost) + ' is over $0.02, so a person decides. Try revoking the agent first, then approving.', el('p', { class: 'press' }, button('Approve', () => settle(true)), button('Refuse', () => settle(false), 'undo')));
    }

    form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
    form.addEventListener('input', () => { price(); if ($('.stamp', verdict)) idle(); });
    cut.addEventListener('click', () => {
      status = status === 'active' ? 'revoked' : 'active'; const off = status === 'revoked';
      form.classList.toggle('off', off); cut.textContent = off ? 'Restore the agent' : 'Revoke the agent';
      if (!$('.stamp.wait', verdict)) { idle(); if (off) { say(verdict, null, 'The agent is cut off. Send it anyway and see.'); scene('gate', -1); } }
    });
    price(); purse(); idle();
  })();

  // ---------------------------------------------------------------- experience
  (function () {
    const bay = $('.bay'), pick = (n) => { if (n === null) delete bay.dataset.on; else bay.dataset.on = n; scene('role', n === null || n > 1 ? -1 : Number(n)); };
    for (const role of $$('.role')) { role.addEventListener('pointerenter', () => pick(role.dataset.role)); role.addEventListener('pointerleave', () => pick(null)); }
    $('#print').addEventListener('click', () => print());
  })();

  // ---------------------------------------------------------------- contact
  (function () {
    // The address is never written whole in the markup, so a scraper finds nothing address-shaped.
    let address = '';
    for (const m of $$('.mail')) { address = m.dataset.user + String.fromCharCode(64) + m.dataset.domain; m.textContent = address; if (m.tagName === 'A') m.href = 'mailto:' + address; }

    const form = $('#write'), f = form.elements, note = $('#write-note');
    const draft = () => { const from = f.from.value.trim(); return { subject: f.about.value + (from ? ', from ' + from : ''), body: f.message.value.trim() + (from ? '\n\n' + from : '') }; };
    const query = (o) => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    async function copy(text, done) {
      try { await navigator.clipboard.writeText(text); } catch (e) {
        const t = el('textarea', { style: 'position:fixed;opacity:0' }); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove();
        if (!ok) return done(false);
      }
      done(true);
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); const d = draft(); location.href = 'mailto:' + address + '?' + query({ subject: d.subject, body: d.body }); note.textContent = 'Your email app should be opening with the message ready. If nothing happened, use Gmail or copy the message.'; });
    const compose = () => { const d = draft(); $('#gmail').href = 'https://mail.google.com/mail/?' + query({ view: 'cm', fs: 1, to: address, su: d.subject, body: d.body }); };
    form.addEventListener('input', compose); compose();
    $('#copy-message').addEventListener('click', () => { const d = draft(); copy('To: ' + address + '\nSubject: ' + d.subject + '\n\n' + d.body, (ok) => { note.textContent = ok ? 'Copied, with the address and subject. Paste it anywhere.' : 'Your browser blocked copying. Select the text and copy it by hand.'; }); });
    const small = $('#copy-address');
    small.addEventListener('click', () => copy(address, (ok) => { small.textContent = ok ? 'Copied' : 'Couldn’t copy'; setTimeout(() => { small.textContent = 'Copy address'; }, 2200); }));

    const tick = () => { $('#clock').textContent = 'It’s ' + new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(new Date()).toLowerCase() + ' there now'; };
    tick(); setInterval(tick, 20000);
  })();
})();
