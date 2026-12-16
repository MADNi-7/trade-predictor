// Small helpers for building the page. Text from data is always added as text, never as HTML.

/** make("p.quiet", "Hello", otherElement) or make("a.link", {href: "#/"}, "Home") */
export function make(what, ...children) {
  const [tag, ...classes] = what.split(".");
  const node = document.createElement(tag);
  node.className = classes.join(" ");
  if (children[0]?.constructor === Object) {
    for (const [name, value] of Object.entries(children.shift())) {
      if (name in node && !name.includes("-")) node[name] = value;
      else node.setAttribute(name, value);
    }
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

export function svg(tag, attributes = {}, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A table from headings and rows of cells. The first column names each row. */
export function table(headings, rows, className = "") {
  return make("div.wide", make("table", { className },
    make("thead", make("tr", headings.map(text => make("th", { scope: "col" }, text)))),
    make("tbody", rows.map(([first, ...others]) => make("tr", make("th", { scope: "row" }, first), others.map(cell => make("td", cell)))))));
}

/** A choice of a few options, like 1 week / 2 weeks / 1 month. */
export function choice(label, options, chosen, onChange) {
  const name = `choice-${Math.random().toString(36).slice(2)}`;
  return make("fieldset.choice", make("legend", label), make("div", Object.entries(options).map(([value, text]) =>
    make("label", make("input", { type: "radio", name, value, checked: value === String(chosen), onchange: () => onChange(value) }), make("span", text)))));
}

/** A number that changes by itself when a new price arrives. show is price, level, rupees or day. */
export const live = (symbol, show, text, className = "") => make("b", { className, "data-live": symbol, "data-show": show }, text);

export const section = (title, ...children) => make("section", make("h2", title), ...children);
