import { http, HttpResponse, type JsonBodyType } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll } from "vitest";

/** Feeds are mocked. Shapes follow each public API's docs and one anonymous read (2026-12-05). */
export function startFeedServer() {
  const server = setupServer();
  beforeAll(() => {
    server.listen({ onUnhandledFrame: "error" });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });
  return server;
}

export const answer = (url: string, body: JsonBodyType) =>
  http.get(url, () => HttpResponse.json(body));
