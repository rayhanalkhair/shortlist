import { createServer, request as httpRequest, type RequestListener, type Server } from "node:http";
import type { RequestOptions } from "node:https";
import type { AddressInfo, LookupFunction } from "node:net";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPublicAddress } from "./address";
import { htmlToText } from "./html-text";
import { FETCH_MAX_BYTES, safeFetchText, type FetchDeps } from "./safe-fetch";

const PUBLIC = "93.184.216.34";

/**
 * A real local HTTP server stands in for the internet. The injected `request` records where the
 * code under test wanted to connect (host and the pinned lookup's answer), then goes to the local
 * server. The checks before and after the socket are the real ones.
 */
let server: Server;
let port = 0;
let handler: RequestListener = (_req, res) => res.end();
beforeAll(async () => {
  server = createServer((req, res) => {
    handler(req, res);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

interface Dial {
  host: string;
  pinned: string;
  path: string;
  agent: unknown;
}

function net(answers: Record<string, string[] | string[][]> = {}, extra: Partial<FetchDeps> = {}) {
  const dials: Dial[] = [];
  const lookups: string[] = [];
  const deps: Partial<FetchDeps> = {
    resolve: (host) => {
      lookups.push(host);
      const entry = answers[host] ?? [PUBLIC];
      // A list of lists is a different answer per lookup (DNS rebinding).
      const now = Array.isArray(entry[0])
        ? ((entry as string[][])[Math.min(lookups.length, entry.length) - 1] ?? [])
        : (entry as string[]);
      return Promise.resolve(
        now.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
      );
    },
    request: (options: RequestOptions, onResponse) => {
      let pinned = "";
      (options.lookup as LookupFunction)("anything", {}, (_e, address) => {
        pinned = address as string;
      });
      dials.push({
        host: String(options.host),
        pinned,
        path: String(options.path),
        agent: options.agent,
      });
      return httpRequest(
        {
          host: "127.0.0.1",
          port,
          path: options.path,
          headers: options.headers,
          signal: options.signal,
          agent: false,
        },
        onResponse,
      );
    },
    ...extra,
  };
  return { deps, dials, lookups };
}

const page = (body: string | Buffer, headers: Record<string, string> = {}) => {
  handler = (_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers });
    res.end(body);
  };
};

const errorOf = async (url: string, deps: Partial<FetchDeps>) => {
  const result = await safeFetchText(url, deps);
  return result.ok ? null : result.error.message;
};

describe("addresses", () => {
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "100.127.255.254",
    "127.0.0.1",
    "127.255.255.254",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:93.184.216.34",
    "::127.0.0.1",
    "64:ff9b::7f00:1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "fe80::1%eth0",
    "ff02::1",
    "2001::1",
    "2001:db8::1",
    "2002:7f00:1::",
    "not-an-ip",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([PUBLIC, "8.8.8.8", "100.63.255.255", "172.32.0.1", "2606:4700:4700::1111"])(
    "allows %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe("links refused before any connection", () => {
  it.each([
    "http://example.test/",
    "ftp://example.test/",
    "file:///etc/passwd",
    "https://example.test:8080/",
    "https://user:pass@example.test/",
    "https://user@example.test/",
    "https://127.0.0.1/",
    "https://10.0.0.5/",
    "https://100.64.1.1/",
    "https://169.254.169.254/latest/meta-data/",
    "https://0.0.0.0/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[fc00::1]/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://0x7f.0.0.1/",
    "https://017700000001/",
    "https://127.1/",
    "not a link",
    `https://example.test/${"a".repeat(3000)}`,
  ])("%s", async (url) => {
    const { deps, dials, lookups } = net();
    expect(await errorOf(url, deps)).not.toBeNull();
    expect(dials).toEqual([]);
    expect(lookups).toEqual([]);
  });

  it("refuses a name that resolves to a private address, even next to a public one", async () => {
    const { deps, dials } = net({ "evil.test": [PUBLIC, "10.0.0.1"] });
    expect(await errorOf("https://evil.test/", deps)).toMatch(/private/);
    expect(dials).toEqual([]);
  });

  it("refuses a name with no answer", async () => {
    const { deps, dials } = net({ "gone.test": [] });
    expect(await errorOf("https://gone.test/", deps)).not.toBeNull();
    expect(dials).toEqual([]);
  });
});

describe("fetching", () => {
  it("returns the page text, connecting to the address it checked", async () => {
    page(
      "<html><head><title>x</title></head><body><h1>Engineer</h1><p>React &amp; Node</p></body>",
    );
    const { deps, dials, lookups } = net();
    const result = await safeFetchText("https://jobs.example.test/post?id=1#top", deps);
    expect(result).toEqual({
      ok: true,
      data: { url: "https://jobs.example.test/post?id=1#top", text: "Engineer\n\nReact & Node" },
    });
    expect(dials).toEqual([
      { host: "jobs.example.test", pinned: PUBLIC, path: "/post?id=1", agent: false },
    ]);
    expect(lookups).toHaveLength(1);
  });

  it("connects over IPv4 when a name has both kinds of address", async () => {
    page("<p>ok</p>");
    const { deps, dials } = net({ "dual.test": ["2606:4700:4700::1111", PUBLIC] });
    expect((await safeFetchText("https://dual.test/", deps)).ok).toBe(true);
    expect(dials[0]?.pinned).toBe(PUBLIC);
  });

  it("is not fooled by a second DNS answer (rebinding)", async () => {
    page("<p>ok</p>");
    const { deps, dials, lookups } = net({ "rebind.test": [[PUBLIC], ["127.0.0.1"]] });
    expect((await safeFetchText("https://rebind.test/", deps)).ok).toBe(true);
    expect(dials[0]?.pinned).toBe(PUBLIC);
    expect(lookups).toHaveLength(1);
  });

  it("checks every redirect and refuses one that leads inside", async () => {
    for (const location of [
      "https://127.0.0.1/admin",
      "http://example.test/",
      "https://internal.test/",
    ]) {
      handler = (_req, res) => {
        res.writeHead(302, { location });
        res.end();
      };
      const { deps, dials } = net({ "internal.test": ["192.168.0.10"] });
      expect(await errorOf("https://start.test/", deps)).not.toBeNull();
      expect(dials).toHaveLength(1);
    }
  });

  it("follows three redirects and stops at the fourth", async () => {
    let hops = 0;
    let limit = 3;
    handler = (_req, res) => {
      if (hops++ < limit) {
        res.writeHead(301, { location: `/hop${String(hops)}` });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("done");
    };
    const first = net();
    const good = await safeFetchText("https://r.test/", first.deps);
    expect(good.ok && good.data).toEqual({ url: "https://r.test/hop3", text: "done" });
    hops = 0;
    limit = 4;
    expect(await errorOf("https://r.test/", net().deps)).toMatch(/too many/);
  });

  it("stops a stream over the cap that never states its length", async () => {
    let sent = 0;
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      const chunk = Buffer.alloc(64 * 1024, "a");
      const push = () => {
        while (!res.destroyed && sent < 64 * FETCH_MAX_BYTES) {
          sent += chunk.length;
          if (!res.write(chunk)) {
            res.once("drain", push);
            return;
          }
        }
        res.end();
      };
      push();
    };
    expect(await errorOf("https://big.test/", net().deps)).toMatch(/too large/);
    expect(sent).toBeLessThan(16 * FETCH_MAX_BYTES);
  });

  it("accepts a page exactly at the cap", async () => {
    page("a".repeat(FETCH_MAX_BYTES), { "content-type": "text/plain" });
    expect((await safeFetchText("https://edge.test/", net().deps)).ok).toBe(true);
  });

  it.each([
    ["gzip", gzipSync],
    ["br", brotliCompressSync],
  ])("refuses a %s body that expands past the cap", async (encoding, compress) => {
    const bomb = compress(Buffer.alloc(FETCH_MAX_BYTES * 8, "a"));
    expect(bomb.length).toBeLessThan(100_000);
    page(bomb, { "content-encoding": encoding });
    expect(await errorOf("https://bomb.test/", net().deps)).toMatch(/too large/);
  });

  it("reads an honest compressed page", async () => {
    page(gzipSync("<p>compressed</p>"), { "content-encoding": "gzip" });
    const result = await safeFetchText("https://z.test/", net().deps);
    expect(result.ok && result.data.text).toBe("compressed");
  });

  it("refuses an encoding it cannot check, and a broken compressed body", async () => {
    page("x", { "content-encoding": "compress" });
    expect(await errorOf("https://c.test/", net().deps)).not.toBeNull();
    page("not gzip at all", { "content-encoding": "gzip" });
    expect(await errorOf("https://c.test/", net().deps)).not.toBeNull();
  });

  it("gives up on a server that never answers, or stops half way", async () => {
    handler = () => undefined;
    const silent = net({}, { timeoutMs: 200 });
    expect(await errorOf("https://slow.test/", silent.deps)).toMatch(/too long/);
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.write("half");
    };
    expect(await errorOf("https://slow.test/", net({}, { timeoutMs: 200 }).deps)).toMatch(
      /too long/,
    );
  });

  it("gives up on a DNS lookup that hangs", async () => {
    const { deps, dials } = net({}, { timeoutMs: 100 });
    deps.resolve = () => new Promise(() => undefined);
    expect(await errorOf("https://dns.test/", deps)).toMatch(/too long/);
    expect(dials).toEqual([]);
  });

  it("does not pass off a cut connection as a whole page", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain", "content-length": "1000" });
      res.write("half", () => res.socket?.destroy());
    };
    expect(await errorOf("https://cut.test/", net().deps)).not.toBeNull();
  });

  it("refuses error pages, non-text types and empty pages", async () => {
    handler = (_req, res) => {
      res.writeHead(403, { "content-type": "text/html" });
      res.end("<p>blocked</p>");
    };
    expect(await errorOf("https://e.test/", net().deps)).not.toBeNull();
    page("%PDF-1.7", { "content-type": "application/pdf" });
    expect(await errorOf("https://e.test/", net().deps)).toMatch(/not a text page/);
    page("<script>app()</script>");
    expect(await errorOf("https://e.test/", net().deps)).toMatch(/No text/);
  });
});

