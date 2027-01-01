type Child = Node | string | null | undefined;
type Props = Record<string, string | number | boolean | EventListener | undefined>;

/** Creates an element. `onx` props are listeners, everything else is an attribute; true sets an empty one. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c != null));
  return el;
}

/** Parses an inline SVG. Only for markup written in this source. */
export function svg(markup: string): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content.firstElementChild as SVGSVGElement;
}

/** Sets an attribute only if it changed, so that a full refresh costs almost nothing. */
export function attr(el: Element, name: string, value: string | number | boolean) {
  const text = String(value);
  if (el.getAttribute(name) !== text) el.setAttribute(name, text);
}

export function text(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}

/** Part of the page that redraws itself from the store. */
export type View = { el: HTMLElement; update(): void };
