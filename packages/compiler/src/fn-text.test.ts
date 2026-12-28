import { array, assert, constantFrom, oneof, property, tuple, type Arbitrary } from "fast-check";
import { describe, expect, it } from "vitest";
import { functionText, smallText, treeText } from "./fn-text.ts";

/** This function gives the function of a text. */
function make(text: string): (...a: never[]) => unknown {
  // oxlint-disable-next-line typescript/no-implied-eval -- each text is a constant of this test.
  return new Function(`return (${text});`)() as (...a: never[]) => unknown;
}

/** The forms of one function: each pair differs as the text of two runners differs. */
const SAME: readonly (readonly [string, string])[] = [
  ["(a,b,c)=>(a&&b)||c", "(a,b,c)=>a&&b||c"],
  ["(a      , b      )       => a + b", "(a,b)=>a+b"],
  ["(a) => (a === 1 ? 2 : 3)", "a=>a===1?2:3"],
  ["(from        , to        ) => ({ from, to })", "(from,to)=>({from,to})"],
  ["(a) => 'text'", 'a=>"text"'],
  ["(a) => 0.50", "a=>.5"],
  ["(a) => 0x10", "a=>16"],
  ["(a) => 1000", "a=>1e3"],
  ["(a) => { /* a note */ return a; }", "a=>{return a}"],
  ["(a) => {\n  const b = a\n  return b\n}", "a=>{const b=a;return b}"],
  ['(a) => { const f = (x) => x; return f(a); }', '(a)=>{const f=__name(x=>x,"f");return f(a)}'],
];

describe("the text of a function (COMPILE.MODULE.TEXT)", () => {
  it.each(SAME)("COMPILE.MODULE.TEXT: %s and %s give one text", (a, b) => {
    expect(functionText(make(a))).toBe(functionText(make(b)));
  });

  it("COMPILE.MODULE.TEXT: the parentheses that a value needs stay", () => {
    expect((make(functionText(make("(a,b,c)=>a*(b+c)"))) as unknown as (a: number, b: number, c: number) => number)(2, 3, 4)).toBe(14);
    expect(functionText(make("(a,b)=>({a,b})"))).toContain("({");
  });

  it("COMPILE.MODULE.TEXT: the text gives the values of each kind of literal", () => {
    const f = make(functionText(make("() => [1e999, 2n, /a b/g.source, true, null, `x${1 + 1}`, 'a\"b']")));
    expect(f()).toEqual([Number.POSITIVE_INFINITY, 2n, "a b", true, null, "x2", 'a"b']);
  });

  it("COMPILE.MODULE.TEXT: a call removes only the name of a function", () => {
    expect(functionText(make('(__name) => __name(1, "f")'))).toBe('__name => 1');
    expect(functionText(make("(__name) => __name(1)"))).toBe("__name => __name(1)");
    expect(functionText(make("(__name) => __name(1, 2)"))).toBe("__name => __name(1, 2)");
    expect(functionText(make("(__name) => __name(1, 'f', 3)"))).toBe('__name => __name(1, "f", 3)');
    expect(functionText(make("(g) => g(1, 'f')"))).toBe('g => g(1, "f")');
  });

  it("COMPILE.MODULE.TEXT: a text that is not one expression stays as it is", () => {
    const method = make("({ m(a) { return a; } }).m");
    expect(functionText(method)).toBe(Function.prototype.toString.call(method));
    expect(functionText(Math.max)).toBe(Function.prototype.toString.call(Math.max));
  });
});

/** The small functions: the path without a parser gives the text of each of them. */
const SMALL: Readonly<Record<string, string>> = {
  "(a        , b        )         => a + b": "(a, b) => a + b",
  "(a) => -a": "a => -a",
  "a=>!a": "a => !a",
  "()=>1": "() => 1",
  "(a,b)=>a-b-1": "(a, b) => a - b - 1",
  "(a)=>a . x": "a => a.x",
  "(a)=>a>=0&&!f(a)||a<=9": "a => a >= 0 && !f(a) || a <= 9",
  "(v)=>Number.isFinite(v.x)&&Number.isFinite(v.y)": "v => Number.isFinite(v.x) && Number.isFinite(v.y)",
  "(x,y)=>({x,y})": "(x, y) => ({ x, y })",
  "(a,b)=>({x:Math.min(a.x,b.x),y:-a.y*b.y})": "(a, b) => ({ x: Math.min(a.x, b.x), y: -a.y * b.y })",
};

