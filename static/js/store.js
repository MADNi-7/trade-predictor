// The data on screen, and what the visitor has saved in this browser.

export const store = { setup: null, market: null };
export const quote = symbol => store.market.shares.find(share => share.symbol === symbol);

async function load(name) {
  const reply = await fetch(`api/${name}.json`);
  if (!reply.ok) throw new Error(`${name}: ${reply.status}`);
  return reply.json();
}

let files = new Map();              // share and gold files already read since the last update
export function read(name) {
  if (!files.has(name)) files.set(name, load(name).catch(error => { files.delete(name); throw error; }));
  return files.get(name);
}
export const readShare = symbol => read(`share/${encodeURIComponent(symbol)}`);

/** The quantitative scores, or null if there are none yet. */
export const readQuant = (file = "quant") => read(file).catch(error => { if (/404/.test(error.message)) return null; throw error; });

/** The worldwide list is big and changes twice a day, so it is read only when needed and kept for a while. */
let world = null;
export function readWorld() {
  if (!world || Date.now() - world.at > 3 * 3600_000) {
    world = { at: Date.now(), list: load("world/world").then(answer => ({ ...answer, charts: new Set(answer.charts),
      companies: answer.companies.map(([symbol, name, country, price, currency, day, value, coins]) =>
        ({ symbol, name, country, price, currency, day, value, coins })) })) };
    world.list.catch(() => { world = null; });
  }
  return world.list;
}

export async function start() {
  [store.setup, store.market] = await Promise.all([load("setup"), load("market")]);
}

/** Looks for newer prices. Returns true if there were any. */
export async function refresh() {
  const market = await load("market");
  if (market.updated === store.market.updated) return false;
  files = new Map();
  store.market = market;
  return true;
}

export function saved(name, otherwise) {
  try { return JSON.parse(localStorage.getItem(name)) ?? otherwise; } catch { return otherwise; }
}
export function save(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* private window: keep going without saving */ }
}

export const isStarred = symbol => saved("stars", []).includes(symbol);
export function toggleStar(symbol) {
  const stars = saved("stars", []);
  save("stars", stars.includes(symbol) ? stars.filter(other => other !== symbol) : [...stars, symbol]);
  dispatchEvent(new Event("starschange"));
}
