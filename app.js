/* Everything on the page that moves or answers. scene.js draws the room; this file decides what happens in it.
 *
 *   Mood      day or night, by the clock in Mumbai or by the lamp
 *   Sound     the voice and the lamp's switch, on the first screen only; nothing plays before the first click
 *   Laptop    the small screen: code, a skill, or the message a visitor is writing
 *   Monitor   how each project is built: six blocks, the links between them, one sentence per step
 *   Camera    scroll position in, camera position out
 *   Figure    where it looks, when it blinks, breathes and types
 *   Talk      what the figure says, and the bubble around it
 *   Pointer   look, drag to turn, the lamp, the blocks
 *   Page      projects, skills, the message, the jump box
 *
 * The page reads and prints fine without this file, and without WebGL.
 */
(function () {
  'use strict';

  const { sin, cos, tan, atan, atan2, abs, min, max, hypot, random, round, floor, sign, sqrt, exp, PI } = Math;
  const $ = (selector, from = document) => from.querySelector(selector);
  const $$ = (selector, from = document) => Array.from(from.querySelectorAll(selector));
  const clamp = (v, lo, hi) => min(hi, max(lo, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const ramp = (from, to, v) => {
    const t = clamp((v - from) / (to - from), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  /** Moves s = [value, speed] towards a target without overshooting. A higher rate is quicker. */
  function spring(s, target, rate, dt) {
    for (let left = dt; left > 0; left -= 0.012) { // in small steps, so that it stays calm on a slow phone too
      const t = min(left, 0.012);
      s[1] += (rate * rate * (target - s[0]) - 2 * rate * s[1]) * t;
      s[0] += s[1] * t;
    }
    return s[0];
  }

  /** el('button', { type: 'button', onclick: save }, 'Save') */
  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value);
    }
    node.append(...kids);
    return node;
  }
  function refill(node, ...kids) {
    node.textContent = '';
    node.append(...kids);
  }

  const root = document.documentElement;
  const canvas = $('#room');
  /**
   * How much may move. Some devices ask every page for less motion: because somebody needs it, or because a phone saves
   * its battery. Then the small movements stay, and the large ones go: the camera cuts from view to view instead of flying.
   */
  const calm = {
    system: matchMedia('(prefers-reduced-motion: reduce)'),
    all: root.classList.contains('all'), // the visitor wants all of it, whatever the device asks for
    paused: false, // the visitor wants none of it
    get cuts() { return this.paused || (this.system.matches && !this.all); },
  };
  const beside = matchMedia('(min-width: 60em) and (min-aspect-ratio: 13/10)'); // the text stands next to the room
  const under = matchMedia('(min-width: 70em) and (min-aspect-ratio: 3/2)'); // the first words stand under the painted name
  let room = null; // the open room, once the 3D is running
  let now = null; // the pose of the figure and the state of the light, read by the room for every frame
  let clock = 0; // seconds of animation so far

  // ==================================================================== mood
  const mood = (function () {
    const button = $('#lamp');
    const bar = $('meta[name="theme-color"]');
    let dark = root.dataset.mood === 'night';
    let level = dark ? 1 : 0; // slides from day (0) to night (1)

    function show() {
      root.dataset.mood = dark ? 'night' : 'day';
      button.setAttribute('aria-pressed', String(dark));
      button.title = dark ? 'Switch the lamp off' : 'Switch the lamp on';
      bar.content = dark ? '#36200c' : '#eba832';
    }
    function turn() {
      dark = !dark;
      try {
        localStorage.mood = dark ? 'night' : 'day';
      } catch (e) {
        // a private window: fine, it just isn't remembered
      }
      show();
      sound.click();
      wake();
    }
    function step(dt) {
      if (calm.paused) level = dark ? 1 : 0;
      else level = clamp(level + (dark ? dt : -dt) * 1.9, 0, 1);
      return level;
    }
    button.addEventListener('click', turn);
    show();
    return {
      turn,
      step,
      get dark() { return dark; },
      get level() { return level; },
    };
  })();

  // =================================================================== sound
  /** A file of this site, or the same bytes from window.FILES, for places that serve one page only. */
  async function read(path) {
    if (window.FILES) return Uint8Array.from(atob(window.FILES[path]), (c) => c.charCodeAt(0)).buffer;
    const answer = await fetch(path);
    if (!answer.ok) throw new Error(path + ': ' + answer.status);
    return answer.arrayBuffer();
  }

  /** Only the first screen has sound. Everywhere else the figure's words are in the bubble, and nothing else. */
  const sound = (function () {
    const button = $('#sound'), wave = new Float32Array(1024), kept = {};
    let on = true, audio = null, voice = null, noise = null, line = null;
    try {
      on = localStorage.sound !== 'off';
    } catch (e) {
      // a private window: on, until somebody switches it off
    }

    function show() {
      button.setAttribute('aria-pressed', String(on));
      button.title = on ? 'Turn the sound off' : 'Turn the sound on';
    }
    /** Browsers allow sound only in answer to a click or a key, so whatever makes a sound starts here. early: before the visitor is on the first screen. */
    function open(early = false) {
      if (!on || !window.AudioContext || !(early || camera.section === 'top')) return false;
      if (!audio) {
        audio = new AudioContext();
        voice = audio.createAnalyser();
        voice.fftSize = wave.length;
        voice.connect(audio.destination);
        noise = audio.createBuffer(1, audio.sampleRate / 8, audio.sampleRate);
        noise.getChannelData(0).forEach((_, i, all) => { all[i] = random() * 2 - 1; });
      }
      if (audio.state !== 'running') audio.resume().catch(() => 0);
      return true;
    }
    function turn() {
      on = !on;
      try {
        localStorage.sound = on ? 'on' : 'off';
      } catch (e) {
        // not remembered, that's all
      }
      show();
      if (on) click();
      else stop();
    }

    /** One spoken line, ready to play. */
    function recording(name) {
      kept[name] = kept[name] || read(`sounds/${name}.mp3`).then((bytes) => audio.decodeAudioData(bytes));
      return kept[name].catch((reason) => {
        delete kept[name];
        throw reason;
      });
    }
    function stop() { // fades out: a voice that is cut off crackles
      if (!line) return;
      const at = audio.currentTime;
      line.gain.gain.setTargetAtTime(0, at, 0.05);
      line.source.stop(at + 0.25);
      line = null;
    }
    function play(buffer, done) {
      stop();
      const source = audio.createBufferSource(), gain = audio.createGain(), mine = { source, gain };
      line = mine;
      source.buffer = buffer;
      source.connect(gain).connect(voice);
      source.onended = () => { // the first time, a loudspeaker may need a moment: so this is the end, and no clock
        if (line !== mine) return;
        line = null;
        done();
      };
      source.start();
    }
    /** How loud the voice is right now, from 0 to 1. */
    function level() {
      voice.getFloatTimeDomainData(wave);
      return clamp((sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length) - 0.015) * 3.8, 0, 0.9);
    }

    /** A short knock: noise around one pitch, which dies away at once. */
    function knock(delay, pitch, loud, long) {
      const at = audio.currentTime + delay, source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
      source.buffer = noise;
      filter.type = 'bandpass';
      filter.frequency.value = pitch;
      gain.gain.setValueAtTime(loud, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
      source.connect(filter).connect(gain).connect(audio.destination);
      source.start(at, random() * 0.06, long);
    }
    function click() { // a switch goes in, and springs back
      if (!open()) return;
      knock(0, 3000, 0.3, 0.016);
      knock(0.002, 800, 0.35, 0.035);
      knock(0.07, 4200, 0.16, 0.014);
    }

    button.addEventListener('click', turn);
    addEventListener('click', () => { if (audio) open(); }); // Safari sometimes wants a real click
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    show();
    return {
      open, turn, recording, play, stop, level, click,
      get on() { return on; },
      get playing() { return !!line; },
    };
  })();

  // ================================================================= screens
  const INK = {
    back: '#1a1420', dots: '#2d2438', line: '#66587a', plain: '#f1e8f4', dim: '#b3a5bd',
    gold: '#ffc65c', blue: '#9cc8ff', dark: '#1d1226',
  };
  const sans = (weight, size) => `${weight} ${size}px "Mona Sans", "Segoe UI", sans-serif`;
  const nameFont = (size) => `1000 ${size}px Recursive, sans-serif`; // only for the name on the wall
  const mono = (size) => `500 ${size}px "Recursive Mono", Consolas, monospace`;
  function sheet(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return { c, g: c.getContext('2d'), w, h };
  }

  const laptop = (function () {
    const CODE = [
      'function follow(pointer, dt) {',
      '  const to = aim(pointer)',
      '',
      '  yaw.spring(to.x, dt)',
      '  pitch.spring(to.y, dt)',
      '  eyes.look(pointer)',
      '',
      '  if (now > nextBlink) blink()',
      '}',
    ].join('\n');
    const page = sheet(1024, 628);
    let typed = 40; // how much of the code is on the screen
    let words = null, wordsTyped = 0, size = 44; // or some words instead
    let dirty = true, drawnAt = 0;

    function colour(word) {
      if (/^(function|const|if)$/.test(word)) return INK.gold;
      return /^(spring|look|blink|aim|follow)$/.test(word) ? INK.blue : INK.plain;
    }

    /** Breaks text into rows of at most so many letters. */
    function wrap(text, letters) {
      const rows = [];
      for (const line of text.split('\n')) {
        let row = '';
        for (const word of line.split(' ')) {
          if (row && (row + ' ' + word).length > letters) {
            rows.push(row);
            row = word;
          } else row = row ? row + ' ' + word : word;
        }
        rows.push(row);
      }
      return rows;
    }

    function draw() {
      const { g, w, h } = page, high = words === null ? 44 : size, line = high * 1.38, top = high + 48;
      let x = 0, y = 0;
      g.fillStyle = INK.back;
      g.fillRect(0, 0, w, h);
      g.font = mono(high);
      const wide = g.measureText('m').width;
      const put = (text, fill) => {
        g.fillStyle = fill;
        g.fillText(text, 58 + x * wide, top + y * line);
        x += text.length;
      };
      if (words === null) {
        for (const part of CODE.slice(0, typed).split(/(\n|\W)/)) {
          if (part === '\n') { x = 0; y++; } else if (part) put(part, colour(part));
        }
      } else {
        const letters = floor((w - 110) / wide), fits = floor((h - 40) / line);
        const rows = wrap(words.slice(0, wordsTyped), letters);
        rows.slice(-fits).forEach((row, i) => {
          x = 0;
          y = i;
          put(row.slice(0, letters), i || rows.length > fits ? INK.plain : INK.gold);
        });
      }
      g.fillStyle = INK.gold; // the cursor
      g.fillRect(58 + x * wide + 5, top + y * line - high * 0.82, high * 0.45, high);
    }

    return {
      /** One key press: the next letter of the code. */
      key() {
        if (words !== null) return;
        typed = typed >= CODE.length ? 0 : typed + 1;
        while (CODE[typed - 1] === ' ' && CODE[typed] === ' ') typed++; // the editor indents by itself
        dirty = true;
      },
      /** big: a skill, typed out letter by letter. Otherwise a message that somebody is typing already. */
      say(text, big) {
        if (text === words) return;
        words = text;
        wordsTyped = big ? 0 : text.length;
        size = big ? 78 : 44;
        dirty = true;
      },
      step(dt) {
        if (words !== null && wordsTyped < words.length) {
          wordsTyped = calm.paused ? words.length : min(words.length, wordsTyped + max(1, round(dt * 50)));
          dirty = true;
        }
        if (!dirty || clock - drawnAt < 0.07) return dirty;
        dirty = false;
        drawnAt = clock;
        draw();
        room.screens.laptop.set(page.c);
        return false;
      },
      redraw() {
        dirty = true;
        drawnAt = -1;
      },
    };
  })();

  // Every project gets the same picture: six blocks in a loop, coloured by who does the work. The names and the
  // sentences come from the list in the page. The room lifts the blocks out of the screen.
  const monitor = (function () {
    const W = 1400, H = 787, HALF = [172, 77]; // the drawing, and half a block
    const STEP = 1.9; // seconds for each step of the story
    const KINDS = {
      ai: { name: 'AI', colour: [255, 194, 77], corner: 26 },
      code: { name: 'Code', colour: [116, 220, 160], corner: 16 },
      data: { name: 'Data', colour: [146, 192, 255], corner: 34 },
      people: { name: 'People', colour: [255, 157, 138], corner: HALF[1] },
    };
    const page = sheet(W, H);
    const rgb = (colour) => `rgb(${colour.map(round)})`;
    const dim = (kind, k) => KINDS[kind].colour.map((v, i) => mix([26, 20, 32][i], v, k));
    const place = (k) => [240 + 460 * (k < 3 ? k : 5 - k), k < 3 ? 256 : 490]; // clockwise: three on top, three below

    /** The corners of a link, from the edge of one block to the edge of another. */
    function route(a, b) {
      const [x, y] = place(a), [u, v] = place(b), dx = sign(u - x), dy = sign(v - y), [hx, hy] = HALF;
      if (!dy && abs(u - x) < 500) return [[x + dx * hx, y], [u - dx * hx, y]];
      if (!dy) return [[x, y + hy], [x, y + hy + 36], [u, y + hy + 36], [u, y + hy]]; // two apart: along the bottom
      if (!dx) return [[x, y + dy * hy], [x, v - dy * hy]];
      const middle = (y + v) / 2;
      return [[x + dx * 72, y + dy * hy], [x + dx * 72, middle], [u - dx * 72, middle], [u - dx * 72, v - dy * hy]];
    }

    /** The point a share t of the way along a link. */
    function along(points, t) {
      const lengths = points.slice(1).map((p, i) => hypot(p[0] - points[i][0], p[1] - points[i][1]));
      let i = 0, left = t * lengths.reduce((a, b) => a + b);
      while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
      return [0, 1].map((k) => mix(points[i][k], points[i + 1][k], left / lengths[i]));
    }

    const plans = $$('.projects > li').map((li) => {
      const steps = $$('.flow > li', li);
      return {
        name: $('h3', li).textContent,
        blocks: steps.map((step) => {
          const name = $('b', step).textContent;
          return { kind: step.dataset.kind, name, rest: step.textContent.slice(name.length).trim() };
        }),
        links: $('.flow', li).dataset.links.split(' ').map((link) => { // "4>2" runs in step 4, "5>3@3" in step 3
          const [, from, to, , step] = link.match(/(\d)>(\d)(@(\d))?/);
          return { step: +(step || from), to: +to, kind: steps[from].dataset.kind, points: route(+from, +to) };
        }),
      };
    });

    function pad(g, x, y, hx, hy, corner) {
      g.beginPath();
      if (g.roundRect) g.roundRect(x - hx, y - hy, hx * 2, hy * 2, corner);
      else g.rect(x - hx, y - hy, hx * 2, hy * 2);
      g.fill();
    }
    function write(g, text, x, y, font, fill, align = 'left') {
      g.font = font;
      g.fillStyle = fill;
      g.textAlign = align;
      g.fillText(text, x, y);
    }

    function drawTitle(g, plan) {
      write(g, plan.name, 68, 110, sans(750, 70), INK.gold);
      let x = W - 68;
      for (const { name, colour } of Object.values(KINDS).reverse()) { // what the colours mean, from the right
        write(g, name, x, 106, sans(550, 37), INK.dim, 'right');
        x -= g.measureText(name).width + 26;
        g.fillStyle = rgb(colour);
        pad(g, x, 93, 14, 14, 7);
        x -= 44;
      }
    }

    function drawLink(g, link, busy) {
      const { points } = link, end = points[points.length - 1], before = points[points.length - 2];
      const dx = sign(end[0] - before[0]), dy = sign(end[1] - before[1]);
      g.strokeStyle = g.fillStyle = busy ? rgb(KINDS[link.kind].colour) : INK.line;
      g.lineWidth = 9;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(...points[0]);
      for (const [x, y] of points.slice(1, -1)) g.lineTo(x, y);
      g.lineTo(end[0] - dx * 18, end[1] - dy * 18);
      g.stroke();
      g.beginPath(); // the arrow head
      g.moveTo(end[0] - dx * 3, end[1] - dy * 3);
      g.lineTo(end[0] - dx * 27 - dy * 17, end[1] - dy * 27 - dx * 17);
      g.lineTo(end[0] - dx * 27 + dy * 17, end[1] - dy * 27 + dx * 17);
      g.fill();
    }

    function drawBlock(g, { kind, name }, k, bright, flat) {
      const [x, y] = place(k), [hx, hy] = HALF, { corner } = KINDS[kind];
      if (flat) { // no 3D here, so the side is drawn as well
        g.fillStyle = rgb(dim(kind, 0.5));
        pad(g, x, y + 16, hx, hy, corner);
      }
      g.fillStyle = rgb(dim(kind, bright));
      pad(g, x, y, hx, hy, corner);
      let size = 50, rows = [name];
      const widest = () => { g.font = sans(700, size); return max(...rows.map((row) => g.measureText(row).width)); };
      if (widest() > hx * 2 - 90 && name.includes(' ')) rows = name.split(' ');
      while (widest() > hx * 2 - 56) size--;
      rows.forEach((row, i) => write(g, row, x, y + size * (0.35 + (i - (rows.length - 1) / 2) * 1.06), sans(700, size), INK.dark, 'center'));
    }

    function drawSentence(g, { kind, name, rest }) {
      let size = 54, start, wide;
      do {
        size -= 2;
        g.font = sans(700, size);
        start = g.measureText(name + ' ').width;
        g.font = sans(500, size);
        wide = start + g.measureText(rest).width;
      } while (wide > W - 136);
      write(g, name, 68, 708, sans(700, size), rgb(KINDS[kind].colour));
      write(g, rest, 68 + start, 708, sans(500, size), INK.plain);
    }

    /** One project. active: the step to light up, or -1 for all of them. flat: only the blocks and the links. */
    function draw(g, plan, active, flat) {
      g.textBaseline = 'alphabetic';
      g.fillStyle = INK.back;
      g.fillRect(0, 0, W, H);
      g.fillStyle = INK.dots;
      for (let y = 34; y < H; y += 56) for (let x = 28; x < W; x += 56) g.fillRect(x, y, 4, 4);
      if (!flat) drawTitle(g, plan);
      for (const busy of [false, true]) { // the busy links on top
        for (const link of plan.links) if ((link.step === active) === busy) drawLink(g, link, busy);
      }
      plan.blocks.forEach((block, k) => drawBlock(g, block, k, active < 0 || active === k ? 1 : 0.66, flat));
      if (!flat && active >= 0) drawSentence(g, plan.blocks[active]);
    }

    // The same blocks in 3D. Twelve numbers each: centre, half size, foot, height, corner, bevel, colour, face.
    const boxes = new Float32Array(12 * 64), lift = plans[0].blocks.map(() => [0, 0]);
    let count = 0;
    function put(x, y, hx, hy, foot, height, corner, bevel, colour, face) {
      const [r, g, b] = colour;
      boxes.set([x, y, hx, hy, foot, height, corner, bevel, r / 255, g / 255, b / 255, face], 12 * count++);
    }
    function raise(k, kind, height, bright) {
      if (height < 2) return;
      const [x, y] = place(k), [hx, hy] = HALF, { corner } = KINDS[kind], colour = dim(kind, bright);
      if (kind === 'ai') { // two steps
        put(x, y, hx, hy, 0, height * 0.45, corner, 8, dim(kind, bright * 0.8), 0);
        put(x, y, hx - 13, hy - 13, height * 0.45, height * 0.55, corner - 8, 9, colour, 1);
      } else if (kind === 'data') { // a stack of discs
        for (let i = 0; i < 3; i++) put(x, y, hx, hy, height * 0.37 * i, height * 0.26, corner, 7, colour, i === 2 ? 1 : 0);
      } else if (kind === 'people') put(x, y, hx, hy, 0, height * 0.8, corner, 20, colour, 1);
      else put(x, y, hx, hy, 0, height, corner, 8, colour, 1);
    }

    let shown = 0, next = 0; // the project on the screen, and the one that is wanted
    let active = 0, time = 0, since = 0; // the step, the time in it, the time since the project came up
    let pointed = -1, dirty = true, ended = () => {};

    function change(still) {
      if (next === shown || !(still || lift.every(([height]) => height < 4))) return; // the old blocks sink first
      shown = next;
      active = still ? -1 : 0;
      time = since = 0;
      dirty = true;
    }
    function tell(dt) {
      const before = time;
      time += dt;
      for (const link of plans[shown].links) {
        if (link.step === active && before < 1.25 && time >= 1.25) lift[link.to][1] += 650; // something arrived: a nudge
      }
      if (time < STEP) return;
      time = 0;
      if (pointed >= 0) return; // the visitor is pointing at this step: play it again
      active = (active + 1) % 6;
      dirty = true;
      if (!active) ended();
    }
    /** running: whether somebody can see the monitor, so that the story goes on. */
    function step(dt, running) {
      const still = calm.paused;
      change(still);
      const { blocks, links } = plans[shown], here = next === shown;
      since += dt;
      if (running && here && !still && since > 0.7) tell(dt);

      count = 0;
      blocks.forEach(({ kind }, k) => {
        const goal = !here || since < k * 0.07 ? 0 : active === k ? 122 : 76;
        const height = still ? 76 : max(0, spring(lift[k], goal, here ? 11 : 20, dt));
        raise(k, kind, height, active < 0 || active === k ? 1 : 0.66);
      });
      for (const link of links) {
        if (!here || still || link.step !== active) continue;
        for (let i = 0; i < 3; i++) { // three packets travel along every busy link
          const t = (time - 0.12 - i * 0.13) / 0.95;
          if (t <= 0 || t >= 1) continue;
          const [x, y] = along(link.points, ramp(0, 1, t));
          put(x, y, 14, 14, 20, 26, 9, 8, KINDS[link.kind].colour.map((v) => v * 1.12), 0);
        }
      }
      room.blocks(boxes, count);

      if (!dirty) return;
      dirty = false;
      draw(page.g, plans[shown], active);
      room.screens.monitor.set(page.c);
    }

    return {
      step,
      /** Where a block stands in the room. */
      where(k) {
        const { o, x, y, z } = room.screen, [u, v] = place(k);
        return o.map((q, i) => q + x[i] * u + y[i] * v + z[i] * 90);
      },
      /** Which block a line of sight meets, or -1. */
      meets(eye, ray) {
        const { o, x, y, z } = room.screen, from = eye.map((q, i) => q - o[i] - z[i] * 80);
        const t = -dot(from, z) / dot(ray, z), p = from.map((q, i) => q + ray[i] * t);
        const u = dot(p, x) / dot(x, x), v = dot(p, y) / dot(y, y);
        const inside = (k) => abs(place(k)[0] - u) < HALF[0] + 14 && abs(place(k)[1] - v) < HALF[1] + 14;
        return t > 0 ? [0, 1, 2, 3, 4, 5].findIndex(inside) : -1;
      },
      show(i) {
        if (i === next) return;
        next = i;
        pointed = -1;
      },
      /** Stay at one step while the visitor points at its block. */
      point(k) {
        if (k === pointed) return;
        pointed = k;
        const goal = k >= 0 ? k : calm.paused ? -1 : active;
        if (goal === active) return;
        active = goal;
        time = 0;
        dirty = true;
      },
      onEnd(f) { ended = f; },
      redraw() { dirty = true; },
      /** The same picture without 3D, for small screens and for browsers without WebGL. Its paint() may be called again. */
      picture(i) {
        const { c, g, w } = sheet(800, 292);
        g.scale(w / W, w / W);
        g.translate(0, -138);
        c.className = 'plan';
        c.setAttribute('aria-hidden', 'true');
        return { c, paint: () => draw(g, plans[i], -1, true) };
      },
      get shown() { return next; },
      get active() { return max(0, active); },
    };
  })();

  // ================================================================== camera
  // One view for each section. half: the slope from the middle to the upper edge of the free part of the window;
  // need: the shape (width / height) that the subject takes up, so that it always fits.
  const VIEWS = {
    top: { eye: [0, 132, 205], at: [0, 107, 0], half: 0.24, need: 1.72 },
    poster: { eye: [0, 130, 215], at: [0, 121, 0], half: 0.335, need: 0.6 }, // the first view on a phone
    projects: { eye: [20, 141, -81], at: [-73, 104, 34], half: 0.248, need: 1.08 },
    experience: { eye: [15, 121, 98], at: [-3, 111, 0], half: 0.322, need: 0.95 },
    skills: { eye: [2, 169, 6], at: [1, 79, 47.5], half: 0.325, need: 0.9 },
    contact: { eye: [-8, 122, 114], at: [0, 114, 0], half: 0.226, need: 0.9 },
  };
  const parts = ['top', 'projects', 'experience', 'skills', 'contact'].map((id) => ({ id, node: $('#' + id) }));

  const camera = (function () {
    const links = $$('.top nav a');
    let W = 0, H = 0, high = 0; // the canvas, and the height of the window
    let tops = [], heights = [], frames = [], at = 0, current = '';
    let moved = 0; // when the page was last scrolled or touched

    /** Finds where the sections are, and which part of the window is free for each view. */
    function measure() {
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      high = innerHeight;
      if (!W || !H) return false;
      const bar = $('.top').offsetHeight, scrolled = scrollY;
      tops = parts.map((p) => p.node.getBoundingClientRect().top + scrolled);
      heights = parts.map((p) => $('.window', p.node).offsetHeight);
      frames = parts.map((p, i) => {
        const tall = $('.window', p.node).offsetHeight || high * 0.6;
        let free = { x: 0, y: 0, w: W, h: high };
        if (i ? !beside.matches : !under.matches) free = { x: 0, y: bar, w: W, h: tall - bar + (i ? 0 : 14) };
        else if (i) free = { x: 0, y: bar, w: W * 0.535, h: high - bar };
        const shape = free.w / free.h, poster = !i && shape < 1.15, view = VIEWS[poster ? 'poster' : p.id];
        return {
          eye: view.eye, at: view.at, shape, poster, free,
          slope: (view.half * max(1, view.need / shape) * H) / free.h,
          sx: (2 * (free.x + free.w / 2)) / W - 1,
          sy: 1 - (2 * (free.y + free.h / 2)) / H,
        };
      });
      return true;
    }

    /** 1.3 means: 30 % of the way from the second section to the third. The camera flies while no text is being read. */
    function where(y) {
      let p = 0;
      for (let i = 1; i < tops.length; i++) {
        const from = beside.matches ? tops[i] - high * 0.8 : max(tops[i - 1] + high * 0.45, tops[i] - high * 1.9);
        const to = beside.matches ? tops[i] - high * 0.16 : max(from + high * 0.3, tops[i] - high * 0.95);
        p += clamp((y - from) / (to - from), 0, 1);
      }
      return p;
    }

    /** Between two views the camera flies around the figure, so it never flies through it. round: past its other side. */
    function swing(a, b, t, round) {
      const A = atan2(a[0], a[2] - 8) - (round ? 2 * PI : 0), B = atan2(b[0], b[2] - 8);
      const angle = mix(A, B, t), arch = sin(PI * t) * abs(A - B) * 9;
      const radius = mix(hypot(a[0], a[2] - 8), hypot(b[0], b[2] - 8), t) + arch;
      return [sin(angle) * radius, mix(a[1], b[1], t) + arch, 8 + cos(angle) * radius];
    }

    /** Puts the camera where the scroll position wants it, turned a little by the visitor. */
    function set(orbit, lift) {
      at = calm.cuts ? round(where(scrollY)) : where(scrollY);
      const i = min(frames.length - 2, floor(at)), way = ramp(0, 1, at - i), A = frames[i], B = frames[i + 1], v = room.view;
      const eye = swing(A.eye, B.eye, way, i === 1); // to the projects past one side, and back past the other
      v.at = A.at.map((q, k) => mix(q, B.at[k], way));
      const [dx, dy, dz] = eye.map((q, k) => q - v.at[k]), side = hypot(dx, dz), far = hypot(side, dy);
      const a = atan2(dx, dz) + orbit, up = atan2(dy, side) + lift;
      v.eye = [v.at[0] + sin(a) * cos(up) * far, v.at[1] + sin(up) * far, v.at[2] + cos(a) * cos(up) * far];
      v.fov = (2 * atan(mix(A.slope, B.slope, way)) * 180) / PI;
      v.sx = mix(A.sx, B.sx, way);
      v.sy = mix(A.sy, B.sy, way);
      now.name = 1 - ramp(0.12, 0.55, at); // the painted name is for the first view only
    }

    /**
     * On a phone the room shows through a window in each section, and the text hides the rest. This is the part of the
     * canvas that is worth drawing, as shares of its height, or null while there is only text. The page scrolls a little
     * ahead of the pictures, so there is some to spare.
     */
    function seen() {
      if (beside.matches) return [0, 1];
      const spare = performance.now() - moved < 500 ? high * 0.35 : 48;
      let from = H, to = 0;
      tops.forEach((top, i) => {
        const a = top - scrollY - spare, b = top - scrollY + heights[i] + 14 + spare;
        if (b <= 0 || a >= H) return;
        from = min(from, max(0, a));
        to = max(to, min(H, b));
      });
      return to > from ? [from / H, to / H] : null;
    }

    /** The page follows along: the header, the colour behind the text, the current link. */
    function note() {
      moved = performance.now();
      const y = scrollY, end = y + high >= root.scrollHeight - 4;
      root.classList.toggle('away', y > high * 0.35);
      root.style.setProperty('--gone', ramp(0.03, 0.2, y / high).toFixed(3)); // the first words fade before the camera leaves
      root.dataset.at = parts[round(where(y))].id;
      const reached = end ? parts.length : tops.filter((t) => y + high * 0.45 >= t).length, { id } = parts[max(1, reached) - 1];
      if (id === current) return;
      current = id;
      for (const a of links) {
        if (a.hash === '#' + id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      }
    }

    /** From a point in the room to a point in the window ... */
    function spot(p) {
      const { r, u, f } = room.cam, v = room.view, d = p.map((q, k) => q - v.eye[k]), z = dot(f, d), k = tan((v.fov * PI) / 360);
      return {
        x: ((dot(r, d) / z / k / (W / H) + v.sx + 1) / 2) * W,
        y: ((1 - dot(u, d) / z / k - v.sy) / 2) * H,
        scale: H / 2 / z / k,
        z,
      };
    }
    /** ... and back: the line of sight through a point in the window. */
    function ray(x, y) {
      const { r, u, f } = room.cam, v = room.view, k = tan((v.fov * PI) / 360);
      const a = ((2 * x) / W - 1 - v.sx) * k * (W / H), b = (1 - (2 * y) / H - v.sy) * k;
      return f.map((q, i) => q + r[i] * a + u[i] * b);
    }

    return {
      measure, set, seen, note, spot, ray,
      touched() { moved = performance.now(); },
      get at() { return at; },
      get section() { return parts[round(at)].id; },
      get first() { return frames[0]; },
      get frame() { return frames[round(at)]; },
      get size() { return [W, H, high]; },
    };
  })();

  // The name is painted on the wall, as large as the window allows. The first words of the page stand under it.
  const poster = (function () {
    const WALL = 72; // cm behind the figure
    const KERN = -0.03; // letter spacing, in heights of the type
    const ruler = sheet(8, 8).g;
    let words = [], box = [0, 0, 1, 1], half = 1, painted = '';

    function width(text) {
      ruler.font = nameFont(100);
      return ruler.measureText(text).width / 100 + KERN * text.length;
    }
    function layout() {
      const first = camera.first, view = first.poster ? VIEWS.poster : VIEWS.top;
      const slope = view.half * max(1, view.need / first.shape);
      half = slope * (view.eye[2] + WALL) * first.shape; // half the window, in cm on the wall
      if (first.poster) { // two lines above the head
        const size = min(39, (half * 1.72) / width('Malviya')), wide = width('Malviya') * size, y = 150;
        words = [['Sourav', -wide / 2, y + size * 0.88, size], ['Malviya', -wide / 2, y, size]];
        box = [-wide / 2 - 4, y - size * 0.3, wide + 8, size * 2.05];
        return;
      }
      const gap = 19; // room for the head
      const share = mix(0.92, 0.8, clamp((first.shape - 1.6) / 0.6, 0, 1));
      const size = clamp((half * share - gap) / width('Malviya'), 14, 26), y = 118 + (26 - size) * 0.2; // not wider, or it would run behind the monitor
      const left = -gap - width('Sourav') * size, reach = max(-left, gap + width('Malviya') * size) + 6;
      words = [['Sourav', left, y, size], ['Malviya', gap, y, size]];
      box = [-reach, y - size * 0.35, reach * 2, size * 1.4];
      if (under.matches) standUnder(left, y, slope);
    }

    /** Places the first words between the name and the sleeve. */
    function standUnder(left, y, slope) {
      const [W, , high] = camera.size, { eye, at } = VIEWS.top, tilt = atan2(eye[1] - at[1], eye[2]);
      const inWindow = (px, py, pz) => { // for the camera of the first view
        const dy = py - eye[1], dz = eye[2] - pz, d = dz * cos(tilt) - dy * sin(tilt), u = dy * cos(tilt) + dz * sin(tilt);
        return [W / 2 + ((px / d / slope) * high) / 2, high / 2 - ((u / d / slope) * high) / 2];
      };
      const start = inWindow(left, y, -WALL), sleeve = inWindow(-34, 90, 4);
      root.style.setProperty('--intro-x', round(start[0]) + 'px');
      root.style.setProperty('--intro-y', round(start[1] + high * 0.045) + 'px');
      root.style.setProperty('--intro-w', round(max(170, sleeve[0] - start[0] - 8)) + 'px');
    }

    function paint() {
      const wide = min(2048, round((box[2] / half) * camera.size[0] * 0.62 * min(2, devicePixelRatio || 1))), key = [wide, ...box].join();
      if (key === painted) return;
      painted = key;
      const k = wide / box[2], { c, g } = sheet(wide, round(box[3] * k));
      g.fillStyle = '#000';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#fff';
      for (const [text, x, y, size] of words) {
        const base = (box[1] + box[3] - y) * k, spacing = KERN * size * k;
        let at = (x - box[0]) * k;
        g.font = nameFont(size * k);
        if ('letterSpacing' in g) {
          g.letterSpacing = spacing + 'px';
          g.fillText(text, at, base);
        } else {
          for (const letter of text) {
            g.fillText(letter, at, base);
            at += g.measureText(letter).width + spacing;
          }
        }
      }
      room.paint(c, box);
    }
    return { layout, paint, forget() { painted = ''; } };
  })();

  // ================================================================== figure
  const figure = (function () {
    const LAPTOP = [0, 86, 58], HEAD = [0, 113.5, -3], NECK = [0, 100, -2];
    const yaw = [0, 0], pitch = [0, 0], smile = [0.4, 0], brow = [0, 0], mouth = [0, 0]; // springs
    const gaze = [[0, 0], [118, 0], [200, 0]]; // the point the figure looks at, also on springs
    const keys = new Array(8).fill(1); // one for each finger: 0 when it goes down, 1 when it is back
    let mode = 'work', until = 2.2, blinkAt = 1.6, blink = 1, keyAt = 0, smileUntil = 0, typingUntil = 0;

    function press() {
      keys[floor(random() * 8)] = 0;
      if (mode === 'work') laptop.key();
    }

    /** What the figure is busy with: the visitor, the laptop or the monitor. */
    function choose(section, fresh) {
      if (section === 'projects') return 'screen';
      if (section === 'skills') return 'type';
      if (talk.busy) return 'you';
      if (section === 'contact') return typingUntil > clock ? 'type' : 'you';
      if (fresh) return 'you';
      if (clock < until) return mode === 'you' ? 'you' : 'work';
      const other = mode === 'work' ? 'you' : 'work';
      until = clock + (other === 'work' ? 5 + random() * 4 : 2.6 + random() * 2);
      return other;
    }

    /** How far the head turns for a point. It does most of the way ... */
    function angles(point, share) {
      const [dx, dy, dz] = point.map((q, k) => q - HEAD[k]);
      return [clamp(atan2(dx, dz) * share, -0.95, 0.95), clamp(-atan2(dy, hypot(dx, dz)) * share, -0.3, 0.42)];
    }
    /** ... and the eyes do the rest. */
    function look(point) {
      const turned = room.turnOf(now.yaw, now.pitch, now.roll);
      const eye = (s) => {
        const at = turned([3.8 * s, 13.4, 7.6]); // the eye, seen from the neck
        const d = room.inHead(point.map((q, k) => q - NECK[k] - at[k])), l = hypot(...d);
        const x = clamp(d[0] / l, -0.44, 0.44), y = clamp(d[1] / l, -0.4, 0.15); // up only a little: no staring from under the brows
        return [x, y, sqrt(max(0.1, 1 - x * x - y * y))];
      };
      now.eyeL = eye(-1);
      now.eyeR = eye(1);
    }

    function step(dt) {
      const { eye } = room.view, fresh = pointer.seen && clock - pointer.at < 5;
      mode = choose(camera.section, fresh);
      const you = mode === 'you', busy = mode === 'work' || mode === 'type';
      let to = [LAPTOP[0] + sin(clock * 1.9) * 6, LAPTOP[1], LAPTOP[2]];
      if (talk.glance) to = talk.glance === 'lamp' ? room.info.lamp.at : LAPTOP;
      else if (mode === 'screen') to = monitor.where(monitor.active);
      else if (you && !fresh) to = [eye[0], eye[1] - 2, eye[2]];
      else if (you) { // a point under the pointer, somewhere between the figure and the visitor
        const far = hypot(eye[0], eye[1] - HEAD[1], eye[2]) * 0.6, ray = camera.ray(pointer.x, pointer.y);
        to = eye.map((q, k) => q + ray[k] * far);
      }

      const point = gaze.map((s, k) => spring(s, to[k], you ? 13 : 9, dt)), [y, p] = angles(point, busy ? 0.6 : 0.72);
      const loud = talk.mouth();
      now.talk = clamp(spring(mouth, loud, 34, dt), 0, 1);
      now.yaw = spring(yaw, y, 5.5, dt) + sin(clock * 0.63) * 0.012; // never perfectly still
      now.pitch = spring(pitch, p + loud * 0.05, 5.5, dt) + sin(clock * 0.83 + 1) * 0.008;
      now.roll = -now.yaw * 0.1 + sin(clock * 0.41) * 0.012;
      look(point);

      if (clock > blinkAt) {
        blink = 0;
        blinkAt = clock + (random() < 0.18 ? 0.32 : 2.4 + random() * 3.6);
      }
      blink = min(1, blink + dt / 0.17);
      now.lid = max(0, -now.eyeL[1]) * 0.42 + sin(PI * blink) * 0.86; // the lids follow the eyes down
      now.smile = spring(smile, clock < smileUntil ? 1 : you ? 0.72 : 0.38, 6, dt);
      now.brow = spring(brow, clock < smileUntil ? 0.42 : loud * 0.3, 9, dt);
      now.breath = sin(clock * 1.55);

      if (busy && clock > keyAt) {
        press();
        keyAt = clock + (random() < 0.09 ? 0.5 + random() * 0.6 : 0.075 + random() * 0.12);
      }
      keys.forEach((k, i) => {
        keys[i] = min(1, k + dt / 0.15);
        now.fingers[i] = sin(PI * keys[i]) * 0.2;
      });
    }

    /** For visitors who paused the motion: the figure looks at the right thing and stays that way. */
    function still() {
      const point = { projects: monitor.where(1), skills: LAPTOP }[camera.section] || room.view.eye;
      [now.yaw, now.pitch] = angles(point, 0.68);
      Object.assign(now, { roll: 0, smile: 0.6, talk: 0, breath: 0, lid: 0 });
      look(point);
    }

    return {
      step,
      still,
      greet() {
        smileUntil = clock + 1.1;
        blinkAt = min(blinkAt, clock + 0.25);
      },
      type() {
        typingUntil = clock + 1.4;
        press();
      },
    };
  })();

  // ==================================================================== talk
  /** Click the figure and it says something: with a computer's voice on the first screen, and only in words everywhere else. */
  const talk = (function () {
    const LINES = { // the words, what to glance at, and the recording in sounds/
      top: [
        ['Hey! I’m Sourav. Come on in.', '', 'hello'],
        ['I’m a software engineer at Morningstar. Mostly Python, SQL, and a lot of rows.', 'laptop', 'work'],
        ['Try the lamp on my desk. It really works.', 'lamp', 'lamp'],
      ],
      projects: [
        ['Four projects. In each one, AI explains, and plain code decides.'],
        ['Point at a block on my screen. I’ll show you what it does.'],
      ],
      experience: [
        ['Some of the prices I work with are older than computers.', 'laptop'],
        ['There’s a one-page résumé at the bottom. Download it if you like.'],
      ],
      skills: [
        ['Pick a skill, and I’ll show you where I used it.'],
        ['Give me a second. Just one more line.'],
      ],
      contact: [
        ['Write to me. I’d like to hear from you.'],
        ['Type a message. It shows up on my screen.', 'laptop'],
      ],
    };
    const HELLO = 'Say hello'; // the invitation
    const bubble = $('#says'), heard = $('#heard'), told = {}; // told: how many lines were said in each section
    let started = false, turn = 0, since = 0, until = 0, timer = 0, rest = 0, look = '', asked = 0;
    let box = null, fits = ''; // where the bubble is, and for which words and width it was measured
    let rem = 16, wide = 0;

    function show(words) {
      bubble.textContent = words;
      bubble.classList.toggle('on', !!words);
      if (!words) box = null;
      wake();
    }
    const busy = () => sound.playing || clock < until;
    /** After the last word the bubble goes away, unless somebody got to it with the keyboard and may want more. */
    function endAfter(seconds) {
      clearTimeout(timer);
      timer = setTimeout(() => show(document.activeElement === bubble ? 'Go on' : ''), seconds * 1000);
    }

    async function say([words, glance = '', name = '']) {
      const mine = ++turn, reading = words.length * 0.062, loud = !!name && sound.open();
      started = true;
      since = clock;
      until = clock + reading;
      look = glance;
      sound.stop();
      show(words);
      heard.textContent = words;
      endAfter(reading + 1.6);
      if (!loud) return;
      const line = await sound.recording(name).catch(() => null); // no recording: the words are there anyway
      if (mine !== turn || !line || !sound.open()) return;
      since = clock;
      until = 0;
      endAfter(line.duration + 6); // in case there is no loudspeaker at all
      sound.play(line, () => endAfter(1.1));
    }
    function next() {
      if (!room) return;
      const { section } = camera, lines = LINES[section], n = told[section] || 0;
      told[section] = n + 1;
      figure.greet();
      say(lines[n % lines.length]);
    }

    /** On the first screen the bubble invites. After the first click, the figure has a word to say in the other sections too. */
    function follow(dt) {
      const { section, at } = camera, invite = section === 'top' && !told.top && at < 0.1 && now.reveal > 1.1;
      if (invite && !bubble.textContent) show(HELLO);
      if (!invite && bubble.textContent === HELLO) show('');
      if (sound.playing && at > 0.2) { // the voice stays on the first screen
        sound.stop();
        endAfter(0.2);
      }
      if (asked > clock && at < 0.05) {
        asked = 0;
        next();
      }
      if (!started) return;
      rest = abs(at - round(at)) < 0.03 && !busy() ? rest + dt : 0;
      if (rest > 0.7 && section !== 'top' && !told[section] && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) next();
    }

    /** The bubble stands beside the mouth where there is room for it, and under the chin where there isn't. */
    function place() {
      if (!bubble.textContent) return;
      const { section, frame, size: [W] } = camera, { free } = frame;
      if (W !== wide) {
        wide = W;
        rem = parseFloat(getComputedStyle(root).fontSize);
      }
      const mouth = camera.spot([0, 112, 9]), cheek = 11.5 * mouth.scale + 0.8 * rem, bar = 3.75 * rem;
      let side = 'none', most = min(20 * rem, free.w - 2 * rem);
      if (section !== 'projects' && section !== 'skills') { // there the figure is seen from behind
        const lamp = camera.spot(room.info.lamp.at), end = section === 'top' ? min(W, lamp.x - 9 * lamp.scale) : free.x + free.w;
        const right = end - mouth.x - cheek - 0.5 * rem, left = section === 'top' && under.matches ? 0 : mouth.x - cheek - 0.75 * rem;
        const least = bubble.textContent.length < 12 ? 6 * rem : 10.5 * rem;
        side = right > least ? 'right' : left > least ? 'left' : 'below';
        most = { right: min(15 * rem, right), left: min(15 * rem, left), below: most }[side];
      }
      const key = [bubble.textContent, round(most / 8), side].join();
      if (key !== fits) {
        fits = key;
        bubble.dataset.side = side;
        bubble.style.maxWidth = most + 'px';
        box = null;
      }
      const w = box ? box.w : bubble.offsetWidth, h = box ? box.h : bubble.offsetHeight;
      const x = { right: mouth.x + cheek, left: mouth.x - cheek - w, below: clamp(mouth.x - w / 2, rem, W - w - rem), none: free.x + max(rem, W * 0.03) }[side];
      const y = { right: mouth.y - h * 0.45, left: mouth.y - h * 0.45, below: mouth.y + 8 * mouth.scale + 0.9 * rem, none: bar + 0.9 * rem }[side];
      box = { x: round(x), y: round(max(bar, y)), w, h };
      if ('translate' in bubble.style) bubble.style.translate = `${box.x}px ${box.y}px`; // and "scale" lets it pop up
      else bubble.style.transform = `translate(${box.x}px, ${box.y}px)`;
    }

    bubble.textContent = ''; // the invitation comes back once the name is on the wall
    bubble.addEventListener('click', next);
    return {
      next, follow, place,
      /** How far the mouth is open: as far as the voice is loud. Without sound it moves as if there were a voice. */
      mouth() {
        if (sound.playing) return sound.level();
        return clock < until ? max(0, sin(clock * 19) * 0.45 + sin(clock * 7.3) * 0.3) : 0;
      },
      thank() { if (started) say(['Thanks! Talk soon.']); },
      /** For the jump box: says the next line as soon as the visitor is back on the first screen. */
      ask() {
        sound.open(true);
        asked = clock + 5;
        wake();
      },
      covers: (x, y) => !!box && x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h,
      get busy() { return busy(); },
      get shown() { return !!bubble.textContent; },
      get glance() { return busy() && clock > since + 0.3 && clock < since + 1.5 ? look : ''; },
    };
  })();

  // ================================================================= pointer
  const pointer = { x: 0, y: 0, at: 0, seen: false };
  const turn = { want: 0, now: 0, side: 0, lift: 0, rest: 0 }; // how far the visitor has turned the room, in radians

  (function () {
    const tip = $('#tip'), TAKEN = 'a, button, input, textarea, label, dialog, .words, .intro, .top';
    let from = null, moved = 0;
    const free = (e) => room && !(e.target.closest && e.target.closest(TAKEN));

    /** What stands under a point in the window: { lamp }, { face }, { bubble } or { block }. */
    function under(x, y) {
      const near = (p, r) => {
        const s = camera.spot(p);
        return s.z > 0 && hypot(x - s.x, y - s.y) < max(14, r * s.scale);
      };
      const face = near([0, 121, 0], 14);
      if (talk.covers(x, y)) return { bubble: true };
      if (camera.section === 'projects') {
        const k = monitor.meets(room.view.eye, camera.ray(x, y));
        return k >= 0 ? { block: k } : face ? { face } : {};
      }
      if (near(room.info.lamp.at, 9.5) || near([67, 99, 21], 5) || near([59, 75, 24], 8)) return { lamp: true };
      return face ? { face } : {};
    }

    function hover(e) {
      const inside = free(e), what = inside ? under(e.clientX, e.clientY) : {};
      root.dataset.over = inside ? Object.keys(what)[0] || 'room' : '';
      monitor.point('block' in what ? what.block : -1);
      tip.classList.toggle('on', !!(what.lamp || (what.face && !talk.shown)));
      if (what.lamp) tip.textContent = mood.dark ? 'Switch the lamp off' : 'Switch the lamp on';
      else if (what.face) tip.textContent = 'Talk to me';
      else return;
      tip.style.transform = `translate(${clamp(e.clientX + 16, 8, camera.size[0] - 180)}px, ${e.clientY + 20}px)`;
    }

    addEventListener('pointermove', (e) => {
      Object.assign(pointer, { x: e.clientX, y: e.clientY, at: clock, seen: true });
      if (!room) return;
      wake();
      if (!from) {
        if (e.pointerType === 'mouse') hover(e);
        return;
      }
      moved = max(moved, abs(e.clientX - from.x));
      if (moved < 5) return;
      turn.want = clamp(from.want - ((e.clientX - from.x) / camera.size[0]) * 1.9, -0.34, 0.34); // further, and the picture looks flat
      turn.rest = clock + 2.5; // after that the room turns back by itself
      root.classList.add('turning');
    }, { passive: true });

    addEventListener('pointerdown', (e) => {
      if (e.button || !free(e)) return;
      const what = under(e.clientX, e.clientY);
      if (what.face || what.bubble) sound.open(); // wake the loudspeaker while the finger is still down
      from = { x: e.clientX, y: e.clientY, want: turn.want };
      moved = 0;
    });

    function drop(e) {
      const tap = from && moved < 5 && e.type === 'pointerup' && hypot(e.clientX - from.x, e.clientY - from.y) < 6 && free(e);
      root.classList.remove('turning');
      from = null;
      if (!tap) return;
      const what = under(e.clientX, e.clientY);
      if (what.lamp) mood.turn();
      if (what.face || what.bubble) {
        tip.classList.remove('on');
        talk.next();
      }
      if (e.pointerType === 'mouse') return;
      monitor.point('block' in what ? what.block : -1);
      if (what.block >= 0) setTimeout(() => monitor.point(-1), 5000);
    }
    addEventListener('pointerup', drop);
    addEventListener('pointercancel', drop);
    document.addEventListener('pointerleave', () => {
      tip.classList.remove('on');
      monitor.point(-1);
    });
  })();

  // ==================================================================== loop
  const pace = { running: false, awake: 0, last: 0, frame: 0, drawn: false, slow: 0, row: 0, mean: 0, skip: 0, tried: 0, step: 1, scale: 1, settled: false };

  /** Something happened: draw at full speed for a while. */
  function wake() {
    pace.awake = clock + 9;
    if (!room || pace.running || document.hidden) return;
    pace.running = true;
    pace.last = 0;
    pace.drawn = false;
    requestAnimationFrame(tick);
  }

  function resize() {
    const [W, H] = camera.size, dense = min(devicePixelRatio || 1, 2);
    const k = min(1, sqrt(2.3e6 / (W * H * dense * dense))) * dense * pace.scale, w = round(W * k), h = round(H * k);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
  }

  /** On a slow graphics chip: fewer pixels rather than fewer frames. If that doesn't help, it wasn't the pixels. */
  function keepUp(gap, limit) {
    if (pace.settled || clock < 1.5 || pace.skip-- > 0) return; // the start is busy, and so are the first frames of a new size
    pace.row = gap > limit ? pace.row + 1 : 0; // one long frame may be a hiccup; many in a row mean it, and then: the slower, the sooner
    pace.slow = pace.row ? pace.slow + (pace.row > 4 ? min(gap, 250) / limit : 1) : max(0, pace.slow - 0.6);
    pace.mean = pace.mean ? mix(pace.mean, gap, 0.1) : gap;
    if (pace.slow < 40) return;
    const before = pace.scale, crawls = pace.mean > 90;
    if (!crawls && pace.tried && pace.mean > pace.tried * 0.92) {
      pace.scale /= pace.step;
      pace.settled = true;
    } else if (pace.scale > (crawls ? 0.5 : 0.6)) {
      pace.tried = pace.mean;
      pace.step = crawls ? 0.7 : 0.84;
      pace.scale *= pace.step;
    } else pace.settled = true;
    pace.slow = pace.mean = 0;
    pace.skip = 3;
    if (pace.scale !== before) resize();
  }

  /** The clock on the left wall shows the real time in Mumbai, and its second hand ticks. */
  function setHands() {
    const s = (Date.now() / 1000 + 19800) % 43200, beat = floor(s) - 1 + ramp(0, 0.14, s % 1);
    now.hour = (s / 43200) * 2 * PI;
    now.minute = ((s % 3600) / 3600) * 2 * PI;
    now.second = ((beat % 60) / 60) * 2 * PI;
  }

  function tick(time) {
    if (!room || document.hidden) {
      pace.running = false;
      return;
    }
    const gap = pace.last ? time - pace.last : 16, idle = clock > pace.awake, { cuts } = calm;
    if ((idle || cuts) && gap < 30 && pace.last) { // half the frames once nobody touches anything, or to save the battery
      requestAnimationFrame(tick);
      return;
    }
    if (pace.drawn && !idle) keepUp(gap, cuts ? 42 : beside.matches ? 21 : 30); // on a phone rather sharp than very smooth
    const dt = min(0.2, gap / 1000), before = now.night; // the true time, so that a slow phone shows no slow motion
    pace.last = time;
    pace.frame++;
    clock += dt;
    now.time = clock;
    now.night = mood.step(dt);
    now.reveal = calm.paused ? 1.15 : min(1.15, now.reveal + dt / 1.15); // the name is being painted
    setHands();

    const [W, , high] = camera.size, follow = pointer.seen && !cuts, ease = (rate) => 1 - exp(-dt * rate);
    if (clock > turn.rest) turn.want *= exp(-dt * 1.6);
    turn.now = mix(turn.now, turn.want, ease(9));
    turn.side = mix(turn.side, follow ? (pointer.x / W - 0.5) * 0.09 : 0, ease(4));
    turn.lift = mix(turn.lift, follow ? (pointer.y / high - 0.5) * 0.04 : 0, ease(4));
    camera.set(turn.now + turn.side, turn.lift);
    if (!room.cam) room.draw(); // the first frame: from now on there is a camera to ask

    talk.follow(dt);
    talk.place();
    if (calm.paused) figure.still();
    else figure.step(dt);
    const typing = laptop.step(dt);
    monitor.step(dt, camera.section === 'projects' || camera.section === 'top');
    const seen = camera.seen();
    const shade = pace.frame % (pace.scale < 0.5 ? 5 : 2) === 0 || before !== now.night || pace.frame < 4; // not in every frame
    if (seen) room.draw(shade, seen);
    pace.drawn = !!seen;
    if (calm.paused && !typing && before === now.night) {
      pace.running = false;
      return;
    }
    requestAnimationFrame(tick);
  }

  // ================================================================ projects
  const projects = (function () { // each one is on the monitor for the same time; pointing at one keeps it there
    const list = $$('.projects > li');
    let held = false;
    function show(i) {
      monitor.show(i);
      list.forEach((li, k) => li.classList.toggle('on', k === i));
      wake();
    }
    list.forEach((li, i) => {
      for (const type of ['pointerenter', 'focusin']) li.addEventListener(type, () => { held = true; show(i); });
      for (const type of ['pointerleave', 'focusout']) li.addEventListener(type, () => { held = false; });
    });
    monitor.onEnd(() => {
      if (!held && camera.section === 'projects') show((monitor.shown + 1) % list.length);
    });
    show(0);
    return { show, list };
  })();

  // ================================================================== skills
  (function () { // pick one, read where it was used
    const out = $('#used');
    const listed = (names) => (names.length < 2 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);
    let picked = null;
    for (const li of $$('.skills li')) {
      const name = li.textContent, places = li.dataset.in.split(', ');
      const button = el('button', { type: 'button', 'aria-pressed': 'false' }, name);
      const pick = () => {
        if (picked === button) return;
        if (picked) picked.setAttribute('aria-pressed', 'false');
        picked = button;
        button.setAttribute('aria-pressed', 'true');
        refill(out, el('b', {}, name), ': ' + listed(places).replace('My ', 'my ') + '.');
        laptop.say(name + '\n\n' + places.join('\n'), true);
        wake();
      };
      button.addEventListener('click', pick);
      button.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') pick(); });
      refill(li, button);
    }
  })();

  // ================================================================= contact
  const contact = (function () {
    let address = '';
    for (const node of $$('.mail')) { // never whole in the page's source, so a scraper finds nothing
      address = node.dataset.user + String.fromCharCode(64) + node.dataset.domain;
      node.textContent = address;
      if (node.tagName === 'A') node.href = 'mailto:' + address;
    }
    const form = $('#write'), fields = form.elements, note = $('#write-note'), small = $('#copy-address');
    const query = (values) => Object.entries(values).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');

    function draft() {
      const from = fields.from.value.trim();
      return {
        subject: fields.about.value + (from ? ', from ' + from : ''),
        body: fields.message.value.trim() + (from ? '\n\n' + from : ''),
      };
    }
    async function copy(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {
        const area = el('textarea', { style: 'position:fixed;opacity:0' });
        area.value = text;
        document.body.append(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        return ok;
      }
    }
    function compose() {
      const { subject, body } = draft();
      $('#gmail').href = 'https://mail.google.com/mail/?' + query({ view: 'cm', fs: 1, to: address, su: subject, body });
    }
    function mirror() { // what a visitor writes is on the laptop, and in the glasses
      const { subject, body } = draft();
      laptop.say(subject + '\n\n' + body);
      wake();
    }

    form.addEventListener('focusin', mirror);
    form.addEventListener('input', () => {
      compose();
      mirror();
      figure.type();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      location.href = 'mailto:' + address + '?' + query(draft());
      note.textContent = 'Your email app should be opening with the message ready. If nothing happened, use Gmail or copy the message.';
      figure.greet();
      talk.thank();
    });
    $('#copy-message').addEventListener('click', async () => {
      const { subject, body } = draft(), ok = await copy(`To: ${address}\nSubject: ${subject}\n\n${body}`);
      note.textContent = ok ? 'Copied, with the address and subject. Paste it anywhere.' : 'Your browser blocked copying. Select the text and copy it by hand.';
    });
    async function copyAddress() {
      small.textContent = (await copy(address)) ? 'Copied' : 'Couldn’t copy';
      setTimeout(() => { small.textContent = 'Copy address'; }, 2200);
    }
    small.addEventListener('click', copyAddress);
    for (const a of $$('[data-ask]')) { // "Ask for a demo": the message is ready when the visitor gets there
      a.addEventListener('click', () => {
        if (!fields.message.value.trim()) fields.message.value = `Hi Sourav, could you show me ${a.dataset.ask}?`;
        fields.about.value = 'Hello from your portfolio';
        compose();
      });
    }

    const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    const tell = () => { $('#clock').textContent = `It’s ${time.format(new Date()).toLowerCase().replace(/\s/, '\u00a0')} here in Mumbai.`; };
    tell();
    setInterval(tell, 20000);
    compose();
    return { copyAddress };
  })();

  const pause = (function () {
    const button = $('#pause');
    return function () {
      calm.paused = !calm.paused;
      root.classList.toggle('calm', calm.paused);
      button.textContent = calm.paused ? 'Start the motion again' : 'Pause the motion';
      wake();
    };
  })();
  $('#pause').addEventListener('click', pause);

  (function () { // only where the device asks for less motion: one press brings all of it back
    const button = $('#play');
    function show() {
      button.hidden = !calm.system.matches;
      $('span', button).textContent = calm.all ? 'Less motion' : 'Play motion';
      root.classList.toggle('all', calm.all);
      wake();
    }
    button.addEventListener('click', () => {
      calm.all = !calm.all;
      if (calm.all && calm.paused) pause();
      try {
        localStorage.motion = calm.all ? 'all' : '';
      } catch (e) {
        // a private window: fine, it just isn't remembered
      }
      show();
    });
    if (calm.system.addEventListener) calm.system.addEventListener('change', show);
    show();
  })();

  // ==================================================================== menu
  (function () { // on a phone the four links are behind one button
    const bar = $('.top'), button = $('#burger');
    let from = 0; // how far the page was scrolled when the menu was opened
    const isOpen = () => bar.classList.contains('open');
    function set(open) {
      bar.classList.toggle('open', open);
      button.setAttribute('aria-expanded', String(open));
      from = scrollY;
    }
    button.addEventListener('click', () => set(!isOpen()));
    bar.addEventListener('click', (e) => { if (isOpen() && (e.target === bar || e.target.closest('a'))) set(false); }); // the page behind it, or a link
    bar.addEventListener('focusout', (e) => { if (isOpen() && e.relatedTarget && !bar.contains(e.relatedTarget)) set(false); });
    addEventListener('scroll', () => { if (isOpen() && abs(scrollY - from) > 40) set(false); }, { passive: true });
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !isOpen()) return;
      set(false);
      button.focus();
    });
  })();

  // ================================================================ jump box
  (function () {
    const go = (id) => () => $(id).scrollIntoView();
    const visit = (url) => () => window.open(url, '_blank', 'noopener');
    const open = (li, i) => () => {
      if (beside.matches) go('#projects')();
      else li.scrollIntoView();
      projects.show(i);
      $('a', li).focus({ preventScroll: true });
    };
    const PLACES = [
      ['Projects', 'Section', go('#projects')],
      ['Experience', 'Section', go('#experience')],
      ['Skills', 'Section', go('#skills')],
      ['Write to me', 'Section', go('#contact')],
      ...projects.list.map((li, i) => [$('h3', li).textContent, 'Project', open(li, i)]),
      ['Copy my email address', 'Contact', () => { go('#contact')(); contact.copyAddress(); }],
      ['Switch the lamp on or off', 'The room', () => mood.turn()],
      ['Hear me say something', 'The room', () => { go('#top')(); talk.ask(); }],
      ['Turn the sound on or off', 'The room', () => sound.turn()],
      ['Pause or start the motion', 'The room', pause],
      ['Download my résumé', 'One page, PDF', () => $('a[download]').click()],
      ['GitHub', 'Opens a new tab', visit('https://github.com/souravmalviya')],
      ['LinkedIn', 'Opens a new tab', visit('https://www.linkedin.com/in/souravmalviya')],
    ];
    let box, input, list, rows = [], at = 0;

    function mark() {
      input.setAttribute('aria-activedescendant', rows.length ? 'place-' + at : '');
      if (!rows.length) return;
      Array.from(list.children).forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
      list.children[at].scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    function pick(i) {
      if (!rows[i]) return;
      box.close();
      rows[i][2]();
    }
    function row([name, group], i) {
      const point = () => { if (at !== i) { at = i; mark(); } };
      return el('li', { role: 'option', id: 'place-' + i, onclick: () => pick(i), onpointermove: point }, name, el('span', {}, group));
    }
    const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''); // "resume" finds "résumé"
    function draw() {
      const words = plain(input.value).trim().split(/\s+/);
      rows = PLACES.filter((p) => words.every((w) => plain(p[0] + ' ' + p[1]).includes(w)));
      at = clamp(at, 0, max(0, rows.length - 1));
      refill(list, ...rows.map(row));
      if (!rows.length) list.append(el('li', { class: 'none', role: 'option', 'aria-disabled': 'true' }, 'Nothing by that name. Try “projects” or “contact”.'));
      mark();
    }
    function build() {
      input = el('input', {
        role: 'combobox', 'aria-label': 'Jump to', 'aria-expanded': 'true', 'aria-controls': 'places', 'aria-autocomplete': 'list',
        placeholder: 'A section, a project, the lamp…', autocomplete: 'off', spellcheck: 'false',
      });
      list = el('ul', { id: 'places', role: 'listbox', 'aria-label': 'Places' });
      box = el('dialog', { class: 'palette', 'aria-label': 'Jump to', onclick: (e) => { if (e.target === box) box.close(); } }, input, list);
      input.addEventListener('input', () => {
        at = 0;
        draw();
      });
      input.addEventListener('keydown', (e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (e.key === 'Enter') { e.preventDefault(); pick(at); }
        if (!step || !rows.length) return;
        e.preventDefault();
        at = (at + step + rows.length) % rows.length;
        mark();
      });
      document.body.append(box);
    }
    function show() {
      if (!box) build();
      if (box.open) return box.close();
      input.value = '';
      at = 0;
      box.showModal();
      draw();
      input.focus();
    }
    $('#jump').addEventListener('click', show);
    if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#jump kbd').textContent = '⌘ K';
    addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      show();
    });
  })();

  // =================================================================== start
  function layout() {
    if (!camera.measure()) return;
    camera.note();
    poster.layout();
    if (!room) return;
    resize();
    poster.paint();
    wake();
  }

  const fonts = Promise.all([
    document.fonts.load('1000 100px Recursive', 'Sourav Malviya'),
    document.fonts.load('700 40px "Mona Sans"'),
    document.fonts.load('500 40px "Recursive Mono"'),
  ]).catch(() => 0); // then a system font does the painting

  /** The figure from the front, and its head from the other sides. */
  async function picture(path) {
    const image = new Image();
    image.src = window.FILES ? 'data:image/webp;base64,' + window.FILES[path] : path;
    await image.decode();
    return image;
  }

  let ready = 0, trouble = ''; // for the check below
  async function start() {
    const small = min(screen.width, screen.height) < 620;
    const [packed, figure, turned] = await Promise.all([read('room.bin'), picture('figure.webp'), picture('turned.webp')]);
    const opened = await window.Room.open(canvas, packed, { figure, turned, map: small ? 1536 : 2048 });
    await fonts;
    room = opened;
    now = room.now;
    now.reveal = scrollY > innerHeight * 0.5 ? 1.15 : -0.12;
    now.night = mood.level;
    laptop.redraw();
    monitor.redraw();
    poster.forget();
    root.classList.remove('flat');
    root.classList.add('live');
    ready = performance.now();
    trouble = '';
    layout();
  }
  function giveUp(reason) { // no WebGL, or an old browser: a picture of the room instead
    console.warn('The room could not be drawn, so the page shows a picture instead.', reason);
    trouble = String((reason && reason.message) || reason);
    room = null;
    root.classList.remove('live');
    root.classList.add('flat');
    layout();
  }

  const pictures = projects.list.map((li, i) => { // small screens and flat pages show each project's plan in the list itself
    const { c, paint } = monitor.picture(i);
    $('.flow', li).before(c); // at once, so that nothing moves when the fonts arrive
    return paint;
  });
  fonts.then(() => {
    pictures.forEach((paint) => paint());
    layout();
  });
  addEventListener('scroll', () => { camera.note(); wake(); }, { passive: true });
  addEventListener('touchstart', () => camera.touched(), { passive: true }); // it may start to scroll
  addEventListener('resize', layout);
  document.addEventListener('visibilitychange', wake);
  new ResizeObserver(layout).observe(document.body);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // so that it may come back
    room = null;
    root.classList.remove('live');
    setTimeout(() => { if (!room) giveUp('The graphics chip is gone.'); }, 3000);
  });
  canvas.addEventListener('webglcontextrestored', () => start().catch(giveUp));
  layout();
  start().catch(giveUp);

  if (location.search === '?check') { // to see on a phone itself what works there
    window.report = () => ({ gl: room && room.gl, trouble: trouble || (room && room.trouble), ready, frames: pace.frame, scale: pace.scale, paused: calm.paused });
    document.head.append(el('script', { src: 'check.js' }));
  }
})();
