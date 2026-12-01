import { GoogleGenAI } from '@google/genai';

const parseExplicitPayerExpense = (sentence) => {
  const match = sentence.match(/^\s*(.+?)\s+paid\s+(?:₹\s*)?(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?|inr)?\s+for\s+(.+?)\s*$/i);
  if (!match) return null;

  const amount = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const description = match[3].trim();
  const payer = match[1].trim();
  const category = /\b(bus|buses|cab|taxi|train|metro|flight|airfare|uber|ola|rickshaw|auto|fuel|petrol|toll|parking|fare)\b/i.test(description)
    ? 'Travel'
    : 'Other';

  return {
    amount,
    people: 1,
    each: amount,
    paidBy: /^(i|me|myself|you)$/i.test(payer) ? 'You' : payer,
    description,
    category,
  };
};

export async function POST(req) {
  try {
    const { sentence } = await req.json();
    if (typeof sentence !== 'string' || !sentence.trim()) {
      return Response.json({ error: 'An expense description is required' }, { status: 400 });
    }
    const explicitPayerExpense = parseExplicitPayerExpense(sentence);
    if (explicitPayerExpense) return Response.json(explicitPayerExpense);

    if (!process.env.GEMINI_API_KEY) {
      return Response.json({ error: 'GEMINI_API_KEY is missing' }, { status: 500 });
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const prompt =
    'Convert the plain-English expense sentence into a bill split. ' +
    'Return ONLY strict JSON with exactly these keys: ' +
    'amount (number), people (whole number), each (number), ' +
    'paidBy (string), description (short expense title), and category (string).\n\n' +
    'Category must be exactly one of Travel, Food, Entertainment, Stationery, or Other. ' +
    'If the sentence starts with one of these category names or uses it as a #tag, assign that category and omit the category word or tag from description. ' +
    'If no category is specified but the expense clearly involves transport (such as a bus, cab, taxi, train, metro, flight, or fare), use Travel. ' +
    'If no category is specified and no category can be inferred, use Other.\n\n' +
    'People is the total number sharing the expense, including the user. ' +
    'When the user says "with N friends", interpret N as the total number sharing, including the user. ' +
    'For example, "with 3 friends" means 3 people total: You and 2 other members. ' +
    '"Just me" means 1 person: You. ' +
    'For a short entry with a title followed by a number, treat the final number as the amount and the preceding words as the description. ' +
    'Count named people only when they share the expense. ' +
    'Calculate each as amount divided by people and round to 2 decimal places.\n\n' +
    'Paid-by rules: When the sentence says an expense is split with friends or named people, ' +
    'assume all those participants paid jointly. For unnamed friends, include the count ' +
    'in paidBy, such as "You and 2 friends". For named participants, list their names. ' +
    'If the sentence explicitly says one person paid, use only that person as paidBy. ' +
    'If no one else is specified as payer and there is no joint split, use "You".\n\n' +
    'Examples:\n' +
    '- "Dinner 1200" -> ' +
    '{"amount":1200,"people":1,"each":1200,"paidBy":"You","description":"Dinner","category":"Other"}\n' +
    '- "Food: Dinner 1200" -> ' +
    '{"amount":1200,"people":1,"each":1200,"paidBy":"You","description":"Dinner","category":"Food"}\n' +
    '- "Bus 40" -> ' +
    '{"amount":40,"people":1,"each":40,"paidBy":"You","description":"Bus","category":"Travel"}\n' +
    '- "Dinner cost 1200, split with 2 friends" -> ' +
    '{"amount":1200,"people":3,"each":400,"paidBy":"You and 2 friends","description":"Dinner","category":"Other"}\n' +
    '- "Popcorn for 400 with 3 friends" -> ' +
    '{"amount":400,"people":3,"each":133.33,"paidBy":"You and 2 friends","description":"Popcorn","category":"Other"}\n' +
    '- "Just me, lunch was 800" -> ' +
    '{"amount":800,"people":1,"each":800,"paidBy":"You","description":"Lunch","category":"Other"}\n' +
    '- "Dinner for 1200, split among me, Raj and Priya" -> ' +
    '{"amount":1200,"people":3,"each":400,"paidBy":"You, Raj, and Priya","description":"Dinner","category":"Other"}\n' +
    '- "Raj paid 900 for dinner split among me, Raj and Priya" -> ' +
    '{"amount":900,"people":3,"each":300,"paidBy":"Raj","description":"Dinner","category":"Other"}\n\n' +
    '- "test userB paid 40 for water bottle" -> ' +
    '{"amount":40,"people":1,"each":40,"paidBy":"test userB","description":"water bottle","category":"Other"}\n\n' +
    'No markdown or extra words. ' +
    '- "paid 600 for the movie, split 3 ways" -> ' +
    '{"amount":600,"people":3,"each":200,"paidBy":"You and 2 friends","description":"Movie","category":"Other"}\n' +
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