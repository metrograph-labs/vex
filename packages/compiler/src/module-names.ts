/**
 * The names of the text of a printed module (COMPILE.MODULE.NAMES). A read of a name with no declaration has two
 * causes: a defect of the printer, or an op of a domain that reads a name outside itself. A run with that read throws a ReferenceError, and a catch
 * of the module can turn it into an error value. So the printer refuses such a module.
 *
 * The parse of a module takes approximately 14 % of the time of its print. So `suspectName` first reads the lines.
 * It can only be too careful: a name or an indent that it does not know starts the parse, and only the parse refuses.
 *
 * The parse finds two faults: a name with no declaration, and a read before the declaration in the same function. It does
 * not find a read before a declaration through a closure, a TypeError, a RangeError or a wrong value with no exception.
 */
import { parse } from "acorn";

/** A node of the tree of a text. */
interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly loc: { readonly start: { readonly line: number } };
  readonly [part: string]: unknown;
}

/** A declaration of a name: its kind, the end of the declaration, and the number of its function. */
interface Binding {
  readonly kind: string;
  readonly end: number;
  readonly fn: number;
}

/** A read of a name before its declaration in the same function. */
export interface EarlyRead {
  readonly name: string;
  readonly line: number;
}

/** The names of a text: each name with no declaration and the line of its first read, and each read before a declaration. */
export interface TextNames {
  readonly free: ReadonlyMap<string, number>;
  readonly early: readonly EarlyRead[];
}

/** The declarations of a block or a function. */
class Scope {
  readonly names = new Map<string, Binding>();
  readonly parent: Scope | undefined;
  readonly fn: number;

  constructor(parent: Scope | undefined, fn: number) {
    this.parent = parent;
    this.fn = fn;
  }

  add(name: string, kind: string, end: number): void {
    this.names.set(name, { kind, end, fn: this.fn });
  }

  find(name: string): Binding | undefined {
    return this.names.get(name) ?? this.parent?.find(name);
  }
}

const isNode = (x: unknown): x is AstNode => typeof x === "object" && x !== null && typeof (x as { type?: unknown }).type === "string";

/** This function gives the nodes of a part of a node: a node, a list of nodes, or nothing. */
function nodes(x: unknown): readonly AstNode[] {
  if (Array.isArray(x)) return x.filter(isNode);
  return isNode(x) ? [x] : [];
}

/** This function gives the names that a pattern declares. */
function patternNames(p: AstNode): readonly string[] {
  switch (p.type) {
    case "Identifier":
      return [p["name"] as string];
    case "ObjectPattern":
      return nodes(p["properties"]).flatMap((x) => nodes(x.type === "RestElement" ? x["argument"] : x["value"]).flatMap(patternNames));
    case "ArrayPattern":
      return nodes(p["elements"]).flatMap(patternNames);
    case "AssignmentPattern":
      return nodes(p["left"]).flatMap(patternNames);
    default:
      return nodes(p["argument"]).flatMap(patternNames);
  }
}

/** This function gives the names of the declarations of a `var`, `let` or `const` statement. */
const declared = (s: AstNode): readonly (readonly [string, number])[] => nodes(s["declarations"]).flatMap((d) => nodes(d["id"]).flatMap(patternNames).map((name) => [name, d.end] as const));

/** This function adds the `var` declarations of a part of a function to its scope. A nested function has its own. */
function hoist(n: AstNode, scope: Scope): void {
  if (n.type.includes("Function")) return;
  if (n.type === "VariableDeclaration" && n["kind"] === "var") for (const [name] of declared(n)) scope.add(name, "var", 0);
  for (const part of Object.values(n)) for (const x of nodes(part)) hoist(x, scope);
}

/** This function adds the declarations of the statements of a block to its scope. */
function declare(statements: readonly AstNode[], scope: Scope): void {
  for (const raw of statements) {
    const s = nodes(raw["declaration"])[0] ?? raw;
    if (s.type === "VariableDeclaration" && s["kind"] !== "var") for (const [name, end] of declared(s)) scope.add(name, s["kind"] as string, end);
    if (s.type === "FunctionDeclaration") for (const id of nodes(s["id"])) scope.add(id["name"] as string, "function", 0);
    if (s.type === "ClassDeclaration") for (const id of nodes(s["id"])) scope.add(id["name"] as string, "class", s.end);
  }
}

