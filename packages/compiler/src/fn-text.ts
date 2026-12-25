/**
 * The text of a function of a domain (COMPILE.MODULE.TEXT). JavaScript gives a text that depends on the loader.
 * A runner can keep the spaces of the types, drop parentheses or change a quote. A module copies such a text,
 * so this file parses it and prints the tree. Equal trees give equal bytes under each runner.
 */
import { parseExpressionAt } from "acorn";
import { GENERATOR, generate, type Generator, type State } from "astring";

/** A node of the tree. The printer reads only these fields. */
interface TreeNode {
  readonly type: string;
  readonly value?: unknown;
  readonly name?: string;
  readonly callee?: TreeNode;
  readonly arguments?: readonly TreeNode[];
}

/** The printer of one kind of node. */
type Print = (node: TreeNode, state: State) => void;

/** The printers of the kinds of nodes that the default printer does not change. */
const PRINTERS = GENERATOR as unknown as Readonly<Record<string, Print>>;

/** This function tells if a call only names a function: the runner `tsx` wraps each named function in such a call. */
function isNameCall(node: TreeNode): boolean {
  const [, name] = node.arguments as readonly TreeNode[];
  return node.callee?.name === "__name" && node.arguments?.length === 2 && typeof name?.value === "string";
}

/** The printers that give one form to each literal, and that remove a call that only names a function. */
const TEXT_PRINTERS: Readonly<Record<string, Print>> = {
  ...PRINTERS,
  Literal: (node, state) => {
    if (typeof node.value === "string") state.write(JSON.stringify(node.value));
    else if (typeof node.value === "number" && Number.isFinite(node.value)) state.write(String(node.value));
    else (PRINTERS["Literal"] as Print)(node, state);
  },
  CallExpression(node, state) {
    const [fn] = node.arguments as readonly TreeNode[];
    if (isNameCall(node)) (TEXT_PRINTERS[(fn as TreeNode).type] as Print).call(TEXT_PRINTERS, fn as TreeNode, state);
    else (PRINTERS["CallExpression"] as Print).call(TEXT_PRINTERS, node, state);
  },
};

/** The parameters of a small function: names only. */
const PARAMS = /^(?:\([\w$,]*\)|[\w$]+)$/;

/**
 * The values of a small function: one value, or the fields of an object. A value is a chain of names, digits and calls
 * with operators between them. The pattern is short, because the first run of a large pattern costs as much as the parser.
 */
const VALUES = /^-?(?:!?[\w$.]+(?:\([\w$.,]*\))?(?:[=!]==|[<>]=?|&&|\|\||[-+*/%]|[,:]-?|$))+$/;

/**
 * The forms that `VALUES` accepts, but the printer of the tree writes in a different form. They are a comma at an end, a
 * spread, a long number and an operator that is a word.
 */
const OTHER_FORM = /,[)}]|\.\.|\.\d|(?<![\w$.])\d[\w.]|\b(?:typeof|void|delete|new)\(/;

/** The signs that have a space on one side or on the two sides. A `-` with no value before it is a part of its value. */
const SIGNS = /[=!]==|[<>]=?|&&|\|\||[+*/%,:]|(?<=[\w$)])-/g;

/** This function gives a sign with its spaces. */
const spaced = (sign: string): string => (sign === "," || sign === ":" ? `${sign} ` : ` ${sign} `);

/**
 * This function gives the text of a small arrow function without a parser, or `undefined` for each other text. Most ops
 * of the domains are such functions, for example `(a, b) => a + b`. A print whose ops are all small does not start the
 * parser. In a fresh process, that first run is a large part of the time of a small print (COMPILE.MODULE.COST).
 *
 * The text of a function always parses, so the patterns do not examine the syntax. A small function has no text and no
 * parentheses around a value. Thus the printer of the tree changes only its spaces and the parentheses of one parameter.
 */
export function smallText(raw: string): string | undefined {
  // Two words side by side have a word of the language, for example `a in b`.
  if (/[\w$]\s+[\w$]/.test(raw)) return undefined;
  const text = raw.replaceAll(/\s+/g, "");
  const at = text.indexOf("=>");
  const head = text.slice(0, at);
  const body = text.slice(at + 2);
  const fields = body.startsWith("({") && body.endsWith("})");
  const values = fields ? body.slice(2, -2) : body;
  if (at < 0 || !PARAMS.test(head) || !VALUES.test(values) || OTHER_FORM.test(text)) return undefined;
  const params = head === "()" || head.includes(",") ? head.replaceAll(",", ", ") : head.replaceAll(/[()]/g, "");
  const out = values.replaceAll(SIGNS, spaced);
  return `${params} => ${fields ? `({ ${out} })` : out}`;
}

/** This function gives the text of a function through the tree of the parser. */
export function treeText(raw: string): string {
  try {
    const tree = parseExpressionAt(raw, 0, { ecmaVersion: "latest" });
    if (tree.end !== raw.length) return raw;
    return generate(tree, { generator: TEXT_PRINTERS as unknown as Generator, indent: "", lineEnd: " " });
  } catch {
    return raw;
  }
}

/**
 * This function gives the text of a function, in one form for each runner. A text that does not parse as one expression
 * stays as it is, for example a method or a native function. A module refuses such a text when it tries the copy.
 */
export function functionText(f: (...a: never[]) => unknown): string {
  const raw = Function.prototype.toString.call(f);
  return smallText(raw) ?? treeText(raw);
}
