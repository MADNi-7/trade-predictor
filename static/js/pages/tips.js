// Tip ka sach: paste a share tip from WhatsApp or Telegram, and see how such trades really ended in 20 years of NSE prices.
import { change, count, day, direction, longDay, money, percent, rupees, shortName, signedRupees, todayInIndia } from "../format.js";
import { choice, make, section, table } from "../dom.js";
import { calmly, follow } from "../live.js";
import { quote, read, readQuant, readWorld, save, saved } from "../store.js";
import { findCompanies, judge, outcome, prepare, readTip } from "../tips.js";
import { companyLink } from "./world.js";

const REGISTER = "https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=14";
const STUDY = "https://www.sebi.gov.in/media-and-notifications/press-releases/sep-2024/updated-sebi-study-reveals-93-of-individual-traders-incurred-losses-in-equity-fando-between-fy22-and-fy24-aggregate-losses-exceed-1-8-lakh-crores-over-three-years_86906.html";
const SITE = "madni-7.github.io/trade-predictor/#/tips";
const EXAMPLES = ["🔥 BUY TATA STEEL above 162 🔥 Target 175/185 SL 158. 100% SURE SHOT, 5 days. Join our VIP group!!", "रिलायंस खरीदें, लक्ष्य 1300, स्टॉप लॉस 1200, 10 दिन", "Suzlon multibagger hai bhai, 3 mahine me paisa double, guaranteed"];
const TIMES = { 1: ["1 day", "1 दिन"], 3: ["3 days", "3 दिन"], 5: ["1 week", "1 हफ़्ता"], 10: ["2 weeks", "2 हफ़्ते"], 20: ["1 month", "1 महीना"], 60: ["3 months", "3 महीने"] };
const AMOUNT = 10000;

