// Reads a share tip as people really write them, in English, Hindi or both, and looks up what happened to such trades.
// Everything happens in the browser: the text of the tip is never sent anywhere.

// ---------- Which company? ----------
// Names people use in messages. The right side is the symbol on NSE.
const ALSO = {
  sbi: "SBIN", "state bank": "SBIN", "एसबीआई": "SBIN", "स्टेट बैंक": "SBIN", ril: "RELIANCE", "रिलायंस": "RELIANCE", "टाटा स्टील": "TATASTEEL", "टाटा मोटर्स": "TMPV", "tata motors": "TMPV", "टाटा पावर": "TATAPOWER",
  "टीसीएस": "TCS", "इंफोसिस": "INFY", "इन्फोसिस": "INFY", infosys: "INFY", "एचडीएफसी बैंक": "HDFCBANK", "hdfc bank": "HDFCBANK", "आईसीआईसीआई बैंक": "ICICIBANK", "icici bank": "ICICIBANK", "आईटीसी": "ITC", "अडानी पोर्ट्स": "ADANIPORTS",
  "अडानी पावर": "ADANIPOWER", "अडानी एंटरप्राइजेज": "ADANIENT", "यस बैंक": "YESBANK", "yes bank": "YESBANK", "वोडाफोन": "IDEA", "वोडाफोन आइडिया": "IDEA", "vodafone idea": "IDEA", vodafone: "IDEA", "ज़ोमैटो": "ETERNAL", "जोमैटो": "ETERNAL",
  zomato: "ETERNAL", "सुजलॉन": "SUZLON", suzlon: "SUZLON", "एलआईसी": "LICI", lic: "LICI", "मारुति": "MARUTI", maruti: "MARUTI", "पेटीएम": "PAYTM", paytm: "PAYTM", "भेल": "BHEL", "ओएनजीसी": "ONGC", "कोल इंडिया": "COALINDIA",
  "एनटीपीसी": "NTPC", "पीएनबी": "PNB", "एचएएल": "HAL", "इरेडा": "IREDA", "आईआरएफसी": "IRFC", "आरवीएनएल": "RVNL", "airtel": "BHARTIARTL", "एयरटेल": "BHARTIARTL", hul: "HINDUNILVR", "m and m": "M&M", "bse ltd": "BSE", "bse limited": "BSE", mahindra: "M&M", "l and t": "LT",
  "larsen": "LT", "bajaj finance": "BAJFINANCE", "बजाज फाइनेंस": "BAJFINANCE", "axis bank": "AXISBANK", "kotak bank": "KOTAKBANK", "sun pharma": "SUNPHARMA", "jio finance": "JIOFIN", "jio financial": "JIOFIN", swiggy: "SWIGGY", nykaa: "NYKAA",
};
// First words that many companies share, or that are ordinary words, so they do not name a company alone
const COMMON = new Set("the india indian bharat hindustan national united global first bank new power finance capital industries international tata adani bajaj aditya birla jsw godrej general standard union central south state sun star prime max one best next life home city smart future time gold silver steel energy green blue royal super mega great asian modern sky speciality specialty small buy sell hold target stop call put profit share stock stocks market today only free join group tip tips trade trading available wealth investment invest super excel vision alert special service services portfolio demat account news order orders return returns trust festival diwali year month week offer trend momentum support level resistance chart breakout rocket sagar sunil raja rama ganga strong value growth income".split(" "));
// Symbols that are also ordinary words, so they count only in capital letters
const WORDS = new Set("idea trent sail gail bel acc well sky focus data time money gold power coffee tips next smart best life good safe sure the and for buy sell sl target max hit day now all call put free join hold book fast easy accuracy pakka premium".split(" "));

const ENDING = / (limited|ltd|corporation|corp|company|co)( (limited|ltd))?$/;
const LEGAL = /\b(limited|ltd|the|company|co|corporation|corp|india|industries|of)\b\.?/g;
const plain = text => ` ${text.normalize("NFC").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()} `;

/** The Indian companies, ready to be looked for. `companies` comes with the biggest first. */
export function prepare(companies) {
  const list = [], bySymbol = new Map();
  for (const company of companies) {
    if (company.country !== "in") continue;
    const nick = company.symbol.replace(/\.(NS|BO)$/, ""), name = plain(company.name).trim().replace(/^the /, "").replace(ENDING, ""), start = name.split(" ").slice(0, 2), short = plain(name.replace(LEGAL, " ")).trim(), words = short.split(" ");
    if (!bySymbol.has(nick)) bySymbol.set(nick, company);
    list.push({ company, nick, name, short, start: start.length > 1 && !/^(of|and)$/.test(start[1]) && !(COMMON.has(start[0]) && COMMON.has(start[1])) ? start.join(" ") : "", two: words.length > 1 ? words.slice(0, 2).join(" ") : "", first: words[0] });
  }
  return { list, bySymbol };
}

