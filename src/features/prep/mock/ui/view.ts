import type { QuestionKind } from "@/lib/db/schema/prep";
import type { MockSummary, TurnFeedback } from "@/lib/db/schema/mock";

export interface TurnView {
  id: string;
  question: string;
  isFollowUp: boolean;
  number: number;
  answer: string;
  feedback: TurnFeedback;
  suggestedStory: { id: string; title: string } | null;
}

export interface NextView {
  seq: number;
  question: string;
  isFollowUp: boolean;
  number: number;
  kind: QuestionKind;
}

export interface SessionView {
  id: string;
  status: "active" | "finished" | "abandoned";
  summary: MockSummary | null;
  turns: TurnView[];
  next: NextView | null;
  total: number;
}
