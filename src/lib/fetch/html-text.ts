/**
 * HTML to readable text. A single forward scan: the input is a stranger's page of up to 2 MB, so
 * nothing here may backtrack or rescan.
 */
const SKIPPED = new Set(["script", "style", "noscript", "template", "svg", "title", "iframe"]);
const BLOCK = new Set(
  "address article aside blockquote br dd div dl dt fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split(
    " ",
  ),
);
const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  bull: "•",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

const decodeEntities = (text: string) =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const point =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });

export function htmlToText(html: string): string {
  // ASCII only: full lowercasing can change the length ("İ"), and positions are shared with `html`.
  const lower = html.replace(/[A-Z]+/g, (s) => s.toLowerCase());
  const out: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open === -1) {
      out.push(html.slice(at));
      break;
    }
    out.push(html.slice(at, open));

    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end === -1) break;
      at = end + 3;
      continue;
    }
    // "a < b" is text, not a tag.
    if (!/[a-z/!?]/i.test(html[open + 1] ?? "")) {
      out.push("<");
      at = open + 1;
      continue;
    }
    const close = html.indexOf(">", open + 1);
    if (close === -1) break;
    const closing = html[open + 1] === "/";
    const name = /^[a-z0-9]*/.exec(lower.slice(open + (closing ? 2 : 1), open + 16))?.[0] ?? "";
    at = close + 1;

    if (!closing && SKIPPED.has(name) && html[close - 1] !== "/") {
      const end = lower.indexOf(`</${name}`, at);
      const endClose = end === -1 ? -1 : html.indexOf(">", end);
      // Unclosed: the rest of the page belongs to it. Stopping here keeps the scan linear.
      if (endClose === -1) break;
      at = endClose + 1;
      continue;
    }
    out.push(BLOCK.has(name) ? "\n" : " ");
  }

  return decodeEntities(out.join(""))
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
