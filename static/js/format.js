// Turns numbers and dates into text, the Indian way.

const inRupees = digits => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits });
const whole = inRupees(0), exact = inRupees(2);
const short = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const minus = text => text.replace("-", "−");

export const count = new Intl.NumberFormat("en-IN").format;
export const rupees = value => minus(whole.format(value));
export const shortRupees = value => minus(short.format(value));
export const price = value => exact.format(value);
export const level = value => value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const percent = (value, digits = 0) => {
  const text = (value * 100).toFixed(digits);
  return minus(`${Number(text) ? text : text.replace("-", "")}%`);          // never "−0.0%"
};
export const signed = (text, value) => (value > 0 ? "+" : "") + text;
export const signedRupees = value => signed(rupees(value), Math.round(value));
export const change = (value, digits = 1) => signed(percent(value, digits), Number((value * 100).toFixed(digits)));
export const direction = value => (value > 0 ? "up" : value < 0 ? "down" : "");
export const shortName = name => name.replace(/ (Ltd\.|Limited)/, "");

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
