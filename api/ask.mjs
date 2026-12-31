/* The figure answers a visitor's question.
 *
 *   GET   gives { able }: false when no key is set, and then the page doesn't offer it
 *   POST  a question, typed as { question, before: [[question, answer], ...], aloud }
 *         or spoken as a form with the fields voice (a recording), before and aloud
 *         gives one line of JSON after the other, each as soon as it is known:
 *         { heard }      only for a spoken question: what was understood, or "" for nothing
 *         { say, show }  the answer, and the part of the page that says more about it
 *         { voice }      only if aloud: a sentence of the answer as an MP3, in base64; one line for each
 *         { error }      it went wrong half way
 *
 * All of it goes through OpenRouter: one model writes down what was said, Claude Haiku answers, and one speaks. The key is
 * in the settings of the host, as OPENROUTER_API_KEY, and never reaches the page. Nothing a visitor says is stored or logged here. */
import { instructions } from './_notes.mjs';

const MODEL = 'anthropic/claude-haiku-5.5';
const EAR = 'openai/gpt-4o-mini-transcribe';
const MOUTH = 'microsoft/mai-voice-2.1-flash';
const VOICE = { english: 'en-IN-Dhruv:MAI-Voice-2.1-Flash', hindi: 'hi-IN-Dhruv:MAI-Voice-2.1-Flash' }; // one voice in two languages; the lines in sounds/ have it too
const NAMES = 'Sourav Malviya, Morningstar, StockScreener, Bilty, Faregate, Verity.'; // so that they are written right
const LONGEST = { question: 300, answer: 200, body: 5000 }; // in letters
const RECORDING = 700000; // bytes: fifteen seconds are about 60,000, on some phones 250,000
const KINDS = { webm: 'webm', mp4: 'm4a', 'x-m4a': 'm4a', ogg: 'ogg', wav: 'wav' }; // what browsers record
const MINUTE = 60000;
const LIMITS = [[15, MINUTE * 5], [50, MINUTE * 60 * 12]]; // for one visitor: so many questions in so much time
const EVERYBODY = [200, MINUTE * 60]; // the limit that really holds is the one on the key itself, see the README
const PLACE = /\[(projects|stockscreener|bilty|faregate|verity|experience|skills|contact|resume)\]/i;
const QUIET = 'I’d rather not go into that. Ask me about my work or my projects.';

const reply = (status, body) => new Response(body ? JSON.stringify(body) : null, {
  status,
  headers: { 'Cache-Control': 'no-store', ...(body && { 'Content-Type': 'application/json' }) },
});

/* Counted in memory: a new instance starts from nought. That stops a visitor who overdoes it, and forgets everybody soon. */
const asked = new Map();
let all = [];
function tooMany(who, now) {
  all = all.filter((t) => now - t < EVERYBODY[1]);
  const mine = (asked.get(who) || []).filter((t) => now - t < LIMITS[1][1]);
  if (all.length >= EVERYBODY[0] || LIMITS.some(([most, time]) => mine.filter((t) => now - t < time).length >= most)) return true;
  if (asked.size > 2000) asked.clear();
  asked.set(who, [...mine, now]);
  all.push(now);
  return false;
}

/** Only this page may ask, not one on another site. */
function fromHere(request) {
  try {
    return new URL(request.headers.get('origin')).host === request.headers.get('host');
  } catch (e) {
    return false;
  }
}

const text = (value, most) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');

const talkBefore = (list) => (Array.isArray(list) ? list : []).filter(Array.isArray).slice(-3)
  .map(([q, a]) => [text(q, LONGEST.question), text(a, LONGEST.answer)]).filter(([q, a]) => q && a);

/** The question, typed or spoken, or null if there is none. */
async function read(request) {
  try {
    if (Number(request.headers.get('content-length')) > RECORDING + LONGEST.body) return null;
    if (/^multipart\/form-data/i.test(request.headers.get('content-type'))) {
      const form = await request.formData(), voice = form.get('voice'), before = String(form.get('before') || '[]');
      const kind = KINDS[((voice && voice.type) || '').replace(/^(audio|video)\/|;.*$/g, '')];
      if (!kind || !voice.size || voice.size > RECORDING || before.length > LONGEST.body) return null;
      return { voice, kind, talk: talkBefore(JSON.parse(before)), aloud: form.get('aloud') === 'yes' };
    }
    const body = await request.text();
    if (body.length > LONGEST.body) return null;
    const { question, before, aloud } = JSON.parse(body), asks = text(question, LONGEST.question);
    return asks ? { asks, talk: talkBefore(before), aloud: aloud === true } : null;
  } catch (e) {
    return null;
  }
}

/** One request to OpenRouter. data_collection: only where nothing is kept for training. */
const call = (path, key, seconds, body) => fetch('https://openrouter.ai/api/v1/' + path, {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ provider: { data_collection: 'deny' }, ...body }),
  signal: AbortSignal.timeout(seconds * 1000),
});
const trouble = (response, wrong) => new Error(`OpenRouter ${response.status}: ${(wrong && wrong.message) || 'no answer'}`);