// Everything the answer says, in English and in Hindi
const SAY = {
  en: {
    understood: "What the tip says", company: "Share", other: "Not this share? Type its name", buy: "Buy", sell: "Sell first, buy back later", target: "Target", stop: "Stop loss", none: "none", time: "Time", now: "price now",
    headline: (hits, way) => `About ${hits} of 100 such tips reached the target first`, hit: "Target reached first", stopped: "Stop loss hit first", open: "Neither, time was up",
    average: amount => `Average result on ${rupees(AMOUNT)}, after costs`, basis: trades => `Counted from ${count(trades)} trades in the 1,000 busiest NSE shares since 2006, also those that later failed. Shares are compared by how much they usually move in a day.`,
    move: (up, down, usual) => `This target is ${up} away${down ? ` and the stop loss ${down}` : ""}. The share usually moves ${usual} in a day.`,
    claim: (said, real) => `The message promises ${said}. History says ${real} of 100.`, promise: real => `The message sounds certain. History says ${real} of 100.`,
    passed: "The share has already passed this target, so the tip is too late.", late: (entry, now) => `The tip says ${entry}, but the price is ${now} now. Bhaav counts from the price now.`, below: "The stop loss is already behind the price, so this trade would end at once.",
    noTarget: "The tip gives no target price. A tip without a target and a stop loss can never be proved wrong, and that is a bad sign. Add a target to see the chances.",
    noTime: "The tip gives no time, so Bhaav took one month. Change it above.", noStop: "The tip gives no stop loss. Without one a fall has no end.", long: "Bhaav has counted only up to 3 months, so this is for 3 months.", far: "This target is further away than almost any share moves in that time.",
    small: "This share is not among the 1,000 that trade the most, so Bhaav has no fair numbers for it. Be extra careful: small, quiet shares are the easiest to push up with tips and then to sell to those who believed them.",
    score: (score, word) => `Its quant score today is ${score} of 100: ${word}.`, strong: "one of the stronger shares", middle: "an average share", weak: "one of the weakest shares, and those usually did worse",
    signs: "Warning signs in the message", noSigns: "No typical scam words in the message. That does not make it a good tip.",
    flags: { sure: "Nobody can be sure about a share. SEBI does not allow anyone to promise returns.", hurry: "Hurry is a trick, so that you do not think.", inside: "Trading on inside news is illegal. If it were true, they would not tell you.", join: "It wants you in a group or on the phone. That is how paid tip and fake app scams begin.", money: "Never share an OTP or password, and never pay into someone’s personal account.", huge: "Very few shares double quickly. This promise is made to make you greedy." },
    register: "Check the sender in SEBI’s official register", registerNote: "Only registered research analysts and advisers may give tips for money.",
    reply: "Send the truth back to the group", copy: "Copy", copied: "Copied", whatsapp: "Open WhatsApp",
    message: ({ name, hits, stops, way, target, stop, time, result }) => `Tip check: ${way > 0 ? "buy" : "sell"} ${name}, target ${target}${stop ? `, stop loss ${stop}` : ""}, ${time}.\nOut of 100 such trades on NSE, about ${hits} reached the target first${stop ? ` and ${stops} hit the stop loss first` : ""}.\nAverage result after costs on ${rupees(AMOUNT)}: ${result}.\nCheck any tip free: ${SITE}`,
    keep: "Remember this tip and see if it comes true", from: "Who sent it? (a name or group)", keepIt: "Remember it", kept: "Remembered. Come back later to see how it ended.",
    option: "This is an options or futures tip. Bhaav cannot check those, because their price depends on much more than the share. What is known:", study: "93 of 100 people lost money in futures and options from 2022 to 2024, about ₹2 lakh each on average. That is from a study of more than 1 crore traders by SEBI.", studyLink: "Read SEBI’s study",
    unknown: "Bhaav did not find an Indian share in this message. Type its name below, or check the spelling.",
  },
  hi: {
    understood: "टिप क्या कहती है", company: "शेयर", other: "यह शेयर नहीं? नाम लिखें", buy: "खरीदें", sell: "पहले बेचें, बाद में खरीदें", target: "टारगेट", stop: "स्टॉप लॉस", none: "नहीं दिया", time: "समय", now: "अभी का भाव",
    headline: hits => `ऐसी 100 टिप में से लगभग ${hits} में टारगेट पहले आया`, hit: "टारगेट पहले आया", stopped: "स्टॉप लॉस पहले लगा", open: "दोनों नहीं, समय खत्म",
    average: () => `${rupees(AMOUNT)} पर औसत नतीजा, खर्च काटकर`, basis: trades => `2006 से NSE के 1,000 सबसे ज़्यादा चलने वाले शेयरों के ${count(trades)} सौदों से गिना गया। इनमें वे कंपनियां भी हैं जो बाद में डूब गईं। शेयरों की तुलना उनकी रोज़ की चाल से की गई है।`,
    move: (up, down, usual) => `टारगेट ${up} दूर है${down ? ` और स्टॉप लॉस ${down}` : ""}। यह शेयर एक दिन में आम तौर पर ${usual} चलता है।`,
    claim: (said, real) => `मैसेज ${said} का वादा करता है। इतिहास कहता है: 100 में से ${real}।`, promise: real => `मैसेज पक्का होने का दावा करता है। इतिहास कहता है: 100 में से ${real}।`,
    passed: "शेयर इस टारगेट से आगे जा चुका है, यानी टिप देर से आई है।", late: (entry, now) => `टिप में ${entry} लिखा है, पर भाव अभी ${now} है। भाव यहां अभी के दाम से गिनता है।`, below: "भाव स्टॉप लॉस के पार जा चुका है, यानी यह सौदा तुरंत खत्म हो जाएगा।",
    noTarget: "टिप में टारगेट नहीं है। बिना टारगेट और स्टॉप लॉस वाली टिप कभी गलत साबित नहीं हो सकती, और यह बुरा संकेत है। संभावना देखने के लिए टारगेट भरें।",
    noTime: "टिप में समय नहीं है, इसलिए एक महीना माना गया। ऊपर बदल सकते हैं।", noStop: "टिप में स्टॉप लॉस नहीं है। उसके बिना गिरावट की कोई सीमा नहीं।", long: "भाव ने सिर्फ 3 महीने तक गिना है, इसलिए यह 3 महीने के लिए है।", far: "इतने समय में लगभग कोई शेयर इतनी दूर नहीं जाता।",
    small: "यह शेयर सबसे ज़्यादा चलने वाले 1,000 शेयरों में नहीं है, इसलिए भाव के पास सही आंकड़े नहीं हैं। खास सावधान रहें: छोटे शेयरों को टिप से ऊपर चढ़ाकर भरोसा करने वालों को बेच देना सबसे आसान है।",
    score: (score, word) => `आज इसका क्वांट स्कोर 100 में से ${score} है: ${word}।`, strong: "मज़बूत शेयरों में से एक", middle: "औसत शेयर", weak: "सबसे कमज़ोर शेयरों में से एक, जो आम तौर पर पीछे रहे",
    signs: "मैसेज में खतरे के संकेत", noSigns: "मैसेज में ठगी वाले आम शब्द नहीं हैं। इससे टिप अच्छी नहीं हो जाती।",
    flags: { sure: "शेयर के बारे में कोई पक्का नहीं हो सकता। SEBI किसी को मुनाफे की गारंटी देने की इजाज़त नहीं देता।", hurry: "जल्दी कराना एक चाल है, ताकि आप सोचें नहीं।", inside: "अंदर की खबर पर सौदा करना गैरकानूनी है। सच होती तो वे आपको नहीं बताते।", join: "यह आपको ग्रुप या फोन पर बुलाना चाहता है। पैसे वाली टिप और नकली ऐप की ठगी ऐसे ही शुरू होती है।", money: "OTP या पासवर्ड कभी न दें, और किसी के निजी खाते में पैसे न भेजें।", huge: "बहुत कम शेयर जल्दी दोगुने होते हैं। यह वादा लालच जगाने के लिए है।" },
    register: "भेजने वाले को SEBI की सूची में देखें", registerNote: "पैसे लेकर टिप सिर्फ SEBI में दर्ज लोग दे सकते हैं।",
    reply: "ग्रुप को सच भेजें", copy: "कॉपी करें", copied: "कॉपी हो गया", whatsapp: "WhatsApp खोलें",
    message: ({ name, hits, stops, way, target, stop, time, result }) => `टिप का सच: ${name} ${way > 0 ? "खरीदें" : "बेचें"}, टारगेट ${target}${stop ? `, स्टॉप लॉस ${stop}` : ""}, ${time}।\nNSE पर ऐसे 100 सौदों में से लगभग ${hits} में टारगेट पहले आया${stop ? ` और ${stops} में स्टॉप लॉस पहले लगा` : ""}।\nखर्च काटकर ${rupees(AMOUNT)} पर औसत नतीजा: ${result}।\nकोई भी टिप मुफ्त जांचें: ${SITE}`,
    keep: "यह टिप याद रखें और देखें कि सच निकली या नहीं", from: "किसने भेजी? (नाम या ग्रुप)", keepIt: "याद रखें", kept: "याद रख लिया। बाद में आकर देखें कि क्या हुआ।",
    option: "यह ऑप्शन या फ्यूचर की टिप है। भाव इसे नहीं जांच सकता, क्योंकि इनका दाम शेयर के अलावा कई बातों पर चलता है। पर इतना पता है:", study: "2022 से 2024 में फ्यूचर और ऑप्शन में 100 में से 93 लोगों ने पैसा खोया, औसतन लगभग ₹2 लाख। यह SEBI ने 1 करोड़ से ज़्यादा लोगों के सौदों से पता किया।", studyLink: "SEBI की रिपोर्ट पढ़ें",
    unknown: "इस मैसेज में कोई भारतीय शेयर नहीं मिला। नीचे नाम लिखें, या स्पेलिंग देखें।",
  },
};

