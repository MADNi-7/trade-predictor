// Turns numbers and dates into text, the Indian way.

const inRupees = digits => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits });
const whole = inRupees(0), exact = inRupees(2);
const short = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const minus = text => text.replace("-", "−");

export const count = new Intl.NumberFormat("en-IN").format;
export const rupees = value => minus(whole.format(value));
export const shortRupees = value => minus(short.format(value));
export const price = value => exact.format(value);
/** A price in any of the world's currencies, with more digits for very small prices. */
export const money = (value, currency) => value.toLocaleString("en-IN", { style: "currency", currency, minimumFractionDigits: value < 1 ? 2 : undefined, maximumFractionDigits: value < 1 ? 4 : value < 10_000 ? 2 : 0 });
/** A total value given in crore rupees: ₹16.8 lakh crore, ₹5,210 crore or ₹1.4 crore. */
export const bigRupees = crore => (crore >= 1e5 ? `₹${(crore / 1e5).toLocaleString("en-IN", { maximumFractionDigits: crore >= 1e7 ? 0 : 1 })} lakh crore`
  : `₹${crore.toLocaleString("en-IN", { maximumFractionDigits: crore < 100 ? 1 : 0 })} crore`);
export const level = value => value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const percent = (value, digits = 0) => {
  const text = (value * 100).toFixed(digits);
  return minus(`${Number(text) ? text : text.replace("-", "")}%`);          // never "−0.0%"
};
/** A chance in words that need no maths: 0.48 is "48 of 100". */
export const ofHundred = value => `${Math.round(value * 100)} of 100`;
export const signed = (text, value) => (value > 0 ? "+" : "") + text;
export const signedRupees = value => signed(rupees(value), Math.round(value));
/** A rise or fall such as +1.2%. Empty if it is not known. */
export const change = (value, digits = 1) => (value === null ? "" : signed(percent(value, digits), Number((value * 100).toFixed(digits))));
export const direction = value => (value > 0 ? "up" : value < 0 ? "down" : "");
export const shortName = name => name.replace(/,? (Ltd\.?|Limited|Inc\.?|Incorporated|Corporation|Corp\.?|Co\., Ltd\.?|PLC|plc)(?=$| \()/, "");

const asDate = iso => new Date(iso.length > 10 ? iso : `${iso}T12:00`);
export const day = (iso, parts = { day: "numeric", month: "short", year: "numeric" }) => asDate(iso).toLocaleDateString("en-IN", parts);
export const longDay = iso => asDate(iso).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
export const weekday = iso => asDate(iso).toLocaleDateString("en-IN", { weekday: "long" });
export const time = iso => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/** Today's date in India, as 2026-12-16. */
export const todayInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** The next `number` weekdays after a date. Market holidays are not known, so these are approximate. */
export function weekdaysAfter(iso, number) {
  const date = new Date(`${iso}T12:00Z`), days = [];
  while (days.length < number) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() % 6) days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

/** NSE trades from 9:15 am to 3:30 pm on weekdays. */
export function marketHours() {
  const india = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const minutes = india.getHours() * 60 + india.getMinutes(), working = india.getDay() % 6 !== 0;
  return { open: working && minutes >= 555 && minutes < 930, opensToday: working && minutes < 555 };
}
