/** Shared with the client: no server imports here. */
export const ATS = ["greenhouse", "lever", "ashby"] as const;
export type Ats = (typeof ATS)[number];

export const ATS_NAMES: Record<Ats, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
};

/** Spec §10.2. A token goes into the path of a fixed host, so nothing else may be in it. */
export const isBoardToken = (token: string) => /^[a-z0-9-]{1,64}$/.test(token);
