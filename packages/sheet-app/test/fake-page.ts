// The fake page of the tests of the sheet component. It has the parts of the DOM that the view uses, and no layout.

type Listener = (event: object) => void;

interface FakePage {
  activeElement: FakeElement | null;
  createElement(tag: string): FakeElement;
}

/** An element of the fake page. An event goes up from its target to each parent, as in a browser. */
export class FakeElement {
  readonly attributes: Map<string, string> = new Map();
  children: (FakeElement | string)[] = [];
  parent: FakeElement | undefined;
  className = "";
  value = "";
  readonly tag: string;
  readonly ownerDocument: FakePage;
  readonly #listeners = new Map<string, Listener[]>();
  constructor(page: FakePage, tag: string) {
    this.ownerDocument = page;
    this.tag = tag;
  }
  get textContent(): string {
    return this.children.map((child) => (typeof child === "string" ? child : child.textContent)).join("");
  }
  set textContent(text: string) {
    this.replaceChildren(...(text === "" ? [] : [text]));
  }
  append(...items: (FakeElement | string)[]): void {
    for (const item of items) if (typeof item !== "string") item.parent = this;
    this.children.push(...items);
  }
  replaceChildren(...items: (FakeElement | string)[]): void {
    const old = this.children;
    this.children = [];
    for (const child of old) if (typeof child !== "string") child.leave();
    this.append(...items);
  }
  remove(): void {
    if (this.parent !== undefined) this.parent.children = this.parent.children.filter((child) => child !== this);
    this.leave();
  }
  /** This function takes the element from its parent. An element with the focus loses it, and the page sends `focusout`. */
  leave(): void {
    const parent = this.parent;
    this.parent = undefined;
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    parent?.fire("focusout", { target: this });
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: Listener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }
  focus(): void {
    const old = this.ownerDocument.activeElement;
    if (old === this) return;
    this.ownerDocument.activeElement = this;
    old?.fire("focusout");
    this.fire("focusin");
  }
  select(): void {
    // The fake page has no selection of text.
  }
  /** This function sends an event of the type `type` from this element. */
  fire(type: string, fields: object = {}): void {
    const event = { type, target: this, preventDefault: () => undefined, ...fields };
    this.#hear(type, event);
  }
  #hear(type: string, event: object): void {
    for (const listener of this.#listeners.get(type) ?? []) listener(event);
    if (this.parent !== undefined) this.parent.#hear(type, event);
  }
  /** This function does a full click, as a mouse does it. */
  click(): void {
    this.fire("mousedown");
    this.focus();
    this.fire("click");
  }
  /** This function gives each element below this element with the class `name`. */
  all(name: string): FakeElement[] {
    const below = this.children.filter((child): child is FakeElement => typeof child !== "string");
    return below.flatMap((child) => [...(child.className.split(" ").includes(name) ? [child] : []), ...child.all(name)]);
  }
}

/** This function makes a page with one element for a host of components. */
export function fakeHost(): FakeElement {
  const page: FakePage = { activeElement: null, createElement: (tag) => new FakeElement(page, tag) };
  return new FakeElement(page, "div");
}
