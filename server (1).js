import express from 'express';
import { YemotRouter } from 'yemot-router2';

const { GEMINI_API_KEY, SECRET, ALLOWED_PHONES = '', PORT = 3000 } = process.env;
if (!GEMINI_API_KEY || !SECRET) throw new Error('חסר GEMINI_API_KEY או SECRET בהגדרות');
if (!/^[A-Za-z0-9]+$/.test(SECRET)) throw new Error('SECRET חייב להכיל רק אותיות באנגלית ומספרים');

const allowed = ALLOWED_PHONES.split(',').map(p => p.trim()).filter(Boolean);
const MODEL = 'gemini-3.8-flash';

const SYSTEM = `אתה עוזר קולי בקו טלפון לציבור חרדי. ענה בעברית, בלשון נקייה ומכבדת.
התשובה מוקראת בטלפון: עד ארבעה משפטים קצרים, בלי רשימות, סימנים או קישורים.
אל תעסוק ברכילות, בתרבות חילונית, בענייני צניעות או בערעור על האמונה. אמור בנימוס שאינך עוסק בכך.
אל תפסוק הלכה. הפנה לרב.
בשאלה רפואית הפנה לרופא. בכל חשש לסכנת חיים אמור מיד לחייג 101.
אל תמציא מקורות או עובדות. אם אינך יודע, אמור זאת.`;

const router = YemotRouter({ timeout: '5m', uncaughtErrorHandler: e => console.error(e.message), defaults: { removeInvalidChars: true } });
async function askGemini(history) {
  const today = new Date().toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    signal: AbortSignal.timeout(40000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: `${SYSTEM}\nהתאריך היום: ${today}` }] },
      contents: history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      tools: [{ google_search: {} }],
      generationConfig: { maxOutputTokens: 2000, thinkingConfig: { thinkingLevel: 'low' } }
    })
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.filter(p => p.text && !p.thought).map(p => p.text).join(' ').trim();
}

const say = data => [{ type: 'text', data }];

router.get('/', async call => {
  if (allowed.length && !allowed.includes(call.values.ApiPhone)) {
    return call.id_list_message(say('המספר שלך אינו מורשה להשתמש בקו'));
  }
  const history = [];
  let prompt = 'שלום וברכה, אנא אמרו את השאלה';

  for (let turn = 0; turn < 10; turn++) {
    const question = await call.read(say(prompt), 'stt', {
      use_records_recognition_engine: true,
      block_typing: undefined, // נדרש בגלל באג בספרייה
      quiet_max: 3,
      max_length: 30
    });
    if (!question || question === 'None') {
      prompt = 'לא שמעתי, אנא אמרו שוב';
      continue;
    }
    history.push({ role: 'user', content: question });
    let answer;
    try {
      answer = await askGemini(history);
      if (!answer) throw new Error('empty answer');
      history.push({ role: 'assistant', content: answer });
    } catch (err) {
      console.error(err.message);
      history.pop();
      answer = 'אירעה תקלה, נסו שוב';
    }
    prompt = `${answer.replace(/[*#\n]/g, ' ')} לשאלה נוספת דברו כעת`;
  }
  return call.id_list_message(say('תודה ולהתראות'));
});

const app = express();
app.use(`/${SECRET}`, router.asExpressRouter ?? router);
app.listen(PORT, () => console.log(`הקו פעיל בפורט ${PORT}`));
