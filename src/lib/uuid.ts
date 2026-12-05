import { z } from "zod";

/** For ids that arrive in a URL: anything else must not reach a uuid column. */
export const isUuid = (value: string): boolean => z.uuid().safeParse(value).success;
