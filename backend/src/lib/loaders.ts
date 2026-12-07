import DataLoader from "dataloader";
import {
  Prisma,
  type AwardCategory,
  type AwardRank,
  type Comment,
  type FavoriteGame,
  type Game,
  type Review,
  type User,
} from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import { PUBLISHED } from "./reviewDrafts.js";
import {
  NO_COMMUNITY_GENRES,
  communityGenres,
  type CommunityGenres,
  type GenreTally,
} from "./communityGenres.js";
import {
  AWARD_CATEGORY_MAX,
  AWARD_RANK_MAX,
  awardRowsByYear,
  awardYearsOf,
  awardsKey,
} from "./awards.js";
import { FAVORITE_BOUNDS, LIST_BOUNDS, REACTION_BOUNDS } from "./pagination.js";

/**
 * Per-request batching for the relation fields. Built per request, never per
 * process: a DataLoader caches for its lifetime, so a shared one would serve
 * stale rows and, for the email field, rows loaded under another caller's auth.
 */
export interface Loaders {
  userById: DataLoader<string, User | null>;
  gameById: DataLoader<string, Game | null>;
  /** Bounded at LIST_BOUNDS.nested.max rows per parent. */
  reviewsByUserId: DataLoader<string, Review[]>;
  /** Bounded at FAVORITE_BOUNDS.max: one row per category, by the unique pair. */
  favoritesByUserId: DataLoader<string, FavoriteGame[]>;
  awardYearsByUserId: DataLoader<string, number[]>;
  /** Keyed by awardsKey; in rank and position order, capped as the write is. */
  awardRanksByKey: DataLoader<string, AwardRank[]>;
  awardCategoriesByKey: DataLoader<string, AwardCategory[]>;
  reviewsByGameId: DataLoader<string, Review[]>;
  /** The viewer's own review of each game, draft or published. */
  viewerReviewByGameId: DataLoader<string, Review | null>;
  communityGenresByGameId: DataLoader<string, CommunityGenres>;
  commentsByReviewId: DataLoader<string, Comment[]>;
  /** Aggregates, so a count or an average never loads the rows it summarises. */
  reviewStatsByUserId: DataLoader<string, UserReviewStats>;
  reviewStatsByGameId: DataLoader<string, ReviewStats>;
  /** Counts per emoji, never the rows. Truncated to REACTION_BOUNDS.max. */
  reactionsByReviewId: DataLoader<string, ReactionSummary[]>;
  reactionsByCommentId: DataLoader<string, ReactionSummary[]>;
}

/** One emoji on one parent: how many put it there, and whether the viewer did. */
export interface ReactionSummary {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface ReviewStats {
  count: number;
  average: number | null;
}

export interface UserReviewStats extends ReviewStats {
  /** Summed over the reviews that record any; null when none do. */
  hours: number | null;
}

const NO_STATS: ReviewStats = { count: 0, average: null };
const NO_USER_STATS: UserReviewStats = { ...NO_STATS, hours: null };

/** Groups rows by a foreign key, truncating each group to the nested ceiling. */
function groupBy<T>(
  rows: T[],
  key: (row: T) => string,
  ids: readonly string[],
  cap: number = LIST_BOUNDS.nested.max,
): T[][] {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const bucket = buckets.get(id);
    if (bucket) {
      if (bucket.length < cap) bucket.push(row);
    } else {
      buckets.set(id, [row]);
    }
  }
  return ids.map((id) => buckets.get(id) ?? []);
}

const awardKeyOf = (row: { userId: string; year: number }) =>
  awardsKey(row.userId, row.year);

/** Re-orders a findMany result to line up with the keys DataLoader asked for. */
function alignById<T extends { id: string }>(
  rows: T[],
  ids: readonly string[],
): (T | null)[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id) ?? null);
}

interface ReactionGroup {
  parentId: string | null;
  emoji: string;
  count: number;
}

/**
 * Buckets the aggregate rows by parent, most-reacted first, and marks the ones
 * the viewer put there. Truncated so the static row rule in lib/maxRows.ts
 * stays honest: a parent can carry more distinct emoji than the bound allows.
 */