/** The companies that a text may mean, best guess first. */
export function findCompanies(text, { list, bySymbol }) {
  const low = plain(text), tokens = new Set(text.split(/[^A-Za-z0-9&-]+/).filter(Boolean)), lowTokens = new Set(low.trim().split(" ")), found = new Map();
  const add = (company, score) => { if (company && score > (found.get(company) ?? 0)) found.set(company, score); };
  const prices = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number), fits = company => prices.some(value => value > company.price * 0.7 && value < company.price * 1.4);
  for (const [words, nick] of Object.entries(ALSO)) if (low.includes(` ${words} `)) add(bySymbol.get(nick), 100 + words.length);
  let place = 0;
  for (const { company, nick, name, short, start, two, first } of list) {
    const size = 1 - place++ / list.length;                     // between equals the bigger company wins
    if (tokens.has(nick) && nick.length > 1 && /[A-Z]/.test(nick)) add(company, 95 + size);
    else if (nick.length > 3 && !WORDS.has(nick.toLowerCase()) && !COMMON.has(nick.toLowerCase()) && lowTokens.has(nick.toLowerCase())) add(company, 85 + size);
    else if (nick.length > 2 && lowTokens.has(nick.toLowerCase()) && fits(company)) add(company, 75 + size);      // "sail 150" is the share, "sail" alone is not
    if (name.length > 4 && !WORDS.has(name) && !COMMON.has(name) && low.includes(` ${name} `)) add(company, 92 + name.length / 10 + size);
    else if (short.length > 4 && !COMMON.has(short) && !WORDS.has(short) && low.includes(` ${short} `)) add(company, 88 + short.length / 10 + size);
    else if (start.length > 6 && low.includes(` ${start} `)) add(company, 82 + start.length / 10 + size);
    else if (two.length > 6 && low.includes(` ${two} `)) add(company, 80 + two.length / 10 + size);
    else if (first.length > 4 && !COMMON.has(first) && !WORDS.has(first) && lowTokens.has(first)) add(company, 50 + size);
  }
  return [...found].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([company]) => company);
}

// ---------- Prices, time and promises ----------
const LABELS = [
  ["stop", /^(sl|s\/l|stop|stoploss|stop-loss|stopp?los+|स्टॉप|स्टॉपलॉस|स्टाप|स्टॉप-लॉस)$/], ["target", /^(target|targets|tgt|tgts|trgt|tg|tp|tp\d|t\d|trg|upside|लक्ष्य|टारगेट|टार्गेट|टॅरगेट)$/],
  ["entry", /^(buy|buying|entry|enter|cmp|accumulate|add|kharid\p{L}*|lelo|sell|short|selling|bech\p{L}*|खरीद[\p{L}\p{M}]*|ख़रीद[\p{L}\p{M}]*|बेच[\p{L}\p{M}]*)$/u],
  ["skip", /^(lot|lots|qty|quantity|paid|fee|fees|call|whatsapp|contact|accuracy|accurate|confirm\p{L}*|sure|guarantee\p{L}*|capital|invest\p{L}*|amount|joining|members?|seats?|slots?)$/u],
];
// Words such as "at" say nothing when they stand between "target" and its price
const WEAK = /^(at|@|near|around|above|abv|below|blw|range|price|le|lo|पर|भाव)$/;
const GOES_TO = /^(jayega|jaega|jaayega|jayegi|jaegi|jaane|hoga|hogi|tak|aayega|aaega|जाएगा|जायेगा|जाएगी|होगा|तक|आएगा)$/;
const UNITS = [[/^(min|mins|minutes?|hours?|hrs?|ghante|घंटे)$/, 0], [/^(days?|din|दिन|दिनों)$/, 1], [/^(weeks?|wk|wks|hafte|hafta|हफ्ते|हफ्ता|हफ़्ते|सप्ताह)$/, 5], [/^(months?|mth|mahine|mahina|महीने|महीना|माह)$/, 21], [/^(years?|yrs?|saal|साल|वर्ष)$/, 250]];
const STYLES = [[/\b(intraday|intra day|today only|aaj hi|same day)\b|इंट्राडे|आज ही/, 1], [/\b(btst|stbt|tomorrow|kal tak)\b|कल तक/, 1], [/\b(this week|is hafte)\b|इस हफ्ते/, 5], [/\bswing\b/, 10], [/\bshort ?term\b/, 20], [/\b(this month|is mahine)\b|इस महीने/, 20], [/\b(long ?term|multibagger|multi bagger|investment pick)\b|मल्टीबैगर/, 250]];
const DIGITS = "०१२३४५६७८९";

