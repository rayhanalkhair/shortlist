/**
 * Stand-in feeds for E2E and previews (`FEEDS_PROVIDER=fake`), so a test run calls no outside
 * service. The postings are invented. The real adapters read them.
 */
const ANSWERS: Record<string, unknown> = {
  "himalayas.app": { jobs: [] },
  "remoteok.com": [
    {
      id: "900001",
      position: "Frontend Engineer",
      company: "Sample Labs",
      location: "Worldwide",
      url: "https://remoteok.com/remote-jobs/900001",
      description:
        "<p>Sample Labs is looking for a Frontend Engineer.</p><p>You will build the web app in React and TypeScript, keep it accessible and fast, and review changes with the team.</p>",
    },
  ],
  "jobicy.com": { jobs: [] },
  "boards-api.greenhouse.io": { jobs: [] },
  "api.lever.co": [],
  "api.eu.lever.co": [],
  "api.ashbyhq.com": { jobs: [] },
};

export const fakeFeeds: typeof fetch = (input) => {
  const { hostname } = new URL(input instanceof Request ? input.url : input);
  return Promise.resolve(
    hostname in ANSWERS ? Response.json(ANSWERS[hostname]) : new Response(null, { status: 404 }),
  );
};
