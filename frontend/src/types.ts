export interface User {
  id: string;
  slug?: string | null;
  username: string;
  email?: string;
  /** A key from lib/avatarColor.ts; null until the account picks one. */
  avatarColor?: string | null;
}

export interface Comment {
  id: string;
  content: string;
  createdAt: string;
  user?: User | null;
}

/** One emoji on a review or a comment, as the API summarises it. */
export interface ReactionSummary {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface GameSnippet {
  id: string;
  slug?: string | null;
  title: string;
  genres?: string[];
  coverUrl?: string | null;
  posterUrl?: string | null;
  releaseYear?: number | null;
}

export interface Review {
  id: string;
  slug?: string | null;
  rating: number;
  content: string;
  yearPlayed?: number | null;
  hoursPlayed?: number | null;
  /** One of lib/platforms.ts; null for a review that records none. */
  platform?: string | null;
  /** The reviewer's own choice; null falls back to the game's genres. */
  genre?: string | null;
  /** Filtered by on the profile, never grouped by. */
  secondaryGenres?: string[];
  /** Null only on a draft, which no list carries. */
  publishedAt?: string | null;
  createdAt: string;
  user?: User | null;
  game?: GameSnippet | null;
  comments?: Comment[];
  reactions?: ReactionSummary[] | null;
}

export interface Game {
  id: string;
  slug?: string | null;
  title: string;
  genres?: string[];
  /** What its reviewers filed it under, commonest first. */
  communityGenres?: string[];
  communitySecondaryGenres?: string[];
  description?: string | null;
  coverUrl?: string | null;
  posterUrl?: string | null;
  bannerUrl?: string | null;
  releaseYear?: number | null;
  averageRating?: number | null;
  reviewCount?: number | null;
  reviews?: Review[];
  /** The viewer's own review, draft or not; the reviews list has no drafts. */
  viewerReview?: {
    id: string;
    slug?: string | null;
    publishedAt?: string | null;
  } | null;
}

export const GAME_SOURCES = ["STEAM", "TGDB", "RAWG"] as const;
export type GameSource = (typeof GAME_SOURCES)[number];

export interface ExternalGame {
  source: GameSource;
  externalId: string;
  title: string;
  coverUrl?: string | null;
  posterUrl?: string | null;
  bannerUrl?: string | null;
  releaseYear?: number | null;
  genres?: string[];
  metacritic?: number | null;
  /** Only from the single-game preview; search results carry none. */
  description?: string | null;
  /** The game already in the library under this source id, if any. */
  game?: {
    id: string;
    slug?: string | null;
    reviewCount?: number | null;
    posterUrl?: string | null;
  } | null;
  /** Only from the single-game preview: the reader decides if it is this game. */
  libraryMatch?: {
    id: string;
    slug?: string | null;
    title: string;
    releaseYear?: number | null;
  } | null;
}

export interface CurrentUser {
  id: string;
  slug?: string | null;
  username: string;
  avatarColor?: string | null;
}

/**
 * A manifesto, an essay — anything that is not a review. Called an Article by
 * the API and reached at /articles here; see backend/src/resolvers/article.ts.
 */
export interface Article {
  id: string;
  slug?: string | null;
  title: string;
  content: string;
  /** Null while it is a draft, and a draft is only ever returned to its author. */
  publishedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  author?: User | null;
}
