import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setJobStatus, submitApplication } from "../../src/features/jobs/service.ts";
import { answerBank, applicationAnswers, jobs } from "../../src/lib/db/schema/index.ts";
import type { JobStatus } from "../../src/features/jobs/status.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

/** Constraints of the apply tables (spec §10.3, §12). */
export function defineApplySuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`apply tables (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;
    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, `apply-db-${label}-`);
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const saved = (ownerId: string, key: "notice_period" | "custom") =>
      handle.db.insert(answerBank).values({ ownerId, key, label: "L", text: "T" });
    const written = (ownerId: string, jobId: string, key: "why_company" | "custom") =>
      handle.db.insert(applicationAnswers).values({ ownerId, jobId, key, text: "T", source: "ai" });

    it("holds one answer per fixed kind and any number of custom ones", async () => {
      const { ownerId } = await world.scene();
      await saved(ownerId, "notice_period");
      await expect(saved(ownerId, "notice_period")).rejects.toThrow();
      await saved(ownerId, "custom");
      await expect(saved(ownerId, "custom")).resolves.toBeDefined();
    });

    it("holds one drafted answer per kind and job", async () => {
      const { ownerId, jobId } = await world.scene();
      await written(ownerId, jobId, "why_company");
      await expect(written(ownerId, jobId, "why_company")).rejects.toThrow();
      await written(ownerId, jobId, "custom");
      await expect(written(ownerId, jobId, "custom")).resolves.toBeDefined();
    });

    it("starts applying from saved only", async () => {
      const s = await world.scene();
      const to = (status: JobStatus) => setJobStatus(handle.db, s.ownerId, s.jobId, status);
      expect(must(await to("applying")).status).toBe("applying");
      expect(must(await to("applying")).status).toBe("applying");
      must(await to("interview"));
      expect(code(await to("applying"))).toBe("conflict");
      const [row] = await handle.db.select().from(jobs).where(eq(jobs.id, s.jobId));
      expect(row?.status).toBe("interview");
    });

    it("marks a job submitted only before it has moved on", async () => {
      const s = await world.scene();
      const submit = () => submitApplication(handle.db, s.ownerId, s.jobId);
      expect(must(await submit()).appliedAt).toBeInstanceOf(Date);
      expect(must(await submit()).status).toBe("applied");
      must(await setJobStatus(handle.db, s.ownerId, s.jobId, "interview"));
      expect(code(await submit())).toBe("conflict");
    });
  });
}
