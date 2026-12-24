/**
 * The check of the names of a printed module (COMPILE.MODULE.NAMES). A read of a name with no declaration is a defect of
 * the printer. In a run, its `ReferenceError` goes to a catch of the module, and the defect becomes a value. So the
 * printer reads the names before it gives the module, and it refuses a module with such a read.
 *
 * The check has two parts. The first part goes through the tokens one time and makes no tree, so a print stays cheap
 * (COMPILE.MODULE.COST). It knows the forms that the printer writes, and it is not sure about each other form. The second
 * part parses the text (`text-names.ts`). It starts only when the first part is not sure, and only it refuses a module.
 * Thus a limit of the first part does not refuse a module without a fault.
 */
import { isStackOverflow } from "@mark1russell7/vex";
import { namesOfText, type TextNames } from "./text-names.ts";

/** A declaration of a name in an open scope. */
interface Declared {
  readonly name: string;
  /** The number of the function of the declaration. */
  readonly fn: number;
  /** This part is true for a function, because a read before its declaration is correct. */
  readonly hoisted: boolean;
  /** This part is false while the declaration has no value. */
  ready: boolean;
  /** The declaration of the same name in a scope around this one. */
  readonly outer: Declared | undefined;
}

/** A read that has no declaration at its place. A scope around the read can declare the name later. */
interface Waiting {
  readonly name: string;
  readonly fn: number;
  /** This part is true for a read before the declaration in the same function. */
  readonly early: boolean;
}

/**
 * An open part of the text. A `(`, a `[` and a `{` end at their bracket. The body of an arrow function with no `{` is an
 * `arrow`. The statement after the head of a `for` is a `rest`.
 */
interface Frame {
  kind: "(" | "[" | "{" | "arrow" | "rest";
  /** This part is true for a `{` that starts statements, and false for a `{` of an object. */
  readonly block: boolean;
  readonly fn: number;
  readonly names: Declared[];
  /** The place of the first token, and the counts of the waiting reads and of the words there. */
  readonly at: number;
  readonly waiting: number;
  readonly words: number;
  /** The place in a `const` or `let` statement of this part: before a name, or after it. */
  declares: "no" | "name" | "value";
  /** The token before a `(`. */
  readonly before: string;
}

/** The words of the language. Each of them is not a read of a name. */
const WORDS: ReadonlySet<string> = new Set(
  "break case catch class const continue default delete do else export extends false finally for function if in instanceof let new null return super switch this throw true try typeof var void while".split(" "),
);
/** The tokens before the `{` of a block. */
const BLOCKS: ReadonlySet<string> = new Set([")", ";", "else", "do", "try", "finally"]);
/** The words that continue a statement after its first part. */
const MORE: ReadonlySet<string> = new Set(["else", "catch", "finally"]);
/** The token of a name that is a value: the name of a variable or of a property. */
const NAME = "name";
/** The token of a text or a number. */
const LITERAL = "literal";

/**
 * This function gives the tokens of a text that the check needs. One pattern finds all of them. In a fresh process, a
 * walk of each character takes the most time of a check. These parts of the text are tokens:
 *
 * - each comment, text and regular expression
 * - each template whose parts are names
 * - each property with its `.`, and each `break` with its label
 * - each word, each bracket and each sign that separates two parts
 *
 * A number, a division and an operator give no token, except the sign before a `{`. A form that the check does not know
 * gives a sign that the check refuses.
 */
