import { GraphQLError } from "graphql";
import type { Prisma, Review } from "../generated/prisma/client.js";
import { badInput } from "./badInput.js";
import { prisma } from "./prisma.js";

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
 * A draft may leave these empty; publishing may not. Authoritative: the write
 * in `publishDraft` and the frontend's `missingToPublish` mirror it.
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

export type ReviewEdit = Partial<
  Pick<
    Review,
    | "rating"
    | "content"
    | "yearPlayed"
    | "hoursPlayed"
    | "platform"
    | "genre"
    | "secondaryGenres"
  >
>;

/** A review deleted since its ownership was checked is not found, not a crash. */
export async function findReview(id: string): Promise<Review> {
  const review = await prisma.review.findUnique({ where: { id } });
  if (!review)
    throw new GraphQLError("Review not found.", {
      extensions: { code: "NOT_FOUND" },
    });
  return review;
}

/** An edit that clears a score field lands only while the row is still a draft. */
export async function writeReviewEdit(
  id: string,
  data: ReviewEdit,
): Promise<Review> {
  const clears =
    data.rating === null ||
    data.yearPlayed === null ||
    data.hoursPlayed === null;
  const { count } = await prisma.review.updateMany({
    where: { id, ...(clears ? { publishedAt: null } : {}) },
    data,
  });
  const review = await findReview(id);
  if (count === 0 && clears)
    throw badInput("A published review must keep its score fields.");
  return review;
}

/**
 * Publishes a draft at most once: `announce` is true only for the call whose
 * write did it, however many race.
 */
export async function publishDraft(
  draft: Review,
): Promise<{ review: Review; announce: boolean }> {
  if (draft.publishedAt) return { review: draft, announce: false };
  const { count } = await prisma.review.updateMany({
    where: {
      id: draft.id,
      publishedAt: null,
      rating: { not: null },
      yearPlayed: { not: null },
      hoursPlayed: { not: null },
    },
    data: { publishedAt: new Date() },
  });
  const review = await findReview(draft.id);
  if (!review.publishedAt) {
    requirePublishable(review);
    // Completed by an edit after the write missed it.
    throw badInput("The review changed while publishing; try again.");
  }
  return { review, announce: count === 1 };
}
