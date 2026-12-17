// Charts drawn as SVG. Like a trading screen, the numbers for the day under the pointer show above the chart.
import { change, count, day, direction, price, rupees, weekdaysAfter } from "./format.js";
import { make, svg } from "./dom.js";

const AXIS = 62, TOP = 8, BOTTOM = 24;

function niceStep(span) {
  const rough = span / 4 || 1, power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].find(n => n * power >= rough) * power;
}

/**
 * The frame that every chart shares: grid, price axis on the right, dates, and a line that follows the pointer.
 * draw(picture, place) adds the marks. describe(i) returns what to show above the chart for day i.
 */
function plot({ dates, low, high, axis, draw, describe, label, height = 340, tag, tagText = axis, start = dates.length - 1 }) {
  const readout = make("p.readout"), holder = make("div");
  const last = dates.length - 1;
  const show = i => readout.replaceChildren(...describe(i).map(part => (part.nodeType ? part : make("span", part))));

  const paint = () => {
    const width = holder.clientWidth;
    if (!width) return;
    const tall = Math.min(height, Math.max(230, width * 0.6)), bottom = tall - BOTTOM, space = (high - low) * 0.04;
    const slot = (width - AXIS) / dates.length;
    const x = i => (i + 0.5) * slot;
    const y = value => TOP + (high + space - value) / (high - low + 2 * space) * (bottom - TOP);
    const picture = svg("svg", { viewBox: `0 0 ${width} ${tall}`, width, height: tall, tabindex: 0, role: "img", "aria-label": label });

    const step = niceStep(high - low);
    for (let value = Math.ceil((low - space) / step) * step; value < high + space; value += step) {
      picture.append(svg("line", { x1: 0, x2: width - AXIS, y1: y(value), y2: y(value), class: "grid" }),
        svg("text", { x: width - AXIS + 8, y: y(value) + 4 }, axis(value)));
    }
    const byYear = new Date(dates[last]) - new Date(dates[0]) > 800 * 864e5, period = byYear ? 4 : 7;
    let free = 0;
    dates.forEach((date, i) => {
      if (!i || date.slice(0, period) === dates[i - 1].slice(0, period) || x(i) < free || x(i) > width - AXIS - 30) return;
      picture.append(svg("text", { x: x(i), y: tall - 6 }, day(date, byYear ? { year: "numeric" } : { month: "short" })));
      free = x(i) + 44;
    });

    draw(picture, { x, y, slot, bottom, right: width - AXIS });
    if (tag !== undefined) {
      picture.append(svg("line", { x1: 0, x2: width - AXIS, y1: y(tag), y2: y(tag), class: "now" }),
        svg("rect", { x: width - AXIS, y: y(tag) - 11, width: AXIS, height: 22, class: "tag" }),
        svg("text", { x: width - AXIS + 8, y: y(tag) + 4.5, class: "tag-text" }, tagText(tag)));
    }

    const pointer = svg("line", { y1: TOP, y2: bottom, class: "pointer", visibility: "hidden" });
    picture.append(pointer);
    let at = start;
    const move = i => {
      at = Math.max(0, Math.min(last, i));
      pointer.setAttribute("x1", x(at)); pointer.setAttribute("x2", x(at)); pointer.setAttribute("visibility", "visible");
      show(at);
    };
    const leave = () => { at = start; pointer.setAttribute("visibility", "hidden"); show(start); };
    picture.addEventListener("pointermove", event => move(Math.floor((event.clientX - picture.getBoundingClientRect().left) / slot)));
    picture.addEventListener("pointerleave", leave);
    picture.addEventListener("blur", leave);
    picture.addEventListener("keydown", event => {
      const by = { ArrowLeft: -1, ArrowRight: 1, Home: -last, End: last }[event.key];
      if (by) { event.preventDefault(); move(at + by); }
    });
    holder.replaceChildren(picture);
  };

  show(start);
  new ResizeObserver(paint).observe(holder);
  return make("div.chart", readout, holder);
}

const figure = (name, value) => make("span", `${name} `, make("b", value));

/**
 * Candles for the last `days` days. A rising day is hollow and a falling day is filled, so colour is not the only clue.
 * range = {hold, bad, middle, good, sure} adds where the price should be when the trade ends, `sure` times out of 100.
 */
