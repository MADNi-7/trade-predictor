// How sure a price range should be: 80, 90 or 95 times out of 100. One choice for shares and gold, kept in this browser.
import { choice } from "./dom.js";
import { save, saved, store } from "./store.js";

export function howSure() {
  const { sure } = store.setup, chosen = saved("howSure", 95);
  return sure.includes(chosen) ? chosen : sure.at(-1);
}

export const sureChoice = onChange => choice("How sure?", Object.fromEntries(store.setup.sure.map(sure => [sure, `${sure} of 100`])), howSure(),
  value => { save("howSure", Number(value)); onChange(); });