/** The walk of a tree: it holds the names with no declaration and the early reads. */
class Walk {
  readonly free = new Map<string, number>();
  readonly early: EarlyRead[] = [];
  #fns = 0;

  #read(id: AstNode, scope: Scope): void {
    const name = id["name"] as string;
    const found = scope.find(name);
    if (found === undefined) {
      if (!this.free.has(name)) this.free.set(name, id.loc.start.line);
    } else if (id.start < found.end && found.fn === scope.fn) {
      this.early.push({ name, line: id.loc.start.line });
    }
  }

  /** This method reads the defaults and the computed keys of a pattern. The names of a pattern are declarations. */
  #pattern(p: AstNode, scope: Scope): void {
    if (p.type === "AssignmentPattern") {
      this.#all(p["left"], scope, true);
      this.#all(p["right"], scope);
    } else if (p.type === "ArrayPattern") this.#all(p["elements"], scope, true);
    else if (p.type === "RestElement") this.#all(p["argument"], scope, true);
    else if (p.type === "ObjectPattern") {
      for (const x of nodes(p["properties"])) {
        if (x["computed"] === true) this.#all(x["key"], scope);
        this.#all(x.type === "RestElement" ? x["argument"] : x["value"], scope, true);
      }
    }
  }

  #all(part: unknown, scope: Scope, pattern = false): void {
    for (const x of nodes(part)) {
      if (pattern) this.#pattern(x, scope);
      else this.visit(x, scope);
    }
  }

  #function(n: AstNode, parent: Scope): void {
    const scope = new Scope(parent, ++this.#fns);
    if (n.type === "FunctionExpression") for (const id of nodes(n["id"])) scope.add(id["name"] as string, "function", 0);
    for (const p of nodes(n["params"])) for (const name of patternNames(p)) scope.add(name, "param", 0);
    for (const x of nodes(n["body"])) hoist(x, scope);
    this.#all(n["params"], scope, true);
    this.#all(n["body"], scope);
  }

  #loop(n: AstNode, parent: Scope): void {
    const scope = new Scope(parent, parent.fn);
    for (const head of nodes(n.type === "ForStatement" ? n["init"] : n["left"])) {
      if (head["kind"] === "let" || head["kind"] === "const") for (const [name] of declared(head)) scope.add(name, "loop", 0);
    }
    for (const part of ["init", "left", "right", "test", "update", "body"]) this.#all(n[part], scope);
  }

  /** This method walks a node with the scope of its place. */
  visit(n: AstNode, scope: Scope): void {
    switch (n.type) {
      case "Identifier":
        this.#read(n, scope);
        return;
      case "BlockStatement": {
        const inner = new Scope(scope, scope.fn);
        declare(nodes(n["body"]), inner);
        this.#all(n["body"], inner);
        return;
      }
      case "SwitchStatement": {
        this.#all(n["discriminant"], scope);
        const inner = new Scope(scope, scope.fn);
        declare(
          nodes(n["cases"]).flatMap((c) => nodes(c["consequent"])),
          inner,
        );
        this.#all(n["cases"], inner);
        return;
      }
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement":
        this.#loop(n, scope);
        return;
      case "CatchClause": {
        const inner = new Scope(scope, scope.fn);
        for (const p of nodes(n["param"])) for (const name of patternNames(p)) inner.add(name, "param", 0);
        this.#all(n["body"], inner);
        return;
      }
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        this.#function(n, scope);
        return;
      case "VariableDeclaration":
        for (const d of nodes(n["declarations"])) {
          this.#all(d["id"], scope, true);
          this.#all(d["init"], scope);
        }
        return;
      case "MemberExpression":
        this.#all(n["object"], scope);
        if (n["computed"] === true) this.#all(n["property"], scope);
        return;
      case "Property":
      case "MethodDefinition":
      case "PropertyDefinition":
        if (n["computed"] === true) this.#all(n["key"], scope);
        this.#all(n["value"], scope);
        return;
      case "LabeledStatement":
        this.#all(n["body"], scope);
        return;
      case "ExportSpecifier":
        this.#all(n["local"], scope);
        return;
      case "BreakStatement":
      case "ContinueStatement":
        return;
      case "ClassDeclaration":
      case "ClassExpression":
        this.#all(n["superClass"], scope);
        this.#all(n["body"], scope);
        return;
      default:
        for (const part of Object.values(n)) this.#all(part, scope);
    }
  }
}