const tokensOf = (text: string): readonly string[] =>
  text.match(
    /\/\/[^\n]*|\/\*[^]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$]|\\.|\$(?!\{)|\$\{[\w$]+\})*`|(?<=[-(,=:&|!?{;+*%<>~^]\s*)\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*|\.\.\.|\??\.\s*[A-Za-z_$][\w$]*|(?<![\w$])(?:(?:break|continue) [\w$]+|[A-Za-z_$][\w$]*)|=>|[^\s\w](?=\s*\{)|(?<=(?:[};]|\b(?:return|typeof|case|else|do|in|of))\s*)\/|[^-\s\w./=!<>?+*%&|^~]/g,
  ) ?? [];

/** The error of a form that the first part of the check does not know. */
class NotSure extends Error {}

/** This function tells if a name is a global of the process of the print. Each global that the printer writes is one. */
const isGlobal = (name: string): boolean => name in globalThis;

/** This function tells if a character starts a word: a letter, `_` or `$`. */
const startsWord = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36;

/** This class goes through the tokens of a text one time and looks for the reads of names with no declaration. */
class Scan {
  readonly #tokens: readonly string[];
  readonly #open = new Map<string, Declared>();
  readonly #waiting: Waiting[] = [];
  /** The names of the reads in the order of the text. The parameters of a function are the names between its brackets. */
  readonly #words: string[] = [];
  readonly #frames: Frame[] = [];
  #top: Frame = { kind: "{", block: true, fn: 0, names: [], at: 0, waiting: 0, words: 0, declares: "no", before: "" };
  /** The place of the next token. */
  #at = 0;
  #fns = 0;
  /** The last token: a sign, a word of the language, `NAME` or `LITERAL`. */
  #last = ";";
  /** The parameters of the next function or catch, and true for a function. */
  #params: { readonly names: readonly string[]; readonly isFunction: boolean } | undefined;

  constructor(text: string) {
    this.#tokens = tokensOf(text);
  }

  /** This method tells if each read of the text has a declaration. The result false can also be a form that this class does not know. */
  clean(): boolean {
    const tokens = this.#tokens;
    try {
      while (this.#at < tokens.length) {
        const token = tokens[this.#at++] as string;
        if (startsWord(token.charCodeAt(0))) this.#name(token);
        else this.#sign(token);
      }
    } catch (thrown) {
      if (thrown instanceof NotSure) return false;
      throw thrown;
    }
    if (this.#frames.length > 0) return false;
    this.#resolve(this.#top);
    return this.#waiting.length === 0;
  }

  #push(kind: Frame["kind"], block = false, fn = this.#top.fn, before = ""): void {
    this.#frames.push(this.#top);
    this.#top = { kind, block, fn, names: [], at: this.#at, waiting: this.#waiting.length, words: this.#words.length, declares: "no", before };
  }

  /** This method ends the part at the top, with its scope. */
  #pop(): void {
    const { names } = this.#top;
    this.#resolve(this.#top);
    for (let i = names.length - 1; i >= 0; i--) {
      const { name, outer } = names[i] as Declared;
      if (outer === undefined) this.#open.delete(name);
      else this.#open.set(name, outer);
    }
    this.#top = this.#frames.pop() as Frame;
  }

  /** This method removes the waiting reads of a scope that its later declarations answer. */
  #resolve(frame: Frame): void {
    const { names, waiting: from } = frame;
    if (names.length === 0 || this.#waiting.length === from) return;
    const own = new Map(names.map((d) => [d.name, d]));
    for (const x of this.#waiting.splice(from)) {
      const d = x.early ? undefined : own.get(x.name);
      if (d === undefined) this.#waiting.push(x);
      else if (d.fn === x.fn && !d.hoisted) this.#waiting.push({ ...x, early: true });
    }
  }

  #declare(name: string, ready: boolean, hoisted = false): void {
    const d: Declared = { name, fn: this.#top.fn, hoisted, ready, outer: this.#open.get(name) };
    this.#top.names.push(d);
    this.#open.set(name, d);
  }

  /** This method gives their value to the last declarations of the part at the top. */
  #ready(): void {
    const { names } = this.#top;
    for (let i = names.length - 1; i >= 0 && !(names[i] as Declared).ready; i--) (names[i] as Declared).ready = true;
  }

  #read(name: string): void {
    this.#words.push(name);
    const d = this.#open.get(name);
    if (d === undefined) {
      if (!isGlobal(name)) this.#waiting.push({ name, fn: this.#top.fn, early: false });
    } else if (!d.ready && d.fn === this.#top.fn) this.#waiting.push({ name, fn: d.fn, early: true });
  }

  /** This method reads a word of the text. */
  #name(word: string): void {
    const last = this.#last;
    this.#last = NAME;
    const next = this.#tokens[this.#at];
    if (next === ":" && this.#colon(last)) return;
    // The word `of` is a word of the language only in the head of a loop.
    if (WORDS.has(word) || (word === "of" && this.#top.before === "for" && this.#top.declares === "value")) this.#reserved(word);
    else if (word.includes(" ")) return;
    else if (last === "function" || last === "class") {
      this.#declare(word, true, last === "function");
      this.#last = last;
    } else if (this.#top.declares === "name") {
      this.#declare(word, false);
      this.#top.declares = "value";
    } else if (next === "=>") this.#params = { names: [word], isFunction: true };
    else this.#read(word);
  }

  /** This method reads the `:` after a label or a key of an object, and tells if the word before it is one. */
  #colon(last: string): boolean {
    const { kind, block } = this.#top;
    const key = kind === "{" && !block && (last === "{" || last === ",");
    if (!key && last !== ";" && last !== "}" && last !== "{") return false;
    this.#at++;
    this.#last = key ? ":" : ";";
    return true;
  }

  /** This method reads a word of the language. */
  #reserved(word: string): void {
    this.#last = word;
    if (word === "const" || word === "let") this.#top.declares = "name";
    else if (word === "of" || word === "in") {
      if (this.#top.before !== "for") return;
      this.#ready();
      this.#top.declares = "no";
    } else if (word === "var" || word === "switch") throw new NotSure();
    else if (word === "export") {
      this.#last = ";";
      if (this.#tokens[this.#at] === "{") this.#exports();
    }
  }

  /** This method reads the names of an `export {}`. Each of them is a read of a name, and a word after `as` is not. */
  #exports(): void {
    const end = this.#tokens.indexOf("}", this.#at);
    if (end < 0) throw new NotSure();
    for (let i = this.#at; i < end; i++) if (this.#tokens[i] === "{" || this.#tokens[i] === ",") this.#read(this.#tokens[i + 1] as string);
    this.#at = end + 1;
  }

  /**
   * This method examines the tokens of a pattern up to the last token. An `=` gives no token, so two names side by side
   * are a name and its default. A default and a computed key are forms that this class does not know.
   */
  #plain(from: number): void {
    let word = false;
    for (let i = from; i < this.#at; i++) {
      const token = this.#tokens[i] as string;
      const next = startsWord(token.charCodeAt(0));
      if ((word && next) || token === "(") throw new NotSure();
      word = next;
    }
  }

  /** This method reads the names of a pattern after `const` or `let`. */
  #pattern(): void {
    const from = this.#at;
    let depth = 1;
    while (depth > 0) {
      const token = this.#tokens[this.#at++] ?? "";
      if (startsWord(token.charCodeAt(0))) {
        if (this.#tokens[this.#at] !== ":") this.#declare(token, false);
      } else if (token === "[" || token === "{") depth++;
      else if (token === "]" || token === "}") depth--;
      else if (token !== "," && token !== "..." && token !== ":") throw new NotSure();
    }
    this.#plain(from);
    this.#top.declares = "value";
    this.#last = NAME;
  }

  /** This method reads a token that is not a word. */
  #sign(sign: string): void {
    const last = this.#last;
    this.#last = sign;
    switch (sign) {
      case "(":
        this.#push("(", false, this.#top.fn, last);
        return;
      case ")":
        this.#round();
        return;
      case "[":
        if (this.#top.declares === "name") this.#pattern();
        else this.#push("[");
        return;
      case "]":
        this.#end("[");
        this.#pop();
        return;
      case "{":
        if (this.#top.declares === "name") this.#pattern();
        else this.#brace(last);
        return;
      case "}":
        this.#closed();
        return;
      case ",":
        this.#arrows();
        if (this.#top.declares === "value") {
          this.#ready();
          this.#top.declares = "name";
        }
        return;
      case ";":
        this.#arrows();
        this.#ready();
        this.#top.declares = "no";
        this.#rests();
        return;
      case "=>":
        if (this.#tokens[this.#at] !== "{") this.#body("arrow", ++this.#fns);
        return;
      default:
        this.#other(sign, last);
    }
  }

  /** This method reads a comment, a literal, a property or an operator. */
  #other(token: string, last: string): void {
    const c = token.charCodeAt(0);
    if (token.length > 1 && c === 47) {
      // A comment is not a token of the code. A regular expression is a literal.
      this.#last = token.startsWith("//") || token.startsWith("/*") ? last : LITERAL;
    } else if (token.length > 1 && c === 96) {
      for (const part of token.matchAll(/\\.|\$\{([^}]*)\}/g)) if (part[1] !== undefined) this.#read(part[1]);
      this.#last = LITERAL;
    } else if (token.length > 1) {
      if (token !== "...") this.#last = c === 46 || c === 63 ? NAME : LITERAL;
    } else if (c > 126 || "\"'`#@/\\".includes(token)) throw new NotSure();
  }

  /** This method ends the bodies of the arrow functions at the top. */
  #arrows(): void {
    while (this.#top.kind === "arrow") this.#pop();
  }

  /** This method ends the statement after the head of each `for` at the top, if no word continues it. */
  #rests(): void {
    if (this.#top.kind !== "rest" || MORE.has(this.#tokens[this.#at] ?? "")) return;
    while (this.#top.kind === "rest") this.#pop();
  }

  /** This method ends the arrow functions at the top, and examines that the bracket of the top is `kind`. */
  #end(kind: Frame["kind"]): void {
    this.#arrows();
    if (this.#top.kind !== kind || this.#frames.length === 0) throw new NotSure();
  }

  /** This method ends a `(`. The names in it can be the parameters of a function. */
  #round(): void {
    this.#end("(");
    const { before, at, words } = this.#top;
    let { waiting } = this.#top;
    if (before === "for") {
      // The names of the head stay to the end of the statement.
      this.#ready();
      this.#top.declares = "no";
      this.#top.kind = "rest";
      return;
    }
    const next = this.#tokens[this.#at];
    // A `{` after a name and its `()` is the body of a method, so the name is not a read.
    const method = next === "{" && before === NAME;
    if (method && this.#waiting[waiting - 1]?.name === this.#words[words - 1]) waiting--;
    if (next === "=>" || method || before === "function" || before === "catch") {
      this.#plain(at);
      this.#params = { names: this.#words.slice(words), isFunction: before !== "catch" };
      this.#waiting.length = waiting;
    }
    this.#pop();
  }

  /** This method starts a part with the parameters of its function or catch. */
  #body(kind: "arrow" | "{", fn: number): void {
    this.#push(kind, kind === "{", fn);
    for (const name of this.#params?.names ?? []) this.#declare(name, true);
    this.#params = undefined;
  }

  /** This method starts a `{`. */
  #brace(last: string): void {
    if (last === "=>") this.#body("{", ++this.#fns);
    else if (this.#params !== undefined) this.#body("{", this.#params.isFunction ? ++this.#fns : this.#top.fn);
    else this.#push("{", BLOCKS.has(last) || (this.#top.block && (last === "{" || last === "}")));
  }

  /** This method ends a `{`. */
  #closed(): void {
    this.#arrows();
    while (this.#top.kind === "rest") this.#pop();
    this.#end("{");
    const { block } = this.#top;
    this.#pop();
    if (block) this.#rests();
  }
}

