/**
 * What the answer to a mail may be (D-146), apart from who writes it: the server, the app and the stand-in of the
 * browser specs hold it to the same.
 */
import { BONI_LIMITS } from "@boni/automations";

/** What one answer may be, and how many there may be. */
export const REPLY_LIMITS = {
  /** Letters of the answer, and of what he says to write it from. */
  text: 10_000,
  say: 2_000,
  /** What the model may write. */
  tokens: 6_000,
  /** Letters of the mail it is given, and of its thread: how many mails before it, and letters of each. */
  mail: 20_000,
  before: 5,
  beforeText: 4_000,
  /** Answers written in one turn, and in one day of the account: a loop cannot spend. */
  perTurn: 3,
  writtenPerDay: 40,
  /** Answers that automations prepare in one day of the account, apart from his own: mail that comes in spends none of his. */
  preparedPerDay: BONI_LIMITS.repliesPerDay,
  /** Drafts left in one day. */
  leftPerDay: 20,
} as const;

/** A gap the writer left for him to fill, however it wrote it: with one, it does not go to the drafts. */
const GAP = /(?:[[［][\s*_]*faltan?(?![\p{L}\p{N}])|[(（][\s*_]*faltan?\s?:)[^\])］）\n]*/giu;
export const replyGaps = (text: string): string[] => text.match(GAP) ?? [];
export const replyGap = (text: string): boolean => replyGaps(text).length > 0;