/** Splits "500,520" into two prices but keeps "1,25,071" as one, by what fits the price of the share. */
function numbers(raw, price) {
  const whole = Number(raw.replace(/,/g, "")), parts = raw.split(",").map(Number), fits = value => value > price * 0.2 && value < price * 5;
  return raw.includes(",") && price && !fits(whole) && parts.every(fits) ? parts : [whole];
}

/** What a tip says: buy or sell, at which prices, for how long, and what it promises. `price` is the share's price now. */
export function readTip(text, price) {
  const clean = [...text].map(letter => (DIGITS.includes(letter) ? DIGITS.indexOf(letter) : letter)).join("").toLowerCase().replace(/[‐-―]/g, "-").replace(/stop[\s-]*loss/g, "stoploss").replace(/स्टॉप[\s-]*लॉस/g, "स्टॉपलॉस").replace(/s\s*\/\s*l\b/g, "sl");
  const found = { entry: [], target: [], stop: [], targetPercent: [], stopPercent: [] };
  let label = null, used = true, days = null, times = null, sureness = null;
  const items = clean.match(/\d+(?:,\d+)*(?:\.\d+)?|[\p{L}\p{M}]+\d?|@|%/gu) || [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i], next = items[i + 1];
    if (!/^\d/.test(item)) {
      const hit = LABELS.find(([, words]) => words.test(item));
      if (hit) [label, used] = [hit[0], false];
      else if (WEAK.test(item) && (used || !label)) [label, used] = ["entry", false];
      continue;
    }
    if (item.replace(/\D/g, "").length > 7) continue;            // a phone number
    const unit = next && UNITS.find(([words]) => words.test(next));
    if (unit) { days = Math.max(1, Math.round(Number(item) * unit[1])); continue; }
    if (next === "x") { times = Number(item); continue; }
    if (next === "%") {
      const value = Number(item), after = items.slice(i + 2, i + 5).join(" "), before = items.slice(Math.max(0, i - 2), i).join(" ");
      if (/sure|accura|guarant|pakka|confirm|success|winning|पक्का|गारंटी|सही/.test(`${before} ${after}`)) sureness = Math.max(sureness ?? 0, value);
      else if (label === "stop") found.stopPercent.push(value);
      else if (/profit|return|upside|gain|up\b|munafa|fayda|मुनाफा|फायदा|रिटर्न/.test(`${before} ${after}`) || label === "target") found.targetPercent.push(value);
      continue;
    }
    const values = numbers(item, price);
    if (GOES_TO.test(next ?? "") && label !== "stop") { found.target.push(...values); continue; }
    if (/^(ka|se|का|से)$/.test(next ?? "") && label !== "stop") { found.entry.push(...values); continue; }
    if (label === "skip") continue;
    used = true;
    if (label) found[label].push(...values);
    else if (price && Math.abs(values[0] / price - 1) < 0.3) found.entry.push(values[0]);
  }
  if (/\b(double|doubl\w*|dugna|doguna)\b|दोगुना|दुगना|डबल/.test(clean)) times ??= 2;
  if (/\b(triple|tiguna)\b|तिगुना/.test(clean)) times ??= 3;
  for (const [words, length] of STYLES) if (days === null && words.test(clean)) days = length;

  const near = values => values.filter(value => price && value > price * 0.1 && value < price * 10);
  let targets = near(found.target).concat(price ? found.targetPercent.map(value => price * (1 + value / 100)) : []);
  if (!targets.length && times && price) targets = [price * times];
  const entry = near(found.entry)[0] ?? null, stop = near(found.stop)[0] ?? (found.stopPercent.length && price ? price * (1 - found.stopPercent[0] / 100) : null);
  // The prices show the direction better than the words: "sell at target 500" is still a tip to buy
  const says = /\b(sell|short|bech\w*)\b|बेच/.test(clean) && !/\b(buy|kharid\w*|le ?lo)\b|खरीद|ख़रीद/.test(clean), from = entry ?? price;
  const way = stop && targets.length ? (targets[0] < stop ? -1 : 1) : says && targets.length && targets[0] < from ? -1 : 1;
  targets = [...new Set(targets)].sort((a, b) => way * (a - b));
  return { way, entry, targets, stop, days, sureness, option: isOption(text), flags: promises(text) };
}

/** Options and futures are another game, which daily share prices cannot judge. */
export const isOption = text => /\d\s*([Cc][Ee]|PE)\b/.test(text)                   // "pe" in small letters is Hindi for "at"
  || /\b(call|put) option|\bfut(ure)?s?\b|\b(bank ?|fin ?)?nifty\b.{0,25}\b\d{4,5}\b|\boptions? (trade|tip|call|buy)|\b(buy|trade) options?\b/i.test(text);

