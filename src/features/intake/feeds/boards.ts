import { isBoardToken, type Ats } from "../watchlist/token";
import { fetchAshby } from "./ashby";
import { fetchGreenhouse } from "./greenhouse";
import { fetchLever } from "./lever";
import { FeedError, type FetchLike, type LeadInput } from "./types";

export interface Board {
  ats: Ats;
  boardToken: string;
  name: string;
  /** Lever's EU instance. */
  eu: boolean;
}

/** One company's open postings. The token is checked here too, before it reaches an address. */
export async function fetchBoard(board: Board, fetcher?: FetchLike): Promise<LeadInput[]> {
  const { ats, boardToken: token, name, eu } = board;
  if (!isBoardToken(token)) throw new FeedError("token", "That board name is not allowed.");
  if (ats === "greenhouse") return fetchGreenhouse(token, name, fetcher);
  if (ats === "lever") return fetchLever(token, name, eu, fetcher);
  return fetchAshby(token, name, fetcher);
}