describe("html to text", () => {
  it("drops scripts, styles and comments, keeps blocks apart and decodes entities", () => {
    expect(
      htmlToText(
        "<style>p{}</style><!-- c --><div>One<br>Two</div><script>var a = '</p>'</script><ul><li>R&#38;D &#x41;</li></ul> 2 < 3",
      ),
    ).toBe("One\nTwo\n\nR&D A\n\n2 < 3");
  });

  it("keeps its place when lowercasing would change the length", () => {
    expect(htmlToText("İİİ<p>hello</p><SCRIPT>alert(1)</SCRIPT>tail")).toBe(
      "İİİ\nhello\n tail".replace("\n tail", "\ntail"),
    );
  });

  it("stays linear on hostile markup", () => {
    const started = performance.now();
    htmlToText("<script>".repeat(200_000));
    htmlToText(`${"<head>".repeat(350_000)}x</head`);
    htmlToText(`${"<title>".repeat(300_000)}x</title`);
    htmlToText("<!--".repeat(200_000));
    htmlToText("<a ".repeat(200_000));
    htmlToText("</".repeat(200_000));
    htmlToText("<svg>x</svg".repeat(100_000));
    htmlToText("& ".repeat(500_000));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("safeFetchText: job sites are never requested (D9)", () => {
  it("refuses them and their subdomains before any lookup", async () => {
    for (const url of [
      "https://www.linkedin.com/jobs/view/1",
      "https://linkedin.com./jobs/view/1",
      "https://id.jobstreet.com/job/1",
      "https://www.jobstreet.co.id/job/1",
      "https://glints.com/id/opportunities/jobs/1",
      "https://lnkd.in/abc",
    ]) {
      const { deps, dials, lookups } = net();
      const result = await safeFetchText(url, deps);
      expect(result.ok, url).toBe(false);
      expect([dials, lookups], url).toEqual([[], []]);
    }
  });

  it("refuses a redirect to one, and leaves look-alike names alone", async () => {
    handler = (_req, res) => {
      res.writeHead(302, { location: "https://www.linkedin.com/jobs/view/1" }).end();
    };
    const hop = net();
    expect((await safeFetchText("https://short.example.test/x", hop.deps)).ok).toBe(false);
    expect(hop.dials.map((d) => d.host)).toEqual(["short.example.test"]);

    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" }).end("hello");
    };
    expect((await safeFetchText("https://notlinkedin.com/x", net().deps)).ok).toBe(true);
  });
});
