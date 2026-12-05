import { describe, expect, it } from "vitest";
import {
  addressOf,
  dmarcPassed,
  envelopeAddress,
  fromAddress,
  type Header,
} from "../../src/features/intake/email/sender.ts";

const auth = (value: string): Header => ({ name: "Authentication-Results", value });
const PASS =
  "mx.google.com; dkim=pass header.i=@linkedin.com; dmarc=pass (p=REJECT) header.from=linkedin.com";

describe("addresses", () => {
  it("reads one address and refuses unclear ones", () => {
    expect(addressOf("Jobs <Alerts@LinkedIn.com>")).toBe("alerts@linkedin.com");
    expect(addressOf('"a <x@linkedin.com>" <evil@example.test>')).toBe("evil@example.test");
    expect(addressOf("<a@example.test> <b@example.test>")).toBeNull();
    expect(addressOf("a@example.test, b@example.test")).toBeNull();
    expect(addressOf("not an address")).toBeNull();
  });

  it("refuses a mail with two From headers", () => {
    const from = { name: "From", value: "a@linkedin.com" };
    expect(fromAddress([from, from])).toBeNull();
    expect(fromAddress([from])).toBe("a@linkedin.com");
    expect(envelopeAddress([{ name: "Return-Path", value: "<b@example.test>" }])).toBe(
      "b@example.test",
    );
  });
});

describe("dmarcPassed", () => {
  const from = "alerts@linkedin.com";

  it("accepts Gmail's own pass for the From domain or a parent of it", () => {
    expect(dmarcPassed([auth(PASS)], from)).toBe(true);
    expect(dmarcPassed([auth(PASS)], "alerts@e.linkedin.com")).toBe(true);
  });

  it("refuses a failure, another domain, another server, and no header", () => {
    expect(dmarcPassed([auth(PASS.replace("dmarc=pass", "dmarc=fail"))], from)).toBe(false);
    expect(dmarcPassed([auth(PASS)], "alerts@notlinkedin.com")).toBe(false);
    expect(dmarcPassed([auth(PASS.replace("mx.google.com", "mx.evil.test"))], from)).toBe(false);
    expect(dmarcPassed([], from)).toBe(false);
  });

  it("still reads a pass beside a quoted value", () => {
    const value = `mx.google.com; spf=pass smtp.mailfrom="a b"@linkedin.com; dmarc=pass header.from=linkedin.com`;
    expect(dmarcPassed([auth(value)], from)).toBe(true);
  });

  it("looks only at the first header", () => {
    const failed = auth("mx.google.com; dmarc=fail header.from=linkedin.com");
    expect(dmarcPassed([failed, auth(PASS)], from)).toBe(false);
  });

  it("is not fooled by a result hidden in a quoted string or a comment", () => {
    for (const value of [
      'mx.google.com; spf=pass smtp.mailfrom="x; dmarc=pass header.from=linkedin.com"@evil.test',
      "mx.google.com; spf=pass (x; dmarc=pass header.from=linkedin.com ) smtp.mailfrom=a@evil.test",
      'mx.google.com; spf=pass smtp.mailfrom="x; dmarc=pass header.from=linkedin.com@evil.test',
      "mx.google.com; dmarc=pass header.from=linkedin.com; dmarc=fail header.from=evil.test",
      "mx.google.com; dmarc=pass header.from=com",
      'mx.google.com; spf=pass smtp.mailfrom="x; dmarc=pass header.from=linkedin.com ',
    ]) {
      expect(dmarcPassed([auth(value)], from), value).toBe(false);
    }
  });
});