/** The functions that look like a small function. The path without a parser does not take them, because the printer of the tree gives them another form. */
const NOT_SMALL: readonly string[] = [
  "(a)=>typeof(a)",
  "(a)=>void(a)",
  "(a)=>new(a)",
  "(a)=>delete(a.b)",
  "(a)=>a in(a)",
  "(a)=>(a)",
  "(a,)=>a",
  "(a)=>f(a,)",
  "(a)=>({a,})",
  "(a)=>({...a})",
  "(a)=>f(...a)",
  "(a)=>a+.5",
  "(a)=>a+0.50",
  "(a)=>a+1e3",
  "(a)=>a+0x10",
  "(a)=>a+1_0",
  "(a)=>a+1n",
  "(a)=>a- -a",
  "(a)=>a+ +a",
  "(a)=>- -a",
  "(a)=>!!a",
  "(a)=>+a",
  "(a)=>a**2",
  "(a)=>a?a:1",
  "(a)=>a??1",
  "(a)=>a?.b",
  "(a)=>a[0]",
  "(a)=>'a'",
  "(a)=>`a`",
  "(a)=>/a/",
  "(a)=>/a*b/",
  "(a)=>/*b*/a",
  "(a)=>{}",
  "(a)=>({})",
  "(a)=>({a(b){}})",
  "(a)=>({'a':a})",
  "(a=1)=>a",
  "({a})=>a",
  "([a])=>a",
  "(...a)=>a",
  "(a)=>(b)=>a",
  "(a)=>f(a)(a)",
  "(a)=>f(a).b",
  "(a)=>f(g(a))",
  "async(a)=>a",
  "async a=>a",
  "function(a){return a}",
];

/** The parts of a random function. The signs and the spaces between them also give texts that are not small, and texts that do not parse. */
const PARTS: Arbitrary<string> = constantFrom("a", "b", "c.d", "a.x.y", "f(a)", "Math.max(a,b)", "g()", "f(a, 1)", "0", "7", "10", "1.5", "!a", "-a", "!f(b)", "(a)", "(a+b)", "typeof a", "typeof(a)", "'s'", "a[0]");
const OPS: Arbitrary<string> = constantFrom("+", " - ", "*", "/", "%", "===", " !== ", "<", "<=", ">", " >=", "&&", "||", "**", "??", "in", "==", ">>", "|", "=>", "?", ",");
const HEADS: Arbitrary<string> = constantFrom("a", "(a)", "( a , b )", "()", "(a,b,)", "(a, b = 1)", "async(a)", "$_1");
const CHAIN: Arbitrary<string> = tuple(PARTS, array(tuple(OPS, PARTS), { maxLength: 4 })).map(([first, rest]) => first + rest.flat().join(""));
const FIELDS: Arbitrary<string> = array(oneof(constantFrom("a", "b", "...a", "'k': a"), tuple(constantFrom("k", "x", "if"), constantFrom(":", " : "), CHAIN).map((x) => x.join(""))), { maxLength: 3 }).map((x) => `({${x.join(" , ")}})`);

/** This function tells if a text is the text of one function. A text such as `a=>a,a` is two expressions, so no function has it. */
function isFunctionText(raw: string): boolean {
  try {
    const f: unknown = make(raw);
    return typeof f === "function" && Function.prototype.toString.call(f) === raw;
  } catch {
    return false;
  }
}

describe("the text of a small function without the parser (COMPILE.MODULE.TEXT)", () => {
  it.each(Object.entries(SMALL))("COMPILE.MODULE.TEXT: %s has the text of the tree", (raw, text) => {
    expect(smallText(raw)).toBe(text);
    expect(treeText(raw)).toBe(text);
  });

  it.each(NOT_SMALL)("COMPILE.MODULE.TEXT: %s goes to the parser", (raw) => {
    expect(isFunctionText(raw)).toBe(true);
    expect(smallText(raw)).toBeUndefined();
  });

  it("COMPILE.MODULE.TEXT: a random function has the text of the tree, or it goes to the parser", async () => {
    let small = 0;
    await assert(
      property(HEADS, constantFrom("=>", " => ", "\n=>\n"), oneof(CHAIN, FIELDS), (head, arrow, body) => {
        const raw = head + arrow + body;
        const text = isFunctionText(raw) ? smallText(raw) : undefined;
        if (text === undefined) return;
        small += 1;
        expect(text).toBe(treeText(raw));
      }),
      { numRuns: 3000 },
    );
    expect(small).toBeGreaterThan(100);
  });
});
