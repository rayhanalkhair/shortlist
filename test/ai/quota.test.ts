import { describe, expect, it } from "vitest";
import { BACKGROUND_LIMITS, GROQ_LIMITS } from "../../src/config/ai.ts";
import { evaluateQuota, nextUtcMidnight, startOfUtcDay } from "../../src/lib/ai/quota.ts";

const NOW = new Date("2026-11-30T10:30:00.000Z");
const EMPTY = {
  minuteTokens: 0,
  minuteCalls: 0,
  dayTokens: 0,
  dayCalls: 0,
  backgroundDayTokens: 0,
  backgroundMinuteTokens: 0,
};
const L = GROQ_LIMITS;

const blockedReason = (est: number, usage: Partial<typeof EMPTY>) => {
  const d = evaluateQuota(est, { ...EMPTY, ...usage }, NOW);
  return d.ok ? "ok" : d.reason;
};

describe("evaluateQuota: request budget", () => {
  it("allows exactly the maximum request size and blocks one token more", () => {
    expect(blockedReason(L.maxRequestTokens, {})).toBe("ok");
    expect(blockedReason(L.maxRequestTokens + 1, {})).toBe("input_too_large");
  });

  it("explains that the input is too large and does not mention a reset", () => {
    const d = evaluateQuota(L.maxRequestTokens + 1, EMPTY, NOW);
    expect(d).toMatchObject({ ok: false, reason: "input_too_large", resetsAt: null });
    expect(d.ok ? "" : d.message).toMatch(/too long|shorten/i);
  });
});

describe("evaluateQuota: rolling minute", () => {
  it("allows tokens up to exactly the limit and blocks one over", () => {
    expect(blockedReason(1000, { minuteTokens: L.tokensPerMinute - 1000 })).toBe("ok");
    expect(blockedReason(1000, { minuteTokens: L.tokensPerMinute - 999 })).toBe("minute_tokens");
  });

  it("allows the 30th request in a minute and blocks the 31st", () => {
    expect(blockedReason(100, { minuteCalls: L.requestsPerMinute - 1 })).toBe("ok");
    expect(blockedReason(100, { minuteCalls: L.requestsPerMinute })).toBe("minute_requests");
  });

  it("tells the user to wait a minute and gives no reset time", () => {
    const d = evaluateQuota(1000, { ...EMPTY, minuteTokens: L.tokensPerMinute }, NOW);
    expect(d).toMatchObject({ ok: false, resetsAt: null });
    expect(d.ok ? "" : d.message).toMatch(/minute/i);
  });
});

describe("evaluateQuota: UTC day", () => {
  it("allows tokens up to exactly the daily limit and blocks one over", () => {
    expect(blockedReason(1000, { dayTokens: L.tokensPerDay - 1000 })).toBe("ok");
    expect(blockedReason(1000, { dayTokens: L.tokensPerDay - 999 })).toBe("day_tokens");
  });

  it("allows the 950th request of the day and blocks the 951st", () => {
    expect(blockedReason(100, { dayCalls: L.requestsPerDay - 1 })).toBe("ok");
    expect(blockedReason(100, { dayCalls: L.requestsPerDay })).toBe("day_requests");
  });

  it("reports the next 00:00 UTC (07:00 WIB) as the reset", () => {
    const d = evaluateQuota(1000, { ...EMPTY, dayTokens: L.tokensPerDay }, NOW);
    expect(d).toMatchObject({ ok: false, reason: "day_tokens" });
    expect(d.ok ? null : d.resetsAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(d.ok ? "" : d.message).toContain("07:00 WIB");
  });

  it("names the day limit, not the minute limit, when both are exceeded (waiting a minute would not help)", () => {
    expect(
      blockedReason(1000, { minuteTokens: L.tokensPerMinute, dayTokens: L.tokensPerDay }),
    ).toBe("day_tokens");
  });
});

describe("evaluateQuota: nothing used", () => {
  it("allows a normal request", () => {
    expect(evaluateQuota(3000, EMPTY, NOW)).toEqual({ ok: true });
  });
});

describe("UTC day helpers", () => {
  it("starts the day at 00:00 UTC regardless of the time", () => {
    expect(startOfUtcDay(new Date("2026-11-30T23:59:59.999Z")).toISOString()).toBe(
      "2026-11-30T00:00:00.000Z",
    );
    expect(startOfUtcDay(new Date("2026-11-30T00:00:00.000Z")).toISOString()).toBe(
      "2026-11-30T00:00:00.000Z",
    );
  });

  it("resets at the next 00:00 UTC, including across a month and year end", () => {
    expect(nextUtcMidnight(new Date("2026-11-30T23:59:59.999Z")).toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
    expect(nextUtcMidnight(new Date("2026-12-31T12:00:00.000Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(nextUtcMidnight(new Date("2026-12-01T00:00:00.000Z")).toISOString()).toBe(
      "2026-12-02T00:00:00.000Z",
    );
  });
});

describe("evaluateQuota: background work (D11)", () => {
  const bg = (est: number, usage: Partial<typeof EMPTY>) => {
    const d = evaluateQuota(est, { ...EMPTY, ...usage }, NOW, "background");
    return d.ok ? "ok" : d.reason;
  };
  const B = BACKGROUND_LIMITS;

  it("is capped at 40% of the minute window and a share of the day", () => {
    expect(B.tokensPerMinute).toBe(3200);
    expect(B.tokensPerDay).toBe(40_000);
  });

  it("refuses a request that could never fit the background minute", () => {
    expect(bg(B.tokensPerMinute, {})).toBe("ok");
    expect(bg(B.tokensPerMinute + 1, {})).toBe("input_too_large");
  });

  it("holds at most 3,200 tokens of the minute window", () => {
    expect(bg(1000, { backgroundMinuteTokens: 2200 })).toBe("ok");
    expect(bg(1000, { backgroundMinuteTokens: 2201 })).toBe("background_minute");
  });

  it("stops at its daily share, counting only background tokens", () => {
    expect(bg(1000, { backgroundDayTokens: 39_000 })).toBe("ok");
    expect(bg(1000, { backgroundDayTokens: 39_001 })).toBe("background_day");
    expect(bg(1000, { dayTokens: 100_000 })).toBe("ok");
  });

  it("is still bound by the shared limits", () => {
    expect(bg(1000, { minuteTokens: L.tokensPerMinute - 999 })).toBe("minute_tokens");
    expect(bg(1000, { dayTokens: L.tokensPerDay - 999 })).toBe("day_tokens");
  });

  it("does not bind interactive calls", () => {
    const usage = { ...EMPTY, backgroundMinuteTokens: 3200, backgroundDayTokens: 40_000 };
    expect(evaluateQuota(5000, usage, NOW).ok).toBe(true);
  });
});
