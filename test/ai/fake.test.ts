import { describe, expect, it } from "vitest";
import { createFakeAdapter } from "../../src/lib/ai/adapters/fake.ts";
import { ProviderError } from "../../src/lib/ai/types.ts";
import { defineAdapterContract, requestFor } from "./contract.ts";

defineAdapterContract("fake", () => createFakeAdapter());

describe("fake adapter", () => {
  it("is deterministic", async () => {
    const adapter = createFakeAdapter();
    const a = await adapter.complete(requestFor("parse_job"));
    const b = await adapter.complete(requestFor("parse_job"));
    expect(a).toEqual(b);
  });

  it("fails with a ProviderError for a feature it has no fixture for", async () => {
    const adapter = createFakeAdapter();
    await expect(
      adapter.complete(requestFor("fit", { schemaName: "no_such_feature" })),
    ).rejects.toMatchObject({
      name: "ProviderError",
      kind: "upstream",
      code: "no_fixture",
    });
    await expect(
      adapter.complete(requestFor("fit", { schemaName: "no_such_feature" })),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it("serves a custom fixture set", async () => {
    const adapter = createFakeAdapter({ fit: { hello: "world" } });
    const response = await adapter.complete(requestFor("fit"));
    expect(JSON.parse(response.content ?? "")).toEqual({ hello: "world" });
  });
});