/** This function parses the text of a module. A module that is too deep for the stack of the parser gives `undefined`. */
function parsed(source: string): TextNames | undefined {
  try {
    return namesOfText(source);
  } catch (thrown) {
    if (isStackOverflow(thrown) || (thrown instanceof SyntaxError && thrown.message.startsWith("Not enough stack space"))) return undefined;
    throw thrown;
  }
}

/** This function tells if the first part of the check finds a declaration for each read. */
export const quickNames = (source: string): boolean => new Scan(source).clean();

/**
 * This function gives the reason of the refusal of a printed module that reads a name with no declaration, or
 * `undefined` (COMPILE.MODULE.NAMES). `copies` gives the texts of the copies of the functions of the domains. A name that
 * a copy reads outside itself is a name of the host, so it is not a defect of the printer.
 */
export function nameFault(source: string, copies: () => readonly string[]): string | undefined {
  if (quickNames(source)) return undefined;
  const names = parsed(source);
  if (names === undefined) return undefined;
  const missing = [...names.free.keys()].filter((name) => !isGlobal(name));
  const [early] = names.early;
  if (missing.length > 0) {
    const host = new Set(copies().flatMap((text) => [...namesOfText(text).free.keys()]));
    const name = missing.find((x) => !host.has(x));
    if (name !== undefined) return `a defect of the printer: the module reads the name "${name}", which has no declaration`;
  }
  return early === undefined ? undefined : `a defect of the printer: the module reads the name "${early.name}" before its declaration`;
}