const FLAGS = [
  ["sure", /\b(100\s*%|guarant\w*|sure ?shot|sure|pakka|jackpot|confirm(ed)?|no risk|risk ?free|zero risk|no loss)\b|100\s*%|गारंटी|गारंटीड|पक्का|जैकपॉट|कोई रिस्क नहीं/i],
  ["hurry", /\b(hurry|last chance|only today|limited (seats?|slots?|time)|fast|jaldi|urgent|before it'?s too late|don'?t miss|last \d+ (seats?|slots?))\b|जल्दी|आखिरी मौका|मौका मत/i],
  ["inside", /\b(operator|inside(r)? (news|info\w*)|big (news|player|order)|secret|upper circuit|circuit to circuit|andar ki khabar)\b|ऑपरेटर|अंदर की खबर|अपर सर्किट/i],
  ["join", /\b(join|vip|premium (group|channel|member\w*)|paid (group|service|calls?)|t\.me|telegram|wa\.me|chat\.whatsapp|dm me|contact|call me)\b|https?:\/\/|\+?\d[\d\s-]{9,}\d|ज्वाइन|जॉइन/i],
  ["money", /\b(profit sharing|share profit|handle your (account|demat)|demat (account )?(id|password)|otp|password|upi|paytm me|gpay|phonepe|registration fee|joining fee|\.apk|download (our|the) app)\b|ओटीपी|पासवर्ड|यूपीआई/i],
  ["huge", /\b(double|triple|multi ?bagger|\d+x|10x|crorepati|lakhpati|paisa double)\b|दोगुना|डबल|मल्टीबैगर|करोड़पति/i],
];
/** Which warning signs the words of a tip show, with the words themselves. */
export const promises = text => FLAGS.flatMap(([name, words]) => { const hit = text.match(words); return hit ? [{ name, words: hit[0].trim() }] : []; });

// ---------- What really happened to such trades ----------
/** Where a value lies between the steps of a list: the two steps around it and how far it is between them. */
function between(steps, value) {
  if (value <= steps[0]) return [0, 0, 0];
  const last = steps.length - 1;
  if (value >= steps[last]) return [last, last, 0];
  const high = steps.findIndex(step => step >= value), low = high - 1;
  return [low, high, Math.log(value / steps[low]) / Math.log(steps[high] / steps[low])];
}

/**
 * How trades like this one ended. Distances are in the share's usual daily move, so a calm and a jumpy share can be compared.
 * Returns parts of 1: target first, stop loss first and time up, and the average result before costs.
 */
export function outcome(history, { way, price, target, stop, days, move }) {
  const table = history[way > 0 ? "buy" : "sell"], at = history.days.findIndex(one => one >= days), time = at < 0 ? history.days.length - 1 : at;
  const up = way * (target / price - 1) / move, down = stop ? way * (1 - stop / price) / move : Infinity, noStop = history.stops.length - 1;
  const [a, b, p] = between(history.targets, up), [c, d, q] = down === Infinity ? [noStop, noStop, 0] : between(history.stops.slice(0, -1), down);
  const [hit, stopped, result] = [0, 1, 2].map(i => (table[time][a][c][i] * (1 - p) + table[time][b][c][i] * p) * (1 - q) + (table[time][a][d][i] * (1 - p) + table[time][b][d][i] * p) * q);
  return { hit, stopped, open: Math.max(0, 1 - hit - stopped), result: result * move, days: history.days[time], up, down, beyond: up > history.targets.at(-1) };
}

/** How a saved tip has ended so far, from the daily prices after it was saved. Both on one day counts as the stop loss. */
export function judge(tip, chart, today) {
  const after = chart ? chart.dates.map((date, i) => i).filter(i => chart.dates[i] > tip.day) : [];
  for (const [passed, i] of after.entries()) {
    if (passed >= tip.days) break;
    if (tip.stop && (tip.way > 0 ? chart.low[i] <= tip.stop : chart.high[i] >= tip.stop)) return { state: "stop", day: chart.dates[i], result: tip.way * (tip.stop / tip.price - 1) };
    if (tip.way > 0 ? chart.high[i] >= tip.target : chart.low[i] <= tip.target) return { state: "target", day: chart.dates[i], result: tip.way * (tip.target / tip.price - 1) };
  }
  if (after.length >= tip.days) return { state: "over", day: chart.dates[after[tip.days - 1]], result: tip.way * (chart.close[after[tip.days - 1]] / tip.price - 1) };
  return { state: "running", day: today, left: tip.days - after.length, result: chart && after.length ? tip.way * (chart.close[after.at(-1)] / tip.price - 1) : 0 };
}
