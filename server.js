import express from 'express';
import { YemotRouter } from 'yemot-router2';

const { GEMINI_API_KEY, YEMOT_TOKEN, SECRET, ALLOWED_PHONES = '', PORT = 3000 } = process.env;
if (!GEMINI_API_KEY || !SECRET) throw new Error('חסר GEMINI_API_KEY או SECRET בהגדרות');
if (!/^[A-Za-z0-9]+$/.test(SECRET)) throw new Error('SECRET חייב להכיל רק אותיות באנגלית ומספרים');
if (!YEMOT_TOKEN) throw new Error('חסר YEMOT_TOKEN בהגדרות');

const allowed = ALLOWED_PHONES.split(',').map(p => p.trim()).filter(Boolean);
const MODEL = 'gemini-3.5-flash-lite';

const SYSTEM = `אתה עוזר קולי בקו טלפון לציבור חרדי. ענה בעברית, בלשון נקייה ומכבדת.
התשובה מוקראת בטלפון: עד ארבעה משפטים קצרים, בלי רשימות, סימנים או קישורים.
אל תעסוק ברכילות, בתרבות חילונית, בענייני צניעות או בערעור על האמונה. אמור בנימוס שאינך עוסק בכך.
אל תפסוק הלכה. הפנה לרב.
בשאלה רפואית הפנה לרופא. בכל חשש לסכנת חיים אמור מיד לחייג 101.
אל תמציא מקורות או עובדות. אם אינך יודע, אמור זאת.
השאלות מגיעות כהקלטות קוליות. ענה ישר לתוכן. אם לא שמעת דיבור ברור, בקש לחזור על השאלה.`;

const router = YemotRouter({ timeout: '5m', uncaughtErrorHandler: e => console.error(e.message), defaults: { removeInvalidChars: true } });

async function askGemini(history) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: history,
      generationConfig: { maxOutputTokens: 1000 }
    })
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.filter(p => p.text && !p.thought).map(p => p.text).join(' ').trim();
}

const yemot = (action, params) =>
  fetch(`https://www.call2all.co.il/ym/api/${action}?${new URLSearchParams({ token: YEMOT_TOKEN, ...params })}`, { signal: AbortSignal.timeout(15000) });

async function getRecording(path) {
  const what = path.startsWith('ivr') ? path : `ivr2:/${path.replace(/^\/+/, '')}`;
  const res = await yemot('DownloadFile', { path: what });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.subarray(0, 4).toString() !== 'RIFF') {
    throw new Error(`Yemot download ${what}: ${res.status} ${buf.subarray(0, 300).toString()}`);
  }
  yemot('FileAction', { action: 'delete', what }).catch(e => console.error(e.message));
  return buf.toString('base64');
}

const say = data => [{ type: 'text', data }];

router.get('/', async call => {
  if (allowed.length && !allowed.includes(call.values.ApiPhone)) {
    return call.id_list_message(say('המספר שלך אינו מורשה להשתמש בקו'));
  }
  const history = [];
  let prompt = 'שלום וברכה, אמרו את השאלה ובסיום הקישו סולמית';

  for (let turn = 0; turn < 10; turn++) {
    const path = await call.read(say(prompt), 'record', {
      file_name: `q${Date.now()}`,
      no_confirm_menu: true,
      max_length: 30
    });
    let answer;
    try {
      const data = await getRecording(path);
      history.push({ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data } }] });
      answer = await askGemini(history);
      if (!answer) throw new Error('empty answer');
      history.push({ role: 'model', parts: [{ text: answer }] });
    } catch (err) {
      console.error(err.message);
      if (history.at(-1)?.role === 'user') history.pop();
      answer = 'אירעה תקלה, נסו שוב';
    }
    prompt = `${answer.replace(/[*#\n]/g, ' ')} לשאלה נוספת דברו ובסיום הקישו סולמית`;
  }
  return call.id_list_message(say('תודה ולהתראות'));
});

const app = express();
app.use(`/${SECRET}`, router.asExpressRouter ?? router);
app.listen(PORT, () => console.log(`הקו פעיל בפורט ${PORT}`));
