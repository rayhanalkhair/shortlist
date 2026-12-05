import {
  freezeVersion,
  getVersion,
  revisionOf,
  tailorResume,
} from "../../src/features/resumes/service.ts";
import { parseJob } from "../../src/features/jobs/service.ts";
import { addSkills, createItem, upsertProfile } from "../../src/features/profile/service.ts";
import { buildClient, createAiClient } from "../../src/lib/ai/client.ts";
import type { ProviderAdapter, ProviderRequest } from "../../src/lib/ai/types.ts";
import { aiCalls, user } from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

export function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}
export const code = <T>(r: Result<T>) => (r.ok ? null : r.error.code);

export const BULLET = "Built a design system in React and TypeScript.";

/** An owner with a profile and a job, for the suites that start from a resume. */
export function createWorld(db: () => TestDbHandle["db"], name: string) {
  let n = 0;
  let keys = 0;
  const key = () => {
    keys += 1;
    return `00000000-0000-4000-9000-${String(keys).padStart(12, "0")}`;
  };

  const fake = () => createAiClient({ db: db(), provider: "fake" });
  const scripted = (answer: unknown) => {
    const seen: ProviderRequest[] = [];
    const adapter: ProviderAdapter = {
      name: "fake",
      complete: (r) => {
        seen.push(r);
        if (answer instanceof Error) return Promise.reject(answer);
        return Promise.resolve({
          content: JSON.stringify(answer),
          finishReason: "stop",
          usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
        });
      },
    };
    return { client: buildClient(adapter, db()), seen };
  };

  /** Each step starts with an empty quota window. */
  const rest = () =>
    db()
      .update(aiCalls)
      .set({ createdAt: new Date(Date.now() - 2 * 86_400_000) });

  async function scene() {
    n += 1;
    await rest();
    const [owner] = await db()
      .insert(user)
      .values({ name: "T", email: `${name}${String(n)}@example.test` })
      .returning({ id: user.id });
    if (!owner) throw new Error("no owner");
    const ownerId = owner.id;
    must(
      await upsertProfile(db(), ownerId, {
        fullName: "Ana Putri",
        email: "ana.private@example.test",
        phone: "+62 812 0000",
      }),
    );
    const item = must(
      await createItem(db(), ownerId, {
        kind: "experience",
        title: "Frontend Engineer",
        org: "Acme",
        startDate: "2021-03",
        isCurrent: true,
        bullets: [{ text: BULLET }],
      }),
    );
    must(
      await createItem(db(), ownerId, {
        kind: "education",
        title: "BSc Informatics",
        org: "State University",
        startDate: "2016-08",
        endDate: "2020-07",
      }),
    );
    must(await addSkills(db(), ownerId, [{ name: "TypeScript" }, { name: "React" }]));
    const job = must(
      await parseJob(db(), fake(), ownerId, {
        text: `Frontend Engineer at Acme ${name} ${String(n)}. We need React. GraphQL is a plus. Build and maintain the web app with care.`,
        sourceUrl: null,
      }),
    );
    return { ownerId, jobId: job.jobId, itemId: item.id };
  }
  type Scene = Awaited<ReturnType<typeof scene>>;

  const draftResume = async (s: Scene) => {
    await rest();
    return must(await tailorResume(db(), fake(), s.ownerId, { jobId: s.jobId, key: key() })).id;
  };
  const frozenResume = async (s: Scene) => {
    const id = await draftResume(s);
    const version = await getVersion(db(), s.ownerId, id);
    if (!version?.doc) throw new Error("no document");
    must(await freezeVersion(db(), s.ownerId, id, [], revisionOf(version.doc)));
    await rest();
    return id;
  };

  return { fake, scripted, scene, draftResume, frozenResume, key, rest };
}

export type World = ReturnType<typeof createWorld>;