/** This function gives the names of a text of a module. */
export function namesOfText(source: string): TextNames {
  const tree = parse(source, { ecmaVersion: "latest", sourceType: "module", locations: true }) as unknown as AstNode;
  const scope = new Scope(undefined, 0);
  hoist(tree, scope);
  const body = nodes(tree["body"]);
  declare(body, scope);
  const walk = new Walk();
  for (const x of body) walk.visit(x, scope);
  return { free: walk.free, early: walk.early };
}

/** This function gives one line for each fault of the text of a module. `known` tells if a module can read a name from its host. */
export function faultsOfNames(source: string, known: (name: string) => boolean): readonly string[] {
  const { free, early } = namesOfText(source);
  const missing = [...free].filter(([name]) => !known(name)).map(([name, line]) => `line ${String(line)}: the name ${name} has no declaration`);
  return [...missing, ...early.map((x) => `line ${String(x.line)}: a read of ${x.name} before its declaration`)];
}

/** The words of JavaScript that are not names. The word `var` is not here, because its declaration can come after a read. */
const WORDS: ReadonlySet<string> = new Set(
  "await break case catch class const continue default delete do else export extends false finally for from if import in instanceof let new null of return super switch this throw true try typeof void while with yield".split(" "),
);

/** The tokens of a line: a number, a word, an arrow, a spread and the marks that change a scope. Each other character has no use here. */
const TOKEN = (): RegExp => /\d[\w.]*|[A-Za-z_$][\w$]*|=>|\.\.\.|[()[\]{},.:;]/g;
const FUNCTION = (): RegExp => /function\s*([\w$]*)\s*\(([^()]*)\)/y;
const PARAMS = (): RegExp => /\(([^()]*)\)\s*=>/y;
const ARROW = (): RegExp => /\s*=>/y;
/** The texts of a line: a string, a template and a regular expression. A regular expression starts after a mark, and a division does not. */
const TEXTS = (): RegExp => /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\/(?<=(?:^|[(,=:[!&|?{};>])\s*\/)(?![/*])(?:[^/\\[]|\\.|\[(?:[^\]\\]|\\.)*\])+\//g;
const HOLES = (): RegExp => /\$\{([^}]*)\}/g;
const CLOSERS = /^\s*([)\]}]*)/;
/** A line that can have a text, a comment or a regular expression, and a line that can change a scope or declare more than one name. */
const TEXT_MARK = /["'`/]/;
const SCOPE_MARK = /[{}]|=>|[^;]$|^\s*[)\]]/;
/** The words of a line that are not a property. */
const READS = (): RegExp => /(?<![\w$.])[A-Za-z_$][\w$]*/g;
/** A slash that is not a division, in a line with no texts: a comment, or a regular expression that the scan does not read. */
const PATTERN = /(?:^|[(,=:[!&|?{};>]|\breturn)\s*\/|\/[/*]/;

/** A declaration that the scan knows. A line with less indent ends it, and so does a bracket that closes under its depth. */
interface Known {
  readonly name: string;
  readonly indent: number;
  readonly depth: number;
  /** This value is true for a parameter and a variable of a loop: the next line with the same indent ends it. */
  readonly head: boolean;
}

/** A read in a function of a name that has no declaration yet. The function can start after the declaration, so the scan waits for it. */
interface Later {
  readonly name: string;
  /** The indent of the line that starts the function of the read. */
  readonly fn: number;
  /** The least indent of the lines since the read. A block with more indent is closed. */
  least: number;
}

/** This function gives a line with no texts. The code in the holes of a template stays, because it reads names. */
function withoutTexts(line: string): string {
  return line.replaceAll(TEXTS(), (text) => (text.startsWith("`") ? `(${[...text.matchAll(HOLES())].map((m) => m[1]).join(", ")})` : "0"));
}

/** The scan of the lines of a module. The indent of a line of the printer tells its block. The scan holds the declarations of the open blocks, with the newest one at the end. */
class LineScan {
  readonly #open: Known[] = [];
  readonly #counts = new Map<string, number>();
  readonly #known: (name: string) => boolean;
  /** The indents of the lines that start the open functions. */
  readonly #functions: number[] = [];
  #later: Later[] = [];
  /** The count of the open brackets before the line. */
  #level = 0;
  /** For each open line that opens a block, the count of the open brackets before it. */
  readonly #blocks: number[] = [];

  constructor(known: (name: string) => boolean) {
    this.#known = known;
  }

  #add(name: string, indent: number, depth: number, head: boolean): void {
    this.#open.push({ name, indent, depth, head });
    this.#counts.set(name, (this.#counts.get(name) ?? 0) + 1);
  }

  /** This method gives the first read in a function that found no declaration, or `undefined`. */
  get waiting(): string | undefined {
    return this.#later[0]?.name;
  }

  /** This method adds a name of a statement. It is the declaration of an earlier read in a function of the same open block. */
  #declare(name: string, indent: number): void {
    this.#add(name, indent, 0, false);
    if (this.#later.length > 0) this.#later = this.#later.filter((x) => x.name !== name || x.least < indent || x.fn < indent);
  }

  #end(ended: (x: Known) => boolean): void {
    for (let last = this.#open.at(-1); last !== undefined && ended(last); last = this.#open.at(-1)) {
      this.#open.pop();
      this.#counts.set(last.name, (this.#counts.get(last.name) ?? 0) - 1);
    }
  }

  #addAll(names: string, indent: number, depth: number): void {
    for (const name of names.match(/[A-Za-z_$][\w$]*/g) ?? []) this.#add(name, indent, depth, true);
  }

  /**
   * This method reads a statement that changes no scope and has only known names. It gives `false` for each other line, and
   * then the full read of the line decides. Most lines are such statements, so this short read holds the time of the scan.
   */
  #plain(line: string, indent: number): boolean {
    if (SCOPE_MARK.test(line)) return false;
    const [first = "", second = "", ...rest] = line.match(READS()) ?? [];
    const declares = first === "const" || first === "let";
    if (declares && rest.includes(second)) return false;
    for (const word of declares ? rest : [first, second, ...rest]) {
      if ((this.#counts.get(word) ?? 0) === 0 && !WORDS.has(word) && word !== "" && !this.#known(word)) return false;
    }
    if (declares) this.#declare(second, indent);
    return true;
  }

  /** This method gives the first word of a line that is not a known name, or `undefined`. A line with a form that the scan does not read gives that form. */
  read(raw: string): string | undefined {
    const indent = raw.length - raw.trimStart().length;
    if (raw.startsWith("//", indent) || raw.startsWith("/**", indent) || raw.length === indent) return undefined;
    const line = TEXT_MARK.test(raw) ? withoutTexts(raw) : raw;
    if (line.includes("/") && PATTERN.test(line)) return "/";
    // The indent tells the block of a line. So a line whose indent is not the count of its open blocks needs the parse.
    const outside = this.#level - (CLOSERS.exec(line)?.[1]?.length ?? 0);
    while ((this.#blocks.at(-1) ?? -1) >= outside) this.#blocks.pop();
    if (indent !== 2 * this.#blocks.length) return line.trim();
    this.#end((x) => x.indent > indent || (x.indent === indent && (x.head || x.depth > 0)));
    while ((this.#functions.at(-1) ?? -1) >= indent) this.#functions.pop();
    for (const x of this.#later) x.least = Math.min(x.least, indent);
    if (this.#plain(line, indent)) return undefined;
    const token = TOKEN();
    let depth = 0;
    let before = "";
    /** The depth of a declaration whose next word is a new name, and the depth of its pattern. */
    let declares = -1;
    let pattern = -1;
    /** The depth of the open declaration statement, and the depth of the head of the open loop. */
    let statement = -1;
    let loop = -1;
    /** The names of the open declaration that have no value yet. A read of such a name outside a function has no value. */
    let fresh: string[] = [];
    for (let m = token.exec(line); m !== null; m = token.exec(line)) {
      const [word] = m;
      const last = before;
      before = word;
      if (word === "(" || word === "[" || word === "{") {
        this.#level++;
        if (word === "(") {
          const params = PARAMS();
          params.lastIndex = m.index;
          const found = params.exec(line);
          if (found !== null) {
            this.#addAll(found[1] ?? "", indent, depth);
            fresh = [];
            this.#level--;
            token.lastIndex = params.lastIndex;
            continue;
          }
        } else if (declares === depth && pattern < 0) pattern = depth;
        depth++;
      } else if (word === ")" || word === "]" || word === "}") {
        this.#level--;
        depth = Math.max(0, depth - 1);
        if (pattern === depth) {
          pattern = -1;
          declares = -1;
        } else {
          const now = depth;
          this.#end((x) => x.indent === indent && x.depth > now);
          if (loop > depth) {
            loop = -1;
            statement = -1;
            fresh = [];
          }
        }
      } else if (word === "," || word === ";") {
        const now = depth;
        if (pattern >= 0) continue;
        // The body of an arrow ends here. The variables of a loop have a smaller depth than the marks of its head.
        this.#end((x) => x.indent === indent && x.head && x.depth === now);
        if (statement !== depth) continue;
        fresh = [];
        if (word === ",") declares = depth;
        else statement = -1;
      } else if (/^[A-Za-z_$]/.test(word)) {
        const next = line[token.lastIndex];
        if (last === "." || last === "break" || last === "continue") continue;
        if (next === ":" && (last === "" || last === "{" || last === "," || last === ";" || last === "}")) continue;
        if (word === "function") {
          const head = FUNCTION();
          head.lastIndex = m.index;
          const found = head.exec(line);
          if (found === null) return word;
          if (found[1] !== "") this.#add(found[1] ?? "", indent, depth, false);
          this.#addAll(found[2] ?? "", indent, depth);
          fresh = [];
          token.lastIndex = head.lastIndex;
          continue;
        }
        if (word === "const" || word === "let") {
          if (last === "(") loop = depth;
          declares = depth;
          statement = depth;
          fresh = [];
          continue;
        }
        if (word === "catch" && /^\s*\(/.test(line.slice(token.lastIndex))) {
          const close = line.indexOf(")", token.lastIndex);
          this.#addAll(line.slice(token.lastIndex, close), indent, depth);
          token.lastIndex = close + 1;
          continue;
        }
        if (WORDS.has(word)) continue;
        if (last === "class") {
          this.#add(word, indent, depth, false);
          continue;
        }
        if (declares === depth || pattern >= 0) {
          // The variables of a loop are known in the body of the loop, so they have the depth outside its head.
          const inLoop = loop >= 0 && statement === loop;
          if (!inLoop && statement === 0) this.#declare(word, indent);
          else this.#add(word, indent, inLoop ? loop - 1 : statement, inLoop);
          fresh.push(word);
          if (pattern < 0) declares = -1;
          continue;
        }
        const arrow = ARROW();
        arrow.lastIndex = token.lastIndex;
        if (arrow.test(line)) {
          this.#add(word, indent, depth, true);
          fresh = [];
          token.lastIndex = arrow.lastIndex;
          continue;
        }
        if (fresh.includes(word)) return word;
        if ((this.#counts.get(word) ?? 0) > 0 || this.#known(word)) continue;
        const fn = this.#functions.at(-1);
        if (fn === undefined) return word;
        this.#later.push({ name: word, fn, least: indent });
      }
    }
    if (line.endsWith("=> {")) this.#functions.push(indent);
    if (this.#level > outside) this.#blocks.push(outside);
    return undefined;
  }
}

/**
 * This function gives the first word of a text that can be a fault of a name, or `undefined` if each name is known. Each
 * fault of `faultsOfNames` in a printed module gives a word here. A word here is not always a fault, so a parse decides.
 */
export function suspectName(source: string, known: (name: string) => boolean): string | undefined {
  const scan = new LineScan(known);
  for (const line of source.split("\n")) {
    const found = scan.read(line);
    if (found !== undefined) return found;
  }
  return scan.waiting;
}

/** This function tells if the host of the printer has a global with a name. An op of a domain can read such a name. */
const isGlobal = (name: string): boolean => name in globalThis;

/** The start of the reason of a module with a fault of a name. The tests turn such a refusal into an error. */
export const NAME_FAULT = "the printed module has a fault of a name";

/**
 * This function gives the reason to refuse the text of a module, or `undefined` for a text with no fault of a name
 * (COMPILE.MODULE.NAMES). A text past the stack of the parser gets no reason, because no parse can prove the fault.
 */
export function nameFaultReason(source: string): string | undefined {
  if (suspectName(source, isGlobal) === undefined) return undefined;
  let faults: readonly string[];
  try {
    faults = faultsOfNames(source, isGlobal);
  } catch (thrown) {
    if (thrown instanceof RangeError || (thrown instanceof SyntaxError && thrown.message.startsWith("Not enough stack space"))) return undefined;
    throw thrown;
  }
  return faults.length === 0 ? undefined : `${NAME_FAULT}: ${faults.join(", ")}`;
}