function summarise(
  ids: readonly string[],
  groups: ReactionGroup[],
  mine: Set<string>,
  parent: "reviewId" | "commentId",
): ReactionSummary[][] {
  const buckets = new Map<string, ReactionSummary[]>();
  for (const group of groups) {
    if (group.parentId === null) continue;
    const bucket = buckets.get(group.parentId) ?? [];
    bucket.push({
      emoji: group.emoji,
      count: group.count,
      reacted: mine.has(`${parent}:${group.parentId}:${group.emoji}`),
    });
    buckets.set(group.parentId, bucket);
  }
  for (const bucket of buckets.values()) {
    bucket.sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
    bucket.splice(REACTION_BOUNDS.max);
  }
  return ids.map((id) => buckets.get(id) ?? []);
}

/** The viewer's own rows, keyed so `summarise` can look one up per group. */
async function ownReactions(
  parent: "reviewId" | "commentId",
  ids: readonly string[],
  viewerId: string | null,
): Promise<Set<string>> {
  if (!viewerId) return new Set();
  const rows = await prisma.reaction.findMany({
    where:
      parent === "reviewId"
        ? { userId: viewerId, reviewId: { in: [...ids] } }
        : { userId: viewerId, commentId: { in: [...ids] } },
    select: { reviewId: true, commentId: true, emoji: true },
  });
  return new Set(
    rows.map((row) => `${parent}:${row[parent] ?? ""}:${row.emoji}`),
  );
}

/**
 * `viewerId` is baked in because `reacted` is viewer-dependent: a loader shared
 * between requests would report one visitor's reactions to the next.
 */
