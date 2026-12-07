import { GraphQLError } from "graphql";
import { Prisma, type Review } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { serializeDates } from "../lib/serialize.js";
import {
  LIST_BOUNDS,
  applyWindow,
  clampWindow,
  type PageArgs,
} from "../lib/pagination.js";
import { requireAuth, type Context } from "../context.js";
import { byIdOrSlug } from "../lib/slug.js";
import {
  validateExternalId,
  type GameSourceId,
} from "../lib/gameSources/index.js";
import { createReview, type ReviewTarget } from "../lib/createReview.js";
import { validateString } from "../lib/validate.js";
import { badInput } from "../lib/badInput.js";
import { validateYearPlayed } from "../lib/yearPlayed.js";
import { validatePlatform } from "../lib/platforms.js";
import { validateGenre, validateSecondaryGenres } from "../lib/labels.js";
import { notifyReviewPosted } from "../lib/discord.js";
import {
  PUBLISHED,
  clearable,
  requirePublishable,
  visibleTo,
} from "../lib/reviewDrafts.js";
import { pruneUnreviewedGames } from "../lib/pruneGames.js";
import { gameOf } from "./gameOf.js";

interface CreateReviewInput {
  gameId?: string | null;
  source?: GameSourceId | null;
  externalId?: string | null;
  rating?: number | null;
  content: string;
  yearPlayed?: number | null;
  hoursPlayed?: number | null;
  platform?: string | null;
  genre?: string | null;
  secondaryGenres?: string[] | null;
  published?: boolean | null;
}

interface UpdateReviewInput {
  rating?: number | null;
  content?: string;
  yearPlayed?: number | null;
  hoursPlayed?: number | null;
  platform?: string | null;
  genre?: string | null;
  secondaryGenres?: string[] | null;
}

function reviewTarget({
  gameId,
  source,
  externalId,
}: CreateReviewInput): ReviewTarget {
  if (gameId != null && source == null && externalId == null) return { gameId };
  if (gameId == null && source != null && externalId != null)
    return { source, externalId: validateExternalId(externalId) };
  throw badInput("Give exactly one of gameId and source with externalId.");
}

/** Generous because a decade of backlog includes long reviews. */
export const REVIEW_CONTENT_MAX = 20000;

/**
 * Scores are whole or half points on a 1–10 scale: 9.5 is a score, 9.4 is a typo.
 *
 * Off-step values are refused, never snapped — silently altering an imported
 * score is the failure hardest to notice. `x * 2` is exact for halves in binary
 * floating point, so this needs no epsilon.
 */
export const RATING_MIN = 1;
export const RATING_MAX = 10;

function validateRating(rating: number): number {
  const num = Number(rating);
  if (!Number.isFinite(num) || num < RATING_MIN || num > RATING_MAX)
    throw badInput(`rating must be between ${RATING_MIN} and ${RATING_MAX}.`);
  if (!Number.isInteger(num * 2))
    throw badInput("rating must be a whole or half point, such as 9 or 9.5.");
  return num;
}

/**
 * Hours spent with the game, to one decimal.
 */
export const HOURS_PLAYED_MAX = 30000;

function validateHoursPlayed(hours: number): number {
  const num = Number(hours);
  if (!Number.isFinite(num) || num <= 0 || num > HOURS_PLAYED_MAX)
    throw badInput(
      `hoursPlayed must be greater than 0 and at most ${HOURS_PLAYED_MAX}.`,
    );
  return Math.round(num * 10) / 10;
}

/**
 * Orderings `reviewSummariesByUser` accepts. Each falls back to a second key so
 * paging cannot reshuffle equal rows, and `nulls: "last"` keeps undated reviews
 * below this year's — Postgres puts nulls first under DESC.
 */
type ReviewOrder = "RECENT" | "RATING_DESC" | "YEAR_DESC";

