/**
 * The import and export of documents: JSON, a share link, and the automatic save in the browser. `csv.ts` has the CSV.
 */
import { toBook, type Book } from "./book.ts";

/** This function gives the JSON text of a book: each table of the document. */
export const exportJson = (book: Book): string => JSON.stringify(book, null, 2);

/**
 * This function reads a book from JSON text. The JSON of a single table gives a book with one table. A text that is not
 * a valid book or table gives `undefined`.
 */
export function importJson(text: string): Book | undefined {
  try {
    const u: unknown = JSON.parse(text);
    return toBook(u);
  } catch {
    return undefined;
  }
}

const toBase64Url = (bytes: Uint8Array): string => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const fromBase64Url = (text: string): Uint8Array => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** The most bytes of the JSON text of a share link. A small link can inflate to gigabytes, so the decode stops here. */
const SHARE_LIMIT = 5 * 1024 * 1024;

/** This function sends bytes through a stream. With `limit`, more output bytes than the limit throw an error. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Number.POSITIVE_INFINITY): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new RangeError(`the text is larger than ${limit} bytes`);
    }
    chunks.push(r.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** This function encodes a book for the address of a share link: compressed JSON in base64url. */
export async function encodeShare(book: Book): Promise<string> {
  return toBase64Url(await pipe(new TextEncoder().encode(JSON.stringify(book)), new CompressionStream("deflate-raw")));
}

/** This function decodes a share link, or gives `undefined` for a broken link. */
export async function decodeShare(text: string): Promise<Book | undefined> {
  try {
    const json = new TextDecoder().decode(await pipe(fromBase64Url(text), new DecompressionStream("deflate-raw"), SHARE_LIMIT));
    return importJson(json);
  } catch {
    return undefined;
  }
}

const STORE = "vex-sheet:v1";

/** This function saves a document in the browser. A browser without storage does not save it. */
export function saveLocal(book: Book): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(book));
  } catch {
    // A private window or blocked storage: the app works without the automatic save.
  }
}

/** This function gives the document that the browser saved, or `undefined`. */
export function loadLocal(): Book | undefined {
  try {
    const text = localStorage.getItem(STORE);
    return text === null ? undefined : importJson(text);
  } catch {
    return undefined;
  }
}
