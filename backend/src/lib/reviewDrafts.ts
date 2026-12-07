import type { Prisma } from "../generated/prisma/client.js";
import { badInput } from "./badInput.js";

/**
 * Every list, count and aggregate over reviews filters on this: a draft is
 * counted nowhere, not even on its author's profile. The raw SQL in
 * lib/gameCatalogue.ts and lib/loaders.ts spells it `"publishedAt" IS NOT NULL`.
 */
export const PUBLISHED = {
  publishedAt: { not: null },
} satisfies Prisma.ReviewWhereInput;

/** One review by key: published, or the viewer's own draft. */
export function visibleTo(
  viewerId: string | null | undefined,
): Prisma.ReviewWhereInput {
  return viewerId ? { OR: [PUBLISHED, { userId: viewerId }] } : PUBLISHED;
}

interface Scorable {
  rating: number | null;
  yearPlayed: number | null;
  hoursPlayed: number | null;
}

export type Publishable<T extends Scorable> = T & {
  rating: number;
  yearPlayed: number;
  hoursPlayed: number;
};

/**
 * A draft may leave these empty; publishing may not. The table only enforces
 * the rating, because reviews imported before playtime are published without
 * hours. Authoritative; publishReview's write and `missingToPublish` in
 * frontend/src/lib/reviewDrafts.ts mirror it.
 */
export function requirePublishable<T extends Scorable>(
  review: T,
): Publishable<T> {
  const { rating, yearPlayed, hoursPlayed } = review;
  if (rating !== null && yearPlayed !== null && hoursPlayed !== null)
    return { ...review, rating, yearPlayed, hoursPlayed };
  const missing = [
    rating === null && "rating",
    yearPlayed === null && "yearPlayed",
    hoursPlayed === null && "hoursPlayed",
  ].filter((name): name is string => name !== false);
  const last = missing.pop() ?? "";
  const list = missing.length ? `${missing.join(", ")} and ${last}` : last;
  const verb = missing.length ? "are" : "is";
  throw badInput(`${list} ${verb} required to publish a review.`);
}

/** An explicit null clears a score field, which only a draft may do. */
export function clearable<T>(
  value: T | null,
  existing: { publishedAt: Date | null },
  field: string,
  validate: (value: T) => number,
): number | null {
  if (value !== null) return validate(value);
  if (existing.publishedAt)
    throw badInput(`A published review must keep its ${field}.`);
  return null;
}