export function candles(share, days, range, text = price) {
  const from = Math.max(0, share.dates.length - days), cut = list => list.slice(from);
  const [dates, open, high, low, close, volume] = [share.dates, share.open, share.high, share.low, share.close, share.volume].map(cut);
  const last = dates.length - 1, now = close[last], ahead = range ? range.hold : 0;
  const spread = result => Array.from({ length: ahead + 1 }, (_, i) => now * (1 + result * Math.sqrt(i / ahead)));
  const [bad, middle, good] = range ? [range.bad, range.middle, range.good].map(spread) : [];
  const busiest = Math.max(...volume), all = [...dates, ...weekdaysAfter(dates[last], ahead)];

  return plot({
    dates: all, start: last, tag: now,
    low: Math.min(...low, ...(range ? [bad[ahead]] : [])), high: Math.max(...high, ...(range ? [good[ahead]] : [])),
    axis: value => (now < 0.1 ? value.toFixed(4) : now < 100 ? value.toFixed(2) : Math.round(value).toLocaleString("en-IN")),
    label: `Daily prices of ${share.name}, the last ${dates.length} market days`,
    describe: i => {
      if (i > last) return [make("b", `About ${day(all[i])}`),
        `${range.sure} times out of 100 it should be between ${price(bad[i - last])} and ${price(good[i - last])}`];
      const before = i ? close[i - 1] : share.close[from - 1];
      const moved = before ? close[i] / before - 1 : 0;
      if (share.onlyPrice && i === last) return [make("b", day(dates[i])), figure("Price", text(close[i])), make(`b.${direction(moved)}`, change(moved))];
      return [make("b", day(dates[i])), figure("Open", text(open[i])), figure("High", text(high[i])), figure("Low", text(low[i])),
        figure("Close", text(close[i])), make(`b.${direction(moved)}`, change(moved))];
    },
    draw: (picture, { x, y, slot, bottom }) => {
      const body = Math.max(1, slot * 0.64), paths = { up: "", down: "" }, wicks = { up: "", down: "" };
      let bars = "";
      dates.forEach((_, i) => {
        const way = close[i] >= open[i] ? "up" : "down", left = x(i) - body / 2;
        const top = y(Math.max(open[i], close[i])), foot = Math.max(y(Math.min(open[i], close[i])), top + 1);
        paths[way] += `M${left.toFixed(1)} ${top.toFixed(1)}h${body.toFixed(1)}V${foot.toFixed(1)}h${(-body).toFixed(1)}z`;
        wicks[way] += `M${x(i).toFixed(1)} ${y(high[i]).toFixed(1)}V${top.toFixed(1)}M${x(i).toFixed(1)} ${foot.toFixed(1)}V${y(low[i]).toFixed(1)}`;
        bars += `M${left.toFixed(1)} ${bottom}v${(-(bottom - TOP) * 0.15 * volume[i] / busiest).toFixed(1)}h${body.toFixed(1)}V${bottom}z`;
      });
      picture.append(svg("path", { d: bars, class: "volume" }));
      if (range) {
        const line = values => values.map((value, i) => `${x(last + i).toFixed(1)} ${y(value).toFixed(1)}`);
        picture.append(svg("path", { d: `M${[...line(good), ...line(bad).reverse()].join("L")}z`, class: "cone" }),
          svg("path", { d: `M${line(middle).join("L")}`, class: "cone-middle" }));
      }
      for (const way of ["up", "down"]) {
        picture.append(svg("path", { d: wicks[way], class: `wick ${way}` }), svg("path", { d: paths[way], class: `candle ${way}${body < 3 ? " thin" : ""}` }));
      }
    },
  });
}

/** One or more lines. series = [{name, color, values}], marks = [{date, text}] for days worth pointing out. */
export function lines({ dates, series, axis, value = rupees, label, marks = [], height = 300 }) {
  const all = series.flatMap(line => line.values), last = dates.length - 1;
  return plot({
    dates, axis, label, height, low: Math.min(...all), high: Math.max(...all), tag: series.length === 1 ? series[0].values[last] : undefined, tagText: amount => count(amount),
    describe: i => [make("b", day(dates[i])), ...series.map(line => {
      const key = make("i.key");
      key.style.background = line.color;
      return make("span", series.length > 1 && key, line.name && `${line.name} `, make("b", value(line.values[i])));
    })],
    draw: (picture, { x, y, bottom, right }) => {
      for (const mark of marks) {
        const i = dates.findIndex(date => date >= mark.date);
        if (i < 1) continue;
        const leftward = x(i) > right * 0.7;
        picture.append(svg("line", { x1: x(i), x2: x(i), y1: TOP, y2: bottom, class: "mark" }),
          svg("text", { x: x(i) + (leftward ? -6 : 6), y: TOP + 12 + (mark.row || 0) * 16, "text-anchor": leftward ? "end" : "start" }, mark.text));
      }
      for (const line of series) {
        picture.append(svg("path", { d: `M${line.values.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("L")}`, class: "line", stroke: line.color }));
      }
    },
  });
}

/** Less on the left, more on the right. They meet at what you have now. The words come from the page. */
export function reachBar(bad, good, words) {
  const loss = make("i.loss"), gain = make("i.gain"), now = make("span.reach-now", words.now), start = `${-bad / (good - bad) * 100}%`;
  loss.style.width = now.style.left = start;
  return make("div.reach", now, make("div.reach-bar", loss, gain), make("div.reach-ends", make("b.down", words.bad), make("b.up", words.good)));
}

/** A number out of 100 as a bar. */
export function chanceBar(value) {
  const fill = make("i"), number = Math.round(value * 100);
  fill.style.width = `${number}%`;
  return make("span.chance-bar", fill, make("b", String(number)));
}

/** A hundred dots. The filled ones are the times it was right. */
export function dots(value) {
  const right = Math.round(value * 100);
  return make("div.dots", { role: "img", "aria-label": `${right} of 100 dots are filled` }, Array.from({ length: 100 }, (_, i) => make(i < right ? "i.yes" : "i")));
}
