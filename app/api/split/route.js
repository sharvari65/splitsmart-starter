import { GoogleGenAI } from '@google/genai';

export async function POST(req) {
  try {
    const { sentence } = await req.json();
    if (!process.env.GEMINI_API_KEY) {
      return Response.json({ error: 'GEMINI_API_KEY is missing' }, { status: 500 });
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const prompt =
    'Convert the plain-English expense sentence into a bill split. ' +
    'Return ONLY strict JSON with exactly these keys: ' +
    'amount (number), people (whole number), each (number), ' +
    'paidBy (string), and description (short expense title).\n\n' +
    'People is the total number sharing the expense, including the user. ' +
    '"Split with 2 friends" means 3 people total: You and 2 friends. ' +
    '"Just me" means 1 person: You. ' +
    'Count named people only when they share the expense. ' +
    'Calculate each as amount divided by people and round to 2 decimal places.\n\n' +
    'Paid-by rules: When the sentence says an expense is split with friends or named people, ' +
    'assume all those participants paid jointly. For unnamed friends, include the count ' +
    'in paidBy, such as "You and 2 friends". For named participants, list their names. ' +
    'If the sentence explicitly says one person paid, use only that person as paidBy. ' +
    'If no one else is specified as payer and there is no joint split, use "You".\n\n' +
    'Examples:\n' +
    '- "Dinner cost 1200, split with 2 friends" -> ' +
    '{"amount":1200,"people":3,"each":400,"paidBy":"You and 2 friends","description":"Dinner"}\n' +
    '- "Just me, lunch was 800" -> ' +
    '{"amount":800,"people":1,"each":800,"paidBy":"You","description":"Lunch"}\n' +
    '- "Dinner for 1200, split among me, Raj and Priya" -> ' +
    '{"amount":1200,"people":3,"each":400,"paidBy":"You, Raj, and Priya","description":"Dinner"}\n' +
    '- "Raj paid 900 for dinner split among me, Raj and Priya" -> ' +
    '{"amount":900,"people":3,"each":300,"paidBy":"Raj","description":"Dinner"}\n\n' +
    'No markdown or extra words. ' +
    '- "paid 600 for the movie, split 3 ways" -> ' +
    '{"amount":600,"people":3,"each":200,"paidBy":"You and 2 friends","description":"Movie"}\n' +
    'Sentence: "' + sentence + '"';
    // The free AI can be busy — try up to 3 times before giving up.
    // me, raj and priya had dinner for 1200
    let response;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: prompt,
          config: { responseMimeType: 'application/json' },
        });
        break;
      } catch (e) {
        if (attempt === 3) throw e;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    const text = (response.text || '').trim().replace(/^```json\s*|\s*```$/g, '');
    return Response.json(JSON.parse(text));
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}