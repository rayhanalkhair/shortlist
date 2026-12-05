import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { syncMailbox } from "../src/features/intake/email/sync";
import { createDb } from "../src/lib/db/client";
import { E2E } from "./env";

/** Helpers for the intake specs. Everything touches only the throwaway E2E database. */
async function connect(): Promise<Client> {
  for (let attempt = 1; ; attempt += 1) {
    const db = new Client({ connectionString: E2E.env.DATABASE_URL });
    try {
      await db.connect();
      return db;
    } catch (error) {
      // A connection just closed can hold its slot for a moment.
      if (attempt >= 10) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

export async function sql<T extends object = object>(...statements: string[]): Promise<T[]> {
  const db = await connect();
  try {
    let rows: T[] = [];
    for (const statement of statements) rows = (await db.query(statement)).rows as T[];
    return rows;
  } finally {
    // The throwaway database takes two connections; a leaked one fails every later query.
    await db.end();
  }
}

/** Leads point at jobs (restrict), so they go first. */
export const cleanIntake = () =>
  sql(
    "delete from job_leads",
    "delete from inbound_emails",
    "delete from search_prefs",
    "delete from watch_companies",
    "delete from job_runs",
    "delete from application_answers",
    "delete from fit_assessments",
    "delete from jobs",
    "update resume_imports set ai_call_id = null",
    "delete from ai_calls",
  );

export interface SyntheticAlert {
  id: string;
  subject: string;
  html: string;
  verified?: boolean;
}

/**
 * The E2E seam for mail: the real `syncMailbox` and `ingestEmail`, fed by a stand-in `MailSource`
 * instead of Gmail. There is no webhook (spec §13). All mail here is invented, not a real alert.
 */
export async function deliver(...alerts: SyntheticAlert[]) {
  const { db, pool } = createDb(E2E.env.DATABASE_URL, { max: 1 });
  try {
    const found = await pool.query<{ id: string }>('select id from "user" where email = $1', [
      E2E.ownerEmail,
    ]);
    await syncMailbox(db, found.rows[0]?.id ?? "", {
      // Gmail lists newest first.
      list: () => Promise.resolve(alerts.map((a) => a.id).reverse()),
      get: (id) => {
        const alert = alerts.find((a) => a.id === id);
        return Promise.resolve({
          messageId: id,
          from: "jobs-noreply@linkedin.com",
          envelopeFrom: null,
          senderVerified: alert?.verified ?? true,
          subject: alert?.subject ?? "",
          receivedAt: new Date(),
          text: null,
          html: alert?.html ?? "",
        });
      },
    });
  } finally {
    await pool.end();
  }
}

export async function expectNoAxeViolations(page: Page) {
  await expect(page).toHaveTitle(/.+/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

export async function shot(page: Page, name: string, project: string) {
  if (!process.env.SHOTS) return;
  await page.screenshot({
    path: `test-results/screens/${name}-${project}.png`,
    fullPage: true,
  });
}
