import express from 'express';
import { YemotRouter } from 'yemot-router2';
import Anthropic from '@anthropic-ai/sdk';

const { ANTHROPIC_API_KEY, SECRET, ALLOWED_PHONES = '', PORT = 3000 } = process.env;
if (!ANTHROPIC_API_KEY || !SECRET) throw new Error('חסר ANTHROPIC_API_KEY או SECRET בקובץ .env');

const allowed = ALLOWED_PHONES.split(',').map(p => p.trim()).filter(Boolean);
const ai = new Anthropic({ timeout: 20000, maxRetries: 0 });

const SYSTEM = `אתה עוזר קולי בקו טלפון לציבור חרדי. ענה בעברית, בלשון נקייה ומכבדת.
התשובה מוקראת בטלפון: עד ארבעה משפטים קצרים, בלי רשימות, סימנים או קישורים.
אל תעסוק ברכילות, בתרבות חילונית, בענייני צניעות או בערעור על האמונה. אמור בנימוס שאינך עוסק בכך.
אל תפסוק הלכה. הפנה לרב.
בשאלה רפואית הפנה לרופא. בכל חשש לסכנת חיים אמור מיד לחייג 101.
אל תמציא מקורות או עובדות. אם אינך יודע, אמור זאת.`;

const router = YemotRouter({ timeout: '5m', uncaughtErrorHandler: e => console.error(e.message), defaults: { removeInvalidChars: true } });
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
      const res = await ai.messages.create({
        model: 'claude-haiku-5-5',
        max_tokens: 1000,
        system: SYSTEM,
        messages: history
      });
      answer = res.content.filter(b => b.type === 'text').map(b => b.text).join(' ').trim();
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
