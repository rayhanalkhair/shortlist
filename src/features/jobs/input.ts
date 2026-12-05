import { fail, ok, type Result } from "@/lib/result";
import type { safeFetchText } from "@/lib/fetch/safe-fetch";
import { JOB_MAX_CHARS } from "./prompt";

/**
 * Turn the paste form into job text (spec §6.2). Pasted text wins; a link alone is fetched, best
 * effort. A link that is kept as the job's source must be a plain web address, because it is
 * shown as a link later.
 */
export async function readJobInput(
  form: { text: string; url: string },
  fetchText: typeof safeFetchText,
): Promise<Result<{ text: string; sourceUrl: string | null }>> {
  const text = form.text.trim();
  const link = form.url.trim();

  let sourceUrl: string | null = null;
  if (link !== "") {
    const parsed = URL.canParse(link) ? new URL(link) : null;
    if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
      return fail("validation", "The link is not a web address. Fix it or clear the field.");
    }
    sourceUrl = parsed.toString();
  }

  if (text !== "") return ok({ text, sourceUrl });
  if (sourceUrl === null) return fail("validation", "Paste the post text or add a link.");

  const fetched = await fetchText(sourceUrl);
  if (!fetched.ok) {
    return fail(
      fetched.error.code,
      `The link could not be opened. ${fetched.error.message} Paste the post text instead.`,
    );
  }
  // A whole web page carries menus and footers; keep the front of it.
  return ok({ text: fetched.data.text.slice(0, JOB_MAX_CHARS), sourceUrl });
}