/** 100 dots: how 100 tips like this one ended. */
function hundred({ hits, stops }) {
  return make("div.hundred", { role: "img", "aria-label": `${hits} of 100 reached the target first, ${stops} the stop loss` },
    Array.from({ length: 100 }, (_, i) => make(`i.${i < hits ? "gain" : i < hits + stops ? "loss" : "open"}`)));
}

const costOf = place => 2 * (0.002 + 0.004 * Math.min(1, place ? place / 1000 : 1));       // buying and selling, as in quant.py
const last = { text: "", language: saved("tipLanguage", "en") };                           // remembered while the app is open

export default async function tips(_, signal) {
  const [{ companies, charts }, history, quant] = await Promise.all([readWorld(), read("tips"), readQuant().catch(() => null)]), ready = prepare(companies);
  const scores = new Map((quant?.newest.shares ?? []).map(row => [row[0], { score: row[1], place: row[2], move: row[3] }]));
  const answer = make("div", { "aria-live": "polite" }), diary = make("div"), priceOf = company => quote(company.symbol.replace(/\.NS$/, ""))?.price ?? company.price;
  let tip = null;                                            // what is on screen: the company and the numbers, which can be corrected

  // ---------- The answer ----------
  const draw = () => {
    if (!tip) return answer.replaceChildren();
    const say = SAY[last.language], { read: found, company } = tip, rupee = value => money(value, "INR");
    const signs = section(say.signs, found.flags.length ? make("ul.signs", found.flags.map(({ name, words }) => make("li", make("b", `“${words}”`), " ", say.flags[name]))) : make("p", say.noSigns),
      make("p", make("a", { href: REGISTER, rel: "noopener" }, say.register), `. ${say.registerNote}`));
    if (found.option) return answer.replaceChildren(section(say.understood, make("p", say.option), make("p.verdict", say.study), make("p", make("a", { href: STUDY, rel: "noopener" }, say.studyLink))), signs);

    const other = make("input.search", { type: "search", placeholder: say.other, "aria-label": say.other, onchange: event => {
      const [better] = findCompanies(event.target.value.replace(/^\p{Ll}/u, letter => letter.toUpperCase()), ready);
      if (better) { tip = { ...tip, company: better, read: readTip(tip.text, priceOf(better)) }; tip.target = tip.read.targets[0] ?? null; tip.stop = tip.read.stop; draw(); }
    } });
    if (!company) return answer.replaceChildren(section(say.understood, make("p", say.unknown), make("p", other)), ...(found.flags.length ? [signs] : []));

    const price = priceOf(company), { way, target, stop } = tip, facts = scores.get(company.symbol), time = history.days.find(one => one >= tip.days) ?? history.days.at(-1), words = TIMES[time][last.language === "hi" ? 1 : 0];
    const field = (label, node) => make("label.pick", make("span", label), node);
    const number = (name, value) => make("input", { type: "number", inputMode: "decimal", step: "any", min: 0, value: value === null ? "" : Number(value.toFixed(2)), placeholder: say.none, onchange: event => { tip[name] = Number(event.target.value) || null; draw(); } });
    const pickTime = make("select", { onchange: event => { tip.days = Number(event.target.value); tip.timeGiven = true; draw(); } }, history.days.map(one => make("option", { value: one, selected: one === time }, TIMES[one][last.language === "hi" ? 1 : 0])));
    const understood = section(say.understood,
      make("p.big", make("a", { href: companyLink(company) }, shortName(company.name)), make("small", ` ${way > 0 ? say.buy : say.sell}, ${say.now} ${rupee(price)}`)),
      make("div.filters", field(say.target, number("target", target)), field(say.stop, number("stop", stop)), field(say.time, pickTime), other),
      tip.read.targets.length > 1 && make("p.note", tip.read.targets.map(value => make("button.plain", { type: "button", "aria-pressed": value === target, onclick: () => { tip.target = value; draw(); } }, rupee(value)))));
    follow([company], signal);

    const notes = [];
    if (found.entry && Math.abs(found.entry / price - 1) > 0.02) notes.push(say.late(rupee(found.entry), rupee(price)));
    if (!facts) return answer.replaceChildren(understood, section("", make("p.verdict", say.small)), signs);
    if (!target) return answer.replaceChildren(understood, section("", make("p.verdict", say.noTarget)), signs);
    if (way * (target / price - 1) <= 0) return answer.replaceChildren(understood, section("", make("p.verdict", say.passed)), signs);
    if (stop && way * (1 - stop / price) <= 0) return answer.replaceChildren(understood, section("", make("p.verdict", say.below)), signs);

    const real = outcome(history, { way, price, target, stop, days: tip.days, move: facts.move }), hits = Math.round(real.hit * 100), stops = Math.round(real.stopped * 100), net = (real.result - costOf(facts.place)) * AMOUNT;
    if (!tip.timeGiven) notes.push(say.noTime);
    if (tip.days > history.days.at(-1)) notes.push(say.long);
    if (!stop) notes.push(say.noStop);
    if (real.beyond) notes.push(say.far);
    notes.push(say.score(facts.score, facts.score >= 67 ? say.strong : facts.score > 33 ? say.middle : say.weak));
    const few = hits < 1 ? (last.language === "hi" ? "1 से कम" : "fewer than 1") : hits, sure = found.sureness ? say.claim(`${found.sureness}%`, few) : found.flags.some(flag => flag.name === "sure") ? say.promise(few) : null;
    const result = section("", make("h1.verdict-line", say.headline(few)), sure && make("p.verdict", sure),
      make("div.odds", hundred({ hits, stops }), table(["", ""], [[make("span.key-gain", say.hit), `${few}`], ...(stop ? [[make("span.key-loss", say.stopped), `${stops}`]] : []), [make("span.key-open", say.open), `${Math.max(0, 100 - hits - stops)}`], [say.average(), make(`b.${direction(Math.round(net))}`, signedRupees(net))]], "odds-table")),
      make("p", say.move(percent(Math.abs(target / price - 1), 1), stop && percent(Math.abs(stop / price - 1), 1), percent(facts.move, 1))),
      ...notes.map(note => make("p", note)), make("p.note", say.basis(history.trades)));

    const message = say.message({ name: shortName(company.name), hits: few, stops, way, target: rupee(target), stop: stop && rupee(stop), time: words, result: signedRupees(net) }), copied = make("span", { role: "status" });
    const reply = section(say.reply, make("p.message", message),
      make("p", make("button.solid", { type: "button", onclick: async () => { try { await navigator.clipboard.writeText(message); copied.textContent = ` ${say.copied}`; } catch { copied.textContent = ""; getSelection().selectAllChildren(reply.querySelector(".message")); } } }, say.copy), " ",
        make("a.plain.button", { href: `https://wa.me/?text=${encodeURIComponent(message)}`, rel: "noopener", target: "_blank" }, say.whatsapp), copied));
    const from = make("input", { type: "text", maxLength: 40, placeholder: say.from, "aria-label": say.from, value: tip.from ?? "" }), done = make("p.note", { role: "status" });
    const keep = section(say.keep, make("div.filters", from, make("button.solid", { type: "button", onclick: () => {
      save("tips", [{ id: Date.now(), symbol: company.symbol, way, price, target, stop, days: time, day: todayInIndia(), from: from.value.trim() || "?", chance: real.hit }, ...saved("tips", [])]);
      done.textContent = say.kept; drawDiary();
    } }, say.keepIt)), done);
    answer.replaceChildren(understood, result, signs, reply, keep);
  };

  // ---------- The tips you saved, and how they ended ----------
  const drawDiary = async () => {
    const list = saved("tips", []);
    if (!list.length) return diary.replaceChildren();
    const find = symbol => companies.find(company => company.symbol === symbol), states = { target: "Came true", stop: "Hit the stop loss", over: "Time is up", running: "Still running" };
    const judged = await Promise.all(list.map(async one => ({ one, company: find(one.symbol), end: judge(one, charts.has(one.symbol) ? await read(`world/charts/${encodeURIComponent(one.symbol)}`).catch(() => null) : null, todayInIndia()) })));
    const senders = new Map();
    for (const { one, end } of judged) {
      const about = senders.get(one.from) ?? senders.set(one.from, { all: 0, ended: 0, right: 0, hoped: 0 }).get(one.from);
      about.all++;
      if (end.state !== "running") { about.ended++; about.right += end.state === "target"; about.hoped += one.chance; }
    }
    diary.replaceChildren(section("The tips you saved",
      table(["Who", "Tips", "Ended", "Came true", "Luck alone would give"], [...senders].map(([name, about]) => [name, String(about.all), String(about.ended), about.ended ? `${about.right} of ${about.ended}` : "–", about.ended ? `${about.hoped.toFixed(1)} of ${about.ended}` : "–"]), "senders"),
      table(["Tip", "Target", "Stop loss", "How it stands", ""], judged.map(({ one, company, end }) => [
        make("div", company ? make("a", { href: companyLink(company) }, shortName(company.name)) : one.symbol, make("small", `${one.from}, ${day(one.day)} at ${money(one.price, "INR")}`)), money(one.target, "INR"), one.stop ? money(one.stop, "INR") : "–",
        make("div", make("b", states[end.state]), make("small", end.state === "running" ? `${end.left} market days left, ${change(end.result)} so far` : `${change(end.result)}, ${longDay(end.day)}`)),
        make("button.plain", { type: "button", "aria-label": "Forget this tip", onclick: () => { save("tips", saved("tips", []).filter(other => other.id !== one.id)); drawDiary(); } }, "✕")]), "tips-table"),
      make("p.note", "Saved only in this browser. Judged with daily prices from the day after you saved it. If both prices were reached on one day, it counts as the stop loss. “Luck alone” is what the history of such trades would give, so a good tipster must do better than that over many tips.")));
  };

  // ---------- The page ----------
  const box = make("textarea", { rows: 5, maxLength: 2000, value: last.text, placeholder: "Paste the message here, in English or Hindi", "aria-label": "The tip" });
  const check = () => {
    last.text = box.value;
    const [company] = findCompanies(box.value, ready), found = readTip(box.value, company && priceOf(company));
    tip = box.value.trim() ? { text: box.value, company, read: found, way: found.way, target: found.targets[0] ?? null, stop: found.stop, days: found.days || 20, timeGiven: found.days !== null } : null;
    draw();
  };
  const start = () => { check(); answer.scrollIntoView({ behavior: "smooth", block: "start" }); };
  if (last.text) check();
  drawDiary();
  addEventListener("price", calmly(() => { if (tip?.company && !answer.contains(document.activeElement)) draw(); }, 8000), { signal });

  const { test } = history;
  return ["Tips",
    make("div.lead", make("h1", "Tip ka sach: is this share tip any good?"), make("p", "Paste a tip from WhatsApp or Telegram. Bhaav reads it and shows how often such trades really worked in 20 years of NSE prices.")),
    box,
    make("div.filters", make("button.solid", { type: "button", onclick: start }, "Check the tip"),
      choice("Answer in", { en: "English", hi: "हिंदी" }, last.language, value => { last.language = value; save("tipLanguage", value); draw(); })),
    make("p.note", "Try one: ", EXAMPLES.flatMap((text, i) => [i ? ", " : "", make("button.link", { type: "button", onclick: () => { box.value = text; start(); } }, ["a sure shot", "in Hindi", "double money"][i])])),
    answer, diary,
    section("Can you trust these numbers?",
      make("p", `The chances were counted on trades up to 2020 and then checked on ${count(test.trades)} trades from 2021 to 2026. They were usually ${(test.usual_error * 100).toFixed(1)} points off.`),
      table(["When the count up to 2020 said", "It really happened after 2020"], test.groups.map(group => [percent(group.said), percent(group.happened)]), "said"),
      make("p", "They tell you how such trades end on average. They cannot know news, or what this one share will do. The numbers you see use all years together."),
      make("p.note", "Your message stays in this browser. It is not sent or stored anywhere. Bhaav never tells you to buy or sell."))];
}
