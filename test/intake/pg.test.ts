import { createPgDb } from "../db/harness.ts";
import { defineIngestSuite } from "./ingest-suite.ts";

const url = process.env.TEST_PG_URL;

defineIngestSuite("real Postgres", () => createPgDb(url ?? ""), !url);