export function createLoaders(viewerId: string | null): Loaders {
  return {
    userById: new DataLoader(async (ids) => {
      const users = await prisma.user.findMany({
        where: { id: { in: [...ids] } },
      });
      return alignById(users, ids);
    }),

    gameById: new DataLoader(async (ids) => {
      const games = await prisma.game.findMany({
        where: { id: { in: [...ids] } },
      });
      return alignById(games, ids);
    }),

    reviewsByUserId: new DataLoader(async (userIds) => {
      const reviews = await prisma.review.findMany({
        where: { ...PUBLISHED, userId: { in: [...userIds] } },
        orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
        // Ceiling across the whole batch as well as per parent, so a request
        // touching many users cannot read the entire table either.
        take: LIST_BOUNDS.nested.max * userIds.length,
      });
      return groupBy(reviews, (r) => r.userId, userIds);
    }),

    favoritesByUserId: new DataLoader(async (userIds) => {
      const favorites = await prisma.favoriteGame.findMany({
        where: { userId: { in: [...userIds] } },
        take: FAVORITE_BOUNDS.max * userIds.length,
      });
      return groupBy(favorites, (f) => f.userId, userIds, FAVORITE_BOUNDS.max);
    }),

    awardYearsByUserId: new DataLoader(awardYearsOf),

    awardRanksByKey: new DataLoader(async (keys) => {
      const ranks = await awardRowsByYear(keys, (year, userIds) =>
        prisma.awardRank.findMany({
          where: { year, userId: { in: userIds } },
          orderBy: { rank: "asc" },
          take: AWARD_RANK_MAX * userIds.length,
        }),
      );
      return groupBy(ranks, awardKeyOf, keys, AWARD_RANK_MAX);
    }),

    awardCategoriesByKey: new DataLoader(async (keys) => {
      const categories = await awardRowsByYear(keys, (year, userIds) =>
        prisma.awardCategory.findMany({
          where: { year, userId: { in: userIds } },
          orderBy: { position: "asc" },
          take: AWARD_CATEGORY_MAX * userIds.length,
        }),
      );
      return groupBy(categories, awardKeyOf, keys, AWARD_CATEGORY_MAX);
    }),

    reviewsByGameId: new DataLoader(async (gameIds) => {
      const reviews = await prisma.review.findMany({
        where: { ...PUBLISHED, gameId: { in: [...gameIds] } },
        orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
        take: LIST_BOUNDS.nested.max * gameIds.length,
      });
      return groupBy(reviews, (r) => r.gameId, gameIds);
    }),

    viewerReviewByGameId: new DataLoader(async (gameIds) => {
      if (!viewerId) return gameIds.map(() => null);
      const reviews = await prisma.review.findMany({
        where: { userId: viewerId, gameId: { in: [...gameIds] } },
      });
      const byGame = new Map(reviews.map((r) => [r.gameId, r]));
      return gameIds.map((id) => byGame.get(id) ?? null);
    }),

    // Counts, never a capped sample of rows: a cap ranks a much-reviewed game
    // from whichever rows came back, and can starve the rest of the batch.
    communityGenresByGameId: new DataLoader(async (gameIds) => {
      const [genres, secondary] = await Promise.all([
        prisma.review.groupBy({
          by: ["gameId", "genre"],
          where: {
            ...PUBLISHED,
            gameId: { in: [...gameIds] },
            genre: { not: null },
          },
          _count: { _all: true },
        }),
        prisma.$queryRaw<(GenreTally & { gameId: string })[]>`
          SELECT "gameId", value, count(*)::int AS count
          FROM "Review", unnest("secondaryGenres") AS value
          WHERE "gameId" IN (${Prisma.join([...gameIds])})
            -- PUBLISHED in lib/reviewDrafts.ts, which is authoritative.
            AND "publishedAt" IS NOT NULL
          GROUP BY "gameId", value
        `,
      ]);
      const tallies = new Map<
        string,
        { genres: GenreTally[]; secondary: GenreTally[] }
      >();
      const tallyOf = (gameId: string) => {
        let tally = tallies.get(gameId);
        if (!tally) {
          tally = { genres: [], secondary: [] };
          tallies.set(gameId, tally);
        }
        return tally;
      };
      for (const g of genres)
        if (g.genre)
          tallyOf(g.gameId).genres.push({
            value: g.genre,
            count: g._count._all,
          });
      for (const { gameId, value, count } of secondary)
        tallyOf(gameId).secondary.push({ value, count });
      return gameIds.map((id) => {
        const tally = tallies.get(id);
        return tally
          ? communityGenres(tally.genres, tally.secondary)
          : NO_COMMUNITY_GENRES;
      });
    }),

    commentsByReviewId: new DataLoader(async (reviewIds) => {
      const comments = await prisma.comment.findMany({
        where: { reviewId: { in: [...reviewIds] } },
        orderBy: { createdAt: "asc" },
        take: LIST_BOUNDS.nested.max * reviewIds.length,
      });
      return groupBy(comments, (c) => c.reviewId, reviewIds);
    }),

    reviewStatsByUserId: new DataLoader(async (userIds) => {
      const grouped = await prisma.review.groupBy({
        by: ["userId"],
        where: { ...PUBLISHED, userId: { in: [...userIds] } },
        _count: { _all: true },
        _avg: { rating: true },
        _sum: { hoursPlayed: true },
      });
      const byId = new Map(
        grouped.map((g) => [
          g.userId,
          {
            count: g._count._all,
            average: g._avg.rating,
            hours: g._sum.hoursPlayed,
          } satisfies UserReviewStats,
        ]),
      );
      return userIds.map((id) => byId.get(id) ?? NO_USER_STATS);
    }),

    reviewStatsByGameId: new DataLoader(async (gameIds) => {
      const grouped = await prisma.review.groupBy({
        by: ["gameId"],
        where: { ...PUBLISHED, gameId: { in: [...gameIds] } },
        _count: { _all: true },
        _avg: { rating: true },
      });
      const byId = new Map(
        grouped.map((g) => [
          g.gameId,
          {
            count: g._count._all,
            average: g._avg.rating,
          } satisfies ReviewStats,
        ]),
      );
      return gameIds.map((id) => byId.get(id) ?? NO_STATS);
    }),

    reactionsByReviewId: new DataLoader(async (reviewIds) => {
      const grouped = await prisma.reaction.groupBy({
        by: ["reviewId", "emoji"],
        where: { reviewId: { in: [...reviewIds] } },
        _count: { _all: true },
      });
      const groups = grouped.map((g) => ({
        parentId: g.reviewId,
        emoji: g.emoji,
        count: g._count._all,
      }));
      const mine = await ownReactions("reviewId", reviewIds, viewerId);
      return summarise(reviewIds, groups, mine, "reviewId");
    }),

    reactionsByCommentId: new DataLoader(async (commentIds) => {
      const grouped = await prisma.reaction.groupBy({
        by: ["commentId", "emoji"],
        where: { commentId: { in: [...commentIds] } },
        _count: { _all: true },
      });
      const groups = grouped.map((g) => ({
        parentId: g.commentId,
        emoji: g.emoji,
        count: g._count._all,
      }));
      const mine = await ownReactions("commentId", commentIds, viewerId);
      return summarise(commentIds, groups, mine, "commentId");
    }),
  };
}