/** Writes down what was said. "" if there was nothing but noise: then the model repeats the names it was given. */
async function hear({ voice, kind }, key) {
  const data = Buffer.from(await voice.arrayBuffer()).toString('base64');
  const response = await call('audio/transcriptions', key, 12, { model: EAR, input_audio: { data, format: kind }, prompt: NAMES });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) throw trouble(response, result.error);
  const words = text(result.text, LONGEST.question), bare = (line) => line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return !bare(words) || (bare(words).includes(' ') && bare(NAMES).includes(bare(words))) ? '' : words;
}

const HINDI = /[\u0900-\u097f]|\b(hai|hain|hoon|kya|nahin?|mein|mujhe|karta)\b/i;
const OTHER = /[^\P{L}\p{Script=Latin}\p{Script=Devanagari}]/u; // letters the voice can't read
/** Says it, as an MP3 in base64. Without a voice the words are still there. */
async function speak(words, key) {
  if (OTHER.test(words)) return '';
  try {
    const response = await call('audio/speech', key, 12, { model: MOUTH, voice: HINDI.test(words) ? VOICE.hindi : VOICE.english, input: words, response_format: 'mp3' });
    if (!response.ok) throw trouble(response, (await response.json().catch(() => ({}))).error);
    return Buffer.from(await response.arrayBuffer()).toString('base64');
  } catch (e) {
    console.error('No voice. ' + e.message);
    return '';
  }
}

/** What fits the bubble: one paragraph, and whole sentences. */
function tidy(answer) {
  const line = answer.replace(/\[[^\]]*\]/g, ' ').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  if (line.length <= LONGEST.answer) return line;
  const cut = line.slice(0, LONGEST.answer), end = Math.max(...['. ', '! ', '? ', '। '].map((mark) => cut.lastIndexOf(mark)));
  return end > 60 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

async function answer({ asks, talk }, key) {
  const today = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const said = talk.flatMap(([q, a]) => [{ role: 'user', content: q }, { role: 'assistant', content: a }]);
  const response = await call('chat/completions', key, 15, {
    model: MODEL,
    max_tokens: 200,
    reasoning: { enabled: false }, // short questions, and somebody is waiting
    messages: [{ role: 'system', content: instructions(today) }, ...said, { role: 'user', content: asks }],
  });
  const result = await response.json().catch(() => ({})), choice = (result.choices || [])[0] || {}, wrong = result.error || choice.error;
  const { reasons, error_type: type = '' } = (wrong && wrong.metadata) || {};
  if (reasons || /refusal|content_policy/.test(type)) return { say: QUIET, show: '' }; // stopped before the model saw it
  if (!response.ok || wrong) throw trouble(response, wrong);
  const message = choice.message || {}, words = typeof message.content === 'string' ? message.content : '';
  if (message.refusal || choice.finish_reason === 'content_filter') return { say: QUIET, show: '' };
  const say = tidy(words), named = ['StockScreener', 'Bilty', 'Faregate', 'Verity'].filter((name) => say.includes(name));
  const show = (words.match(PLACE) || ['', named.length === 1 ? named[0] : ''])[1].toLowerCase(); // sometimes the model forgets that line
  if (!say) throw new Error('OpenRouter: an empty answer');
  return { say, show };
}

/** At most three parts, none of them only a word or two. */
function sentences(words) {
  const parts = [];
  for (const sentence of words.split(/(?<=[.!?।…])\s+(?=[\p{Lu}\p{Script=Devanagari}])/u)) {
    if (parts.length === 3 || (parts.length && parts[parts.length - 1].length < 25)) parts.push(`${parts.pop()} ${sentence}`);
    else parts.push(sentence);
  }
  return parts;
}

/** Everything that happens with a question, one after the other. */
async function* steps(question, key) {
  let { asks } = question;
  if (question.voice) {
    asks = await hear(question, key);
    yield { heard: asks };
    if (!asks) return;
  }
  const words = await answer({ ...question, asks }, key);
  yield words;
  if (!question.aloud) return;
  for (const part of sentences(words.say).map((sentence) => speak(sentence, key))) { // all at once, so that the first is there soon
    const voice = await part;
    if (!voice) return;
    yield { voice };
  }
}

/** Sends each step on its way as soon as it is done. If the first one fails, the whole answer is an error. */
async function send(todo) {
  const line = (step) => new TextEncoder().encode(JSON.stringify(step) + '\n'), first = await todo.next();
  return new Response(new ReadableStream({
    async start(out) {
      out.enqueue(line(first.value));
      try {
        for await (const step of todo) out.enqueue(line(step));
      } catch (e) {
        console.error(e.message);
        out.enqueue(line({ error: 'answer' }));
      }
      out.close();
    },
  }), { headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/x-ndjson' } });
}

export default {
  async fetch(request) {
    const key = process.env.OPENROUTER_API_KEY;
    if (request.method === 'GET') return reply(200, { able: !!key });
    if (request.method !== 'POST') return reply(405, { error: 'method' });
    if (!key) return reply(503, { error: 'off' });
    if (!fromHere(request)) return reply(403, { error: 'origin' });
    const question = await read(request);
    if (!question) return reply(400, { error: 'question' });
    if (tooMany(request.headers.get('x-forwarded-for') || 'somebody', Date.now())) return reply(429, { error: 'many' });
    try {
      return await send(steps(question, key));
    } catch (e) {
      console.error(e.message);
      return reply(502, { error: 'answer' });
    }
  },
};
