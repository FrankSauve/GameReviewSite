import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Express } from "express";
import request from "supertest";
import { prisma } from "../src/lib/prisma.js";
import { formatReview } from "../src/lib/exportMarkdown.js";
import {
  ALICE,
  BOB,
  PLAYTIME_INPUT,
  authedQuery,
  errorCodes,
  publicQuery,
  resetDatabase,
  seedGame,
  startApp,
} from "./helpers.js";

/**
 * A draft is a review only its author can see, counted nowhere, until it is
 * published — once, with the one Discord announcement.
 */

const WEBHOOK = "https://discord.com/api/webhooks/1/token";

let app: Express;
let stop: () => Promise<void>;
let posts: unknown[];

beforeAll(async () => {
  ({ app, stop } = await startApp());
});
afterAll(async () => {
  await stop();
});

beforeEach(async () => {
  await resetDatabase();
  process.env["DISCORD_WEBHOOK_URL"] = WEBHOOK;
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      posts.push(init?.body);
      return new Response(null, { status: 204 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["DISCORD_WEBHOOK_URL"];
});

interface Created {
  id: string;
  slug: string;
  rating: number | null;
  publishedAt: string | null;
}

async function draft(gameId: string, fields = "") {
  const res = await authedQuery<{ createReview: Created }>(
    app,
    `mutation { createReview(input: { gameId: "${gameId}", content: "Notes so far.", published: false ${fields} }) { id slug rating publishedAt } }`,
    ALICE,
  );
  expect(res.errors).toBeUndefined();
  const created = res.data?.createReview;
  if (!created) throw new Error("no draft");
  return created;
}

function publish(id: string, identity = ALICE) {
  return authedQuery<{ publishReview: Created }>(
    app,
    `mutation { publishReview(id: "${id}") { id rating publishedAt } }`,
    identity,
  );
}

/** Lets an unawaited webhook call land, so its absence means something. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("writing a draft", () => {
  it("needs only the text", async () => {
    const created = await draft(await seedGame());
    expect(created.rating).toBeNull();
    expect(created.publishedAt).toBeNull();
  });

  it("is not announced", async () => {
    await draft(await seedGame());
    await settle();
    expect(posts).toHaveLength(0);
  });

  it("still needs a score to publish straight away", async () => {
    const gameId = await seedGame();
    const res = await authedQuery(
      app,
      `mutation { createReview(input: { gameId: "${gameId}", content: "c", ${PLAYTIME_INPUT} }) { id } }`,
      ALICE,
    );
    expect(res.errors?.[0]?.message).toBe(
      "rating is required to publish a review.",
    );
    expect(await prisma.review.count()).toBe(0);
  });

  it("can clear a score it set, which a published review cannot", async () => {
    const gameId = await seedGame();
    const { id } = await draft(gameId, `, rating: 7, ${PLAYTIME_INPUT}`);
    const cleared = await authedQuery<{ updateReview: Created }>(
      app,
      `mutation { updateReview(id: "${id}", input: { rating: null }) { rating } }`,
      ALICE,
    );
    expect(cleared.data?.updateReview.rating).toBeNull();

    await authedQuery(
      app,
      `mutation { updateReview(id: "${id}", input: { rating: 7 }) { id } }`,
      ALICE,
    );
    expect((await publish(id)).errors).toBeUndefined();
    const refused = await authedQuery(
      app,
      `mutation { updateReview(id: "${id}", input: { hoursPlayed: null }) { id } }`,
      ALICE,
    );
    expect(errorCodes(refused)).toEqual(["BAD_USER_INPUT"]);
  });
});

describe("saving a draft that already exists", () => {
  it("updates it, so a lost reply or a second tab does not wedge the writer", async () => {
    const gameId = await seedGame();
    const first = await draft(gameId);
    const again = await draft(gameId, ", rating: 6");
    expect(again.id).toBe(first.id);
    expect(again.rating).toBe(6);
    expect(await prisma.review.count()).toBe(1);
  });

  it("still refuses a second review once the first is published", async () => {
    const gameId = await seedGame();
    const { id } = await draft(gameId, `, rating: 9, ${PLAYTIME_INPUT}`);
    await publish(id);
    const res = await authedQuery(
      app,
      `mutation { createReview(input: { gameId: "${gameId}", content: "More.", published: false }) { id } }`,
      ALICE,
    );
    expect(res.errors?.[0]?.message).toBe(
      "You have already reviewed this game.",
    );
  });
});

describe("who sees a draft", () => {
  let gameId: string;
  let created: Created;

  beforeEach(async () => {
    gameId = await seedGame("Hollow Knight");
    created = await draft(gameId, `, rating: 9, ${PLAYTIME_INPUT}`);
  });

  it("is returned by key to its author and to nobody else", async () => {
    const query = `{ review(id: "${created.slug}") { id } }`;
    const mine = await authedQuery<{ review: { id: string } | null }>(
      app,
      query,
      ALICE,
    );
    expect(mine.data?.review?.id).toBe(created.id);
    const theirs = await authedQuery<{ review: unknown }>(app, query, BOB);
    expect(theirs.data?.review).toBeNull();
    const anon = await publicQuery<{ review: unknown }>(app, query);
    expect(anon.data?.review).toBeNull();
  });

  it("is in no list, total or average, even its author's", async () => {
    const res = await authedQuery<{
      recentReviews: unknown[];
      recentReviewsCount: number;
      reviewsByGame: unknown[];
      reviewSummariesByUser: unknown[];
      user: { reviewCount: number; averageRating: number | null };
      game: { reviewCount: number; averageRating: number | null };
      reviewed: unknown[];
    }>(
      app,
      `{
        recentReviews { id }
        recentReviewsCount
        reviewsByGame(gameId: "${gameId}") { id }
        reviewSummariesByUser(userId: "alice") { id }
        user(id: "alice") { reviewCount averageRating }
        game(id: "${gameId}") { reviewCount averageRating }
        reviewed: games(reviewedBy: "alice") { id }
      }`,
      ALICE,
    );
    expect(res.errors).toBeUndefined();
    expect(res.data).toEqual({
      recentReviews: [],
      recentReviewsCount: 0,
      reviewsByGame: [],
      reviewSummariesByUser: [],
      user: { reviewCount: 0, averageRating: null },
      game: { reviewCount: 0, averageRating: null },
      reviewed: [],
    });
  });

  it("leaves its game findable, unrated, so someone else can review it too", async () => {
    const res = await publicQuery<{
      games: { id: string; reviewCount: number; averageRating: null }[];
      gamesCount: number;
      searchGames: { id: string }[];
    }>(
      app,
      `{
        games { id reviewCount averageRating }
        gamesCount
        searchGames(query: "Hollow Kn") { id }
      }`,
    );
    expect(res.data).toEqual({
      games: [{ id: gameId, reviewCount: 0, averageRating: null }],
      gamesCount: 1,
      searchGames: [{ id: gameId }],
    });

    const theirs = await authedQuery(
      app,
      `mutation { createReview(input: { gameId: "${gameId}", content: "Mine too.", published: false }) { id } }`,
      BOB,
    );
    expect(theirs.errors).toBeUndefined();
  });

  it("is listed among its author's drafts and nobody else's", async () => {
    const query = `{ draftReviews { id } }`;
    const mine = await authedQuery<{ draftReviews: { id: string }[] }>(
      app,
      query,
      ALICE,
    );
    expect(mine.data?.draftReviews).toEqual([{ id: created.id }]);
    const theirs = await authedQuery<{ draftReviews: unknown[] }>(
      app,
      query,
      BOB,
    );
    expect(theirs.data?.draftReviews).toEqual([]);
    const anon = await publicQuery<{ draftReviews: unknown[] }>(app, query);
    expect(anon.data?.draftReviews).toEqual([]);
  });

  it("is the author's own review of the game, to the author only", async () => {
    const query = `{ game(id: "${gameId}") { viewerReview { id } } }`;
    const mine = await authedQuery<{
      game: { viewerReview: { id: string } | null };
    }>(app, query, ALICE);
    expect(mine.data?.game.viewerReview?.id).toBe(created.id);
    const theirs = await authedQuery<{ game: { viewerReview: unknown } }>(
      app,
      query,
      BOB,
    );
    expect(theirs.data?.game.viewerReview).toBeNull();
  });

  it("does not unfurl, even for the author's own link", async () => {
    const res = await request(app).get(`/reviews/${created.slug}`);
    expect(res.status).toBe(404);
  });

  it("takes no comments or reactions", async () => {
    for (const identity of [ALICE, BOB]) {
      const comment = await authedQuery(
        app,
        `mutation { createComment(input: { reviewId: "${created.id}", content: "Hi" }) { id } }`,
        identity,
      );
      expect(errorCodes(comment)).toEqual(["NOT_FOUND"]);
      const reaction = await authedQuery(
        app,
        `mutation { toggleReaction(input: { reviewId: "${created.id}", emoji: "👍" }) { count } }`,
        identity,
      );
      expect(errorCodes(reaction)).toEqual(["NOT_FOUND"]);
    }
  });

  it("does not let its game be a favorite or an award yet", async () => {
    const favorite = await authedQuery(
      app,
      `mutation($input: SetFavoriteGameInput!) { setFavoriteGame(input: $input) { id } }`,
      ALICE,
      {},
      { input: { category: "favorite-game", gameId } },
    );
    expect(errorCodes(favorite)).toEqual(["BAD_USER_INPUT"]);
    const award = await authedQuery(
      app,
      `mutation($input: SetYearAwardsInput!) { setYearAwards(input: $input) { id } }`,
      ALICE,
      {},
      { input: { year: 2024, ranking: [gameId], categories: [] } },
    );
    expect(errorCodes(award)).toEqual(["BAD_USER_INPUT"]);
  });
});

describe("publishing a draft", () => {
  it("names what is missing and leaves it a draft", async () => {
    const { id } = await draft(await seedGame(), ", yearPlayed: 2024");
    const res = await publish(id);
    expect(res.errors?.[0]?.message).toBe(
      "rating and hoursPlayed are required to publish a review.",
    );
    const row = await prisma.review.findUniqueOrThrow({ where: { id } });
    expect(row.publishedAt).toBeNull();
  });

  it("makes it public and announces it once, however often it is asked", async () => {
    const gameId = await seedGame("Celeste");
    const { id } = await draft(gameId, `, rating: 9, ${PLAYTIME_INPUT}`);

    const results = await Promise.all([publish(id), publish(id)]);
    for (const res of results) {
      expect(res.errors).toBeUndefined();
      expect(res.data?.publishReview.publishedAt).toEqual(expect.any(String));
    }
    const again = await publish(id);
    expect(again.data?.publishReview.publishedAt).toBe(
      results[0]?.data?.publishReview.publishedAt,
    );

    await settle();
    expect(posts).toHaveLength(1);
    const anon = await publicQuery<{ recentReviews: { id: string }[] }>(
      app,
      `{ recentReviews { id } }`,
    );
    expect(anon.data?.recentReviews).toEqual([{ id }]);
  });

  it("is its author's to do", async () => {
    const { id } = await draft(
      await seedGame(),
      `, rating: 9, ${PLAYTIME_INPUT}`,
    );
    expect(errorCodes(await publish(id, BOB))).toEqual(["FORBIDDEN"]);
  });

  it("goes to the top of the feed, not where the draft was started", async () => {
    const { id: older } = await draft(
      await seedGame("Older"),
      `, rating: 9, ${PLAYTIME_INPUT}`,
    );
    const newer = await authedQuery<{ createReview: { id: string } }>(
      app,
      `mutation { createReview(input: { gameId: "${await seedGame("Newer")}", rating: 8, content: "c", ${PLAYTIME_INPUT} }) { id } }`,
      ALICE,
    );
    await publish(older);
    const res = await publicQuery<{ recentReviews: { id: string }[] }>(
      app,
      `{ recentReviews { id } }`,
    );
    expect(res.data?.recentReviews.map((r) => r.id)).toEqual([
      older,
      newer.data?.createReview.id,
    ]);
  });
});

describe("a game first reviewed in a draft", () => {
  it("is newest in the library when the draft is published, not when it was started", async () => {
    const drafted = await prisma.game.create({
      data: {
        title: "Drafted",
        slug: "drafted",
        createdAt: new Date("2020-01-01"),
      },
    });
    const other = await prisma.game.create({
      data: {
        title: "Other",
        slug: "other",
        createdAt: new Date("2025-01-01"),
      },
    });
    const { id } = await draft(drafted.id, `, rating: 9, ${PLAYTIME_INPUT}`);
    await authedQuery(
      app,
      `mutation { createReview(input: { gameId: "${other.id}", rating: 8, content: "c", ${PLAYTIME_INPUT} }) { id } }`,
      BOB,
    );
    await publish(id);

    const res = await publicQuery<{ games: { id: string }[] }>(
      app,
      `{ games(sort: NEWEST) { id } }`,
    );
    expect(res.data?.games.map((g) => g.id)).toEqual([drafted.id, other.id]);
  });
});

describe("exporting a draft", () => {
  it("marks it, and leaves out a score it does not have", () => {
    expect(
      formatReview({
        gameTitle: "Hades",
        rating: null,
        content: "Notes.",
        draft: true,
      }),
    ).toBe("# Hades\n**Status:** Draft\n\nNotes.\n");
  });
});