/** `id` last in each: offset paging needs a total order, or a tie can repeat or skip a row between pages. */
const ORDER_BY: Record<ReviewOrder, Prisma.ReviewOrderByWithRelationInput[]> = {
  RECENT: [{ publishedAt: "desc" }, { id: "asc" }],
  RATING_DESC: [{ rating: "desc" }, { publishedAt: "desc" }, { id: "asc" }],
  YEAR_DESC: [
    { yearPlayed: { sort: "desc", nulls: "last" } },
    { publishedAt: "desc" },
    { id: "asc" },
  ],
};

/** By when it went out, not when the draft was started. */
const NEWEST_FIRST: Prisma.ReviewOrderByWithRelationInput[] = ORDER_BY.RECENT;

/** Prisma's Date would reach a String field as epoch milliseconds. */
const publishedAt = (parent: Pick<Review, "publishedAt">) =>
  parent.publishedAt?.toISOString() ?? null;

export const reviewResolvers = {
  Query: {
    reviews: async (_parent: unknown, args: PageArgs, { budget }: Context) => {
      const { take, skip } = clampWindow(args, LIST_BOUNDS.reviews);
      const reviews = await prisma.review.findMany({
        where: PUBLISHED,
        orderBy: NEWEST_FIRST,
        take,
        skip,
      });
      return budget.charge(reviews).map(serializeDates);
    },

    review: async (
      _parent: unknown,
      { id }: { id: string },
      context: Context,
    ) => {
      const review = await prisma.review.findFirst({
        where: { AND: [byIdOrSlug(id), visibleTo(context.user?.id)] },
      });
      return review ? serializeDates(review) : null;
    },

    recentReviews: async (
      _parent: unknown,
      args: PageArgs,
      { budget }: Context,
    ) => {
      const { take, skip } = clampWindow(args, LIST_BOUNDS.recentReviews);
      const reviews = await prisma.review.findMany({
        where: PUBLISHED,
        orderBy: NEWEST_FIRST,
        take,
        skip,
      });
      return budget.charge(reviews).map(serializeDates);
    },

    recentReviewsCount: async () => {
      return prisma.review.count({ where: PUBLISHED });
    },

    reviewsByGame: async (
      _parent: unknown,
      { gameId, ...args }: { gameId: string } & PageArgs,
      { budget }: Context,
    ) => {
      const { take, skip } = clampWindow(args, LIST_BOUNDS.reviews);
      const reviews = await prisma.review.findMany({
        where: { ...PUBLISHED, game: byIdOrSlug(gameId) },
        orderBy: NEWEST_FIRST,
        take,
        skip,
      });
      return budget.charge(reviews).map(serializeDates);
    },

    reviewsByUser: async (
      _parent: unknown,
      { userId, ...args }: { userId: string } & PageArgs,
      { budget }: Context,
    ) => {
      const { take, skip } = clampWindow(args, LIST_BOUNDS.reviews);
      const reviews = await prisma.review.findMany({
        where: { ...PUBLISHED, user: byIdOrSlug(userId) },
        orderBy: NEWEST_FIRST,
        take,
        skip,
      });
      return budget.charge(reviews).map(serializeDates);
    },

    /**
     * A user's reviews without their bodies. Grouping happens in the browser:
     * the buckets are presentation, and a nested group shape prices badly
     * against the static row rule for no benefit.
     */
    reviewSummariesByUser: async (
      _parent: unknown,
      {
        userId,
        order = "RECENT",
        ...args
      }: { userId: string; order?: ReviewOrder } & PageArgs,
      { budget }: Context,
    ) => {
      const { take, skip } = clampWindow(args, LIST_BOUNDS.reviewSummaries);
      const reviews = await prisma.review.findMany({
        where: { ...PUBLISHED, user: byIdOrSlug(userId) },
        orderBy: ORDER_BY[order] ?? ORDER_BY.RECENT,
        take,
        skip,
      });
      return budget.charge(reviews).map(serializeDates);
    },

    /** Your own drafts, most recently touched first. Nobody else's, ever. */
    draftReviews: async (
      _parent: unknown,
      args: PageArgs,
      context: Context,
    ) => {
      if (!context.user) return [];
      const { take, skip } = clampWindow(args, LIST_BOUNDS.reviews);
      const reviews = await prisma.review.findMany({
        where: { userId: context.user.id, publishedAt: null },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take,
        skip,
      });
      return context.budget.charge(reviews).map(serializeDates);
    },
  },

  Mutation: {
    createReview: async (
      _parent: unknown,
      { input }: { input: CreateReviewInput },
      context: Context,
    ) => {
      const authUser = requireAuth(context);
      const target = reviewTarget(input);

      const genre = validateGenre(input.genre ?? null);
      const fields = {
        rating: input.rating == null ? null : validateRating(input.rating),
        content: validateString(input.content, "content", REVIEW_CONTENT_MAX),
        yearPlayed:
          input.yearPlayed == null
            ? null
            : validateYearPlayed(input.yearPlayed),
        hoursPlayed:
          input.hoursPlayed == null
            ? null
            : validateHoursPlayed(input.hoursPlayed),
        platform: input.platform ? validatePlatform(input.platform) : null,
        genre,
        secondaryGenres: validateSecondaryGenres(
          input.secondaryGenres ?? [],
          genre,
        ),
      };
      // Published unless the author asked for a draft, as with articles.
      const draft = input.published === false;
      const created = await createReview(
        target,
        draft
          ? { ...fields, publishedAt: null }
          : { ...requirePublishable(fields), publishedAt: new Date() },
        authUser,
      );

      const { review, game } = created;
      if (review.publishedAt)
        // Not awaited: a slow Discord must not hold up the review.
        void notifyReviewPosted(
          {
            ...requirePublishable(review),
            publishedAt: review.publishedAt,
            game,
            user: authUser,
          },
          context.origin(),
        );
      return serializeDates(review);
    },

    updateReview: async (
      _parent: unknown,
      { id, input }: { id: string; input: UpdateReviewInput },
      context: Context,
    ) => {
      const authUser = requireAuth(context);
      const existing = await requireOwnership(id, authUser.id);
      const data: Partial<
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
      > = {};
      if (input.rating !== undefined)
        data.rating = clearable(
          input.rating,
          existing,
          "rating",
          validateRating,
        );
      if (input.content !== undefined)
        data.content = validateString(
          input.content,
          "content",
          REVIEW_CONTENT_MAX,
        );
      if (input.yearPlayed !== undefined)
        data.yearPlayed = clearable(
          input.yearPlayed,
          existing,
          "year played",
          validateYearPlayed,
        );
      if (input.hoursPlayed !== undefined)
        data.hoursPlayed = clearable(
          input.hoursPlayed,
          existing,
          "hours played",
          validateHoursPlayed,
        );
      // An explicit null clears it; an empty string is the dropdown's "none".
      if (input.platform !== undefined)
        data.platform = input.platform
          ? validatePlatform(input.platform)
          : null;
      if (input.genre !== undefined) data.genre = validateGenre(input.genre);
      // Rechecked when only the genre changes, so it cannot come to repeat one.
      if (input.genre !== undefined || input.secondaryGenres !== undefined)
        data.secondaryGenres = validateSecondaryGenres(
          input.secondaryGenres === undefined
            ? existing.secondaryGenres
            : (input.secondaryGenres ?? []),
          data.genre === undefined ? existing.genre : data.genre,
        );
      const clears =
        data.rating === null ||
        data.yearPlayed === null ||
        data.hoursPlayed === null;
      // A clear re-checks the draft in the write: a publish since the read
      // must not leave a published review unscored.
      const { count } = await prisma.review.updateMany({
        where: { id: existing.id, ...(clears ? { publishedAt: null } : {}) },
        data,
      });
      const review = await findReview(existing.id);
      if (count === 0 && clears)
        throw badInput("A published review must keep its score fields.");
      return serializeDates(review);
    },

    /** One way: a published review never goes back to being a draft. */
    publishReview: async (
      _parent: unknown,
      { id }: { id: string },
      context: Context,
    ) => {
      const authUser = requireAuth(context);
      const existing = await requireOwnership(id, authUser.id);
      if (existing.publishedAt) return serializeDates(existing);

      // The draft is re-checked in the write itself, so a double click, or an
      // edit clearing the score meanwhile, cannot publish or announce it twice.
      const { count } = await prisma.review.updateMany({
        where: {
          id: existing.id,
          publishedAt: null,
          // requirePublishable's fields; it is authoritative.
          rating: { not: null },
          yearPlayed: { not: null },
          hoursPlayed: { not: null },
        },
        data: { publishedAt: new Date() },
      });
      const review = await findReview(existing.id);
      if (!review.publishedAt) {
        requirePublishable(review);
        // Completed by an edit after the write missed it.
        throw badInput("The review changed while publishing; try again.");
      }
      const game =
        count === 1 && (await context.loaders.gameById.load(review.gameId));
      if (game && review.publishedAt)
        void notifyReviewPosted(
          {
            ...requirePublishable(review),
            publishedAt: review.publishedAt,
            game,
            user: authUser,
          },
          context.origin(),
        );
      return serializeDates(review);
    },

    deleteReview: async (
      _parent: unknown,
      { id }: { id: string },
      context: Context,
    ) => {
      const authUser = requireAuth(context);
      const review = await requireOwnership(id, authUser.id);
      // A game exists only while it has a review, so its last one takes it along.
      await prisma.$transaction(async (tx) => {
        await tx.review.delete({ where: { id } });
        await pruneUnreviewedGames(tx, [review.gameId]);
      });
      return true;
    },
  },

  /**
   * Reuses `Review`'s loaders, so 200 summaries are two batched queries.
   * Deliberately not spread from it: that object has a `content` resolver and
   * `ReviewSummary` has no such field.
   */
  ReviewSummary: {
    publishedAt,

    game: gameOf,

    commentCount: async (
      parent: Review,
      _args: unknown,
      { loaders }: Context,
    ) => (await loaders.commentsByReviewId.load(parent.id)).length,
  },

  Review: {
    /**
     * Charges the request's text budget. Every path that returns a review body —
     * the four root queries, plus `User.reviews` and `Game.reviews` — resolves it
     * through here, so one interception covers all of them.
     */
    content: (parent: Review, _args: unknown, { budget }: Context) =>
      budget.chargeText(parent.content),

    publishedAt,

    user: async (parent: Review, _args: unknown, { loaders }: Context) => {
      const user = await loaders.userById.load(parent.userId);
      return user ? serializeDates(user) : null;
    },

    game: gameOf,

    comments: async (
      parent: Review,
      args: PageArgs,
      { loaders, budget }: Context,
    ) => {
      const comments = await loaders.commentsByReviewId.load(parent.id);
      const page = applyWindow(comments, clampWindow(args, LIST_BOUNDS.nested));
      return budget.charge(page).map(serializeDates);
    },

    commentCount: async (
      parent: Review,
      _args: unknown,
      { loaders }: Context,
    ) => {
      const comments = await loaders.commentsByReviewId.load(parent.id);
      return comments.length;
    },

    reactions: async (
      parent: Review,
      _args: unknown,
      { loaders, budget }: Context,
    ) => budget.charge(await loaders.reactionsByReviewId.load(parent.id)),
  },
};

/** A review deleted since its ownership was checked is not found, not a crash. */
async function findReview(id: string) {
  const review = await prisma.review.findUnique({ where: { id } });
  if (!review)
    throw new GraphQLError("Review not found.", {
      extensions: { code: "NOT_FOUND" },
    });
  return review;
}

async function requireOwnership(
  reviewId: string,
  userId: string,
): Promise<Review> {
  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review)
    throw new GraphQLError("Review not found.", {
      extensions: { code: "NOT_FOUND" },
    });
  if (review.userId !== userId)
    throw new GraphQLError("You can only modify your own reviews.", {
      extensions: { code: "FORBIDDEN" },
    });
  return review;
}
