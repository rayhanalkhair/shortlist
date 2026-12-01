import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import en from "../../messages/en.json";
import id from "../../messages/id.json";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, mergeMessages } from "./messages";

/** No locale in the URL: the owner's choice lives in a cookie, English by default. */
export default getRequestConfig(async () => {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  return { locale, messages: locale === "id" ? mergeMessages(en, id) : en };
});
