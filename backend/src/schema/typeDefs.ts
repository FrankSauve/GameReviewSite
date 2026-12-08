export const typeDefs = `#graphql

  type User {
    id: ID!
    slug: String!
    username: String!
    # Only returned to the authenticated owner of the account; null otherwise.
    email: String
    # A self-written introduction, in Markdown. Public, like the reviews.
    bio: String
    # A palette key, not a colour value. Null means the slug-derived fallback.
    avatarColor: String
    theme: String
    palette: String
    createdAt: String
    updatedAt: String
    # Bounded list. Prefer reviewCount/averageRating when you only need totals.
    reviews(limit: Int, offset: Int): [Review!]
    reviewCount: Int!
    averageRating: Float
    # Total hours across the reviews that record any; null when none do.
    hoursPlayed: Float
    # Bounded by the category list itself, so it takes no window.
    favorites: [FavoriteGame!]!
    # Years with at least one award picked, newest first.
    awardYears: [Int!]!
    # Always an object; an unpicked year has empty lists.
    awards(year: Int!): YearAwards!
  }

  # One game this account picked for one of the fixed categories in
  # backend/src/lib/favoriteCategories.ts. At most one per category.
  type FavoriteGame {
    id: ID!
    # A key from that list, not a display label; the client draws the label.
    category: String!
    game: Game!
  }

  # One account's awards for one year. The id is the account and year, so a
  # save lands on the same cache entry the profile read.
  type YearAwards {
    id: ID!
    year: Int!
    # Rank 1 is the game of the year. At most AWARD_RANK_MAX.
    ranking: [AwardRank!]!
    # Named by the account, in its chosen order. At most AWARD_CATEGORY_MAX.
    categories: [AwardCategory!]!
  }

  type AwardRank {
    id: ID!
    rank: Int!
    game: Game!
  }

  type AwardCategory {
    id: ID!
    name: String!
    game: Game!
  }

  type Game {
    id: ID!
    slug: String!
    title: String!
    # Capped server-side.
    genres: [String!]!
    description: String
    coverUrl: String
    # Portrait art, about 2:3; null when the source has none.
    posterUrl: String
    # Wide art without a logo, for a banner; null when the source has none.
    bannerUrl: String
    releaseYear: Int
    createdAt: String
    updatedAt: String
    # Bounded list. Prefer reviewCount when you only need the total.
    reviews(limit: Int, offset: Int): [Review!]
    reviewCount: Int!
    averageRating: Float
    # What its reviewers filed it under, commonest first, at most five each.
    # A profile falls back to the first for a review its author left unfiled.
    communityGenres: [String!]!
    communitySecondaryGenres: [String!]!
    # The signed-in account's own review of it, draft or published; null when
    # there is none or nobody is signed in.
    viewerReview: Review
  }

  enum GameSort {
    NEWEST
    OLDEST
    TITLE
    RELEASE_YEAR
    POPULAR
    HIGHEST_RATED
    MOST_PLAYED
  }

  # A scalar list, so the row guard does not have to bound it.
  type GameFacets {
    genres: [String!]!
  }

  enum GameSource {
    STEAM
    TGDB
    RAWG
  }

  # EVERYWHERE keeps Steam's results and adds the sources DEFAULT does not reach.
  enum GameSearchScope {
    DEFAULT
    EVERYWHERE
  }

  # A game at a source, which may not be in our database yet.
  type ExternalGame {
    source: GameSource!
    externalId: String!
    title: String!
    coverUrl: String
    # As on Game.
    posterUrl: String
    bannerUrl: String
    releaseYear: Int
    genres: [String!]
    metacritic: Int
    # Only from externalGame; search results carry none.
    description: String
    # The game already in the library under this source id, if any.
    game: Game
    # Only from externalGame: a game with the same title and a close year, which
    # the reader confirms or dismisses. Never treated as the same game by itself.
    libraryMatch: Game
  }

  # A review without its body.
  #
  # The profile groupings need a user's whole history at once, and User.reviews
  # cannot supply it: it is bounded at 50 by default and 100 at most, so a backlog
  # of fifty reviews already truncates. Raising that bound is not the answer — it
  # exists because the body is what made a 249-byte query return 2.6 MB — so this
  # is the same rows without the expensive field, which can be bounded far higher.
  type ReviewSummary {
    id: ID!
    slug: String!
    rating: Float!
    yearPlayed: Int
    hoursPlayed: Float
    # The platform the reviewer played on. Null for a review that has none.
    platform: String
    # The genre the reviewer filed it under. Null for a review that has none.
    genre: String
    # Up to five more, for filtering. Never repeats genre.
    secondaryGenres: [String!]!
    publishedAt: String
    createdAt: String
    commentCount: Int!
    game: Game
  }

  # How to order a list of a user's reviews.
  #
  # RECENT is by when the review was published; YEAR_DESC by when the game was
  # played, which is the axis the by-year grouping reads along.
  enum ReviewOrder {
    RECENT
    RATING_DESC
    YEAR_DESC
  }

  type Review {
    id: ID!
    slug: String!
    userId: ID!
    gameId: ID!
    # Null only on a draft, which only its author is ever shown.
    rating: Float
    content: String!
    # The year the game was played or finished, not the year the review was
    # written. Null only for reviews imported without one.
    yearPlayed: Int
    # Hours spent with the game.
    hoursPlayed: Float
    # The one platform the reviewer played on, from the fixed list in
    # backend/src/lib/platforms.ts. Null for a review that has none.
    platform: String
    # The one genre the reviewer filed it under, in their own words. Null for a
    # review that has none; the profile then falls back to the game's genres.
    genre: String
    # Up to five more, for filtering only: the profile never groups by them.
    # Never repeats genre.
    secondaryGenres: [String!]!
    # Null while it is a draft. A draft is returned only to its author, has no
    # comments or reactions, and is counted in no total or average.
    publishedAt: String
    createdAt: String
    updatedAt: String
    user: User
    game: Game
    # Bounded list. Prefer commentCount when you only need the total.
    comments(limit: Int, offset: Int): [Comment!]
    commentCount: Int!
    reactions: [ReactionSummary!]!
  }

  # A manifesto, an essay, anything that is not a review. Reached at /articles in
  # the app; see resolvers/article.ts for why it is not a Review with no game.
  type Article {
    id: ID!
    # Readable identifier, e.g. "our-manifesto". Re-derived if the title changes,
    # so a link shared before a rename stops resolving.
    slug: String!
    title: String!
    content: String!
    # Null while it is a draft. A draft is returned only to its author, and never
    # appears in the index for anybody else.
    publishedAt: String
    createdAt: String
    updatedAt: String
    author: User
  }

  type Comment {
    id: ID!
    userId: ID!
    reviewId: ID!
    content: String!
    createdAt: String
    updatedAt: String
    user: User
    review: Review
    reactions: [ReactionSummary!]!
  }

  # One emoji on one review or comment, with how many people put it there.
  # Never the rows: a reaction is only ever read as a count.
  type ReactionSummary {
    emoji: String!
    count: Int!
    # Whether the caller is one of them. Always false for an anonymous visitor.
    reacted: Boolean!
  }

  # ── Inputs ───────────────────────────────────────────────────────────────────

  input UpdateGameInput {
    title: String
    genres: [String!]
    description: String
    releaseYear: Int
  }

  # userId is taken from the session — not supplied by the client.
  #
  # rating, yearPlayed and hoursPlayed are required to publish, and optional on a
  # draft: published: false keeps it one, and omitting published publishes it.
  #
  # Exactly one of gameId and source with externalId. One not yet in the library
  # creates the game along with the review: a game exists only while it has one,
  # draft or not.
  input CreateReviewInput {
    gameId: ID
    source: GameSource
    externalId: ID
    rating: Float
    content: String!
    yearPlayed: Int
    hoursPlayed: Float
    platform: String
    genre: String
    secondaryGenres: [String!]
    published: Boolean
  }

  # An explicit null on platform or genre clears it; omitting it leaves it alone.
  # An explicit null or an empty list on secondaryGenres clears them. An explicit
  # null on rating, yearPlayed or hoursPlayed clears it on a draft only.
  input UpdateReviewInput {
    rating: Float
    content: String
    yearPlayed: Int
    hoursPlayed: Float
    platform: String
    genre: String
    secondaryGenres: [String!]
  }

  # authorId is taken from the session — not supplied by the client.
  input CreateArticleInput {
    title: String!
    content: String!
    # Defaults to true: writing something and then wondering why nobody can see
    # it is the worse default.
    published: Boolean
  }

  input UpdateArticleInput {
    title: String
    content: String
    published: Boolean
  }

  # An omitted field is left alone; an explicit empty one clears it.
  input UpdateProfileInput {
    bio: String
    avatarColor: String
    theme: String
    palette: String
  }

  input SetFavoriteGameInput {
    category: String!
    gameId: ID!
  }

  input AwardCategoryInput {
    name: String!
    gameId: ID!
  }

  # The whole year at once: ranking[0] is the game of the year. Every game must
  # be one the account reviewed with that yearPlayed, or one the year already
  # awards.
  input SetYearAwardsInput {
    year: Int!
    ranking: [ID!]!
    categories: [AwardCategoryInput!]!
  }

  input CreateCommentInput {
    reviewId: ID!
    content: String!
  }

  input UpdateCommentInput {
    content: String!
  }

  # Exactly one of the two ids, mirroring the CHECK on the table.
  input ToggleReactionInput {
    reviewId: ID
    commentId: ID
    emoji: String!
  }

  # ── Queries ──────────────────────────────────────────────────────────────────

  # Every list field takes a bounded window. Omitting the arguments does not mean
  # "all rows" — it means the server's default page size.
  type Query {
    me: User
    users(limit: Int, offset: Int): [User!]!
    user(id: ID!): User

    games(
      limit: Int
      offset: Int
      genre: String
      # A user id or slug; games that user has reviewed.
      reviewedBy: ID
      sort: GameSort
    ): [Game!]!
    # Total under the same filter, for paging controls.
    gamesCount(
      genre: String
      reviewedBy: ID
    ): Int!
    # Distinct genres across the catalogue, for the filter menu.
    gameFacets: GameFacets!
    game(id: ID!): Game
    # Reviewed games whose title contains the query, most-reviewed first.
    searchGames(query: String!, limit: Int): [Game!]!
    searchGamesExternal(query: String!, scope: GameSearchScope): [ExternalGame!]!
    externalGame(source: GameSource!, id: ID!): ExternalGame

    reviews(limit: Int, offset: Int): [Review!]!
    review(id: ID!): Review
    recentReviews(limit: Int, offset: Int): [Review!]!
    recentReviewsCount: Int!
    reviewsByGame(gameId: ID!, limit: Int, offset: Int): [Review!]!
    reviewsByUser(userId: ID!, limit: Int, offset: Int): [Review!]!
    # The signed-in account's drafts; empty when signed out. Every other review
    # query returns published reviews only, except review(id) for your own draft.
    draftReviews(limit: Int, offset: Int): [Review!]!

    # A user's reviews without their bodies, for the grouped profile views.
    # Bounded higher than the body-carrying lists precisely because it carries no
    # body. Grouping is the client's job: buckets are presentation, and returning
    # groups of reviews would multiply out against the row budget for no gain.
    reviewSummariesByUser(
      userId: ID!
      order: ReviewOrder
      limit: Int
      offset: Int
    ): [ReviewSummary!]!

    comments(reviewId: ID!, limit: Int, offset: Int): [Comment!]!
    comment(id: ID!): Comment

    # Published articles, newest publication first, plus your own drafts when you
    # are signed in. The count matches the same visibility, so paging controls
    # never render a page that is always empty.
    articles(limit: Int, offset: Int): [Article!]!
    articlesCount: Int!
    article(id: ID!): Article

    # Who reacted to one review or comment with one emoji, oldest first. Give
    # either reviewId or commentId, the same rule toggleReaction follows.
    #
    # Its own query rather than a field on ReactionSummary: the names are read
    # one emoji at a time, when somebody hovers a chip, and a feed page carries
    # hundreds of chips nobody will hover. Truncated to REACTOR_NAMES_MAX, so it
    # is shorter than the summary count once enough people have reacted.
    reactionUsers(reviewId: ID, commentId: ID, emoji: String!): [String!]!
  }

  # ── Mutations ────────────────────────────────────────────────────────────────

  type Mutation {
    deleteUser: Boolean!
    # Edits the signed-in account. No id: you may only edit your own profile.
    updateProfile(input: UpdateProfileInput!): User!
    # Sets or replaces the signed-in account's pick for one category, which must
    # name a game it has reviewed. No id, for the same reason as updateProfile.
    setFavoriteGame(input: SetFavoriteGameInput!): User!
    clearFavoriteGame(category: String!): User!
    # Replaces the signed-in account's awards for one year; empty lists clear it.
    setYearAwards(input: SetYearAwardsInput!): YearAwards!

    updateGame(id: ID!, input: UpdateGameInput!): Game!

    createReview(input: CreateReviewInput!): Review!
    updateReview(id: ID!, input: UpdateReviewInput!): Review!
    # Publishes your draft and announces it. One way, and a no-op on a review
    # that is already published.
    publishReview(id: ID!): Review!
    deleteReview(id: ID!): Boolean!

    createArticle(input: CreateArticleInput!): Article!
    updateArticle(id: ID!, input: UpdateArticleInput!): Article!
    deleteArticle(id: ID!): Boolean!

    # Adds the caller's reaction, or removes it if it is already there. Returns
    # the parent's whole summary, so the caller needs no refetch.
    toggleReaction(input: ToggleReactionInput!): [ReactionSummary!]!

    createComment(input: CreateCommentInput!): Comment!
    updateComment(id: ID!, input: UpdateCommentInput!): Comment!
    deleteComment(id: ID!): Boolean!
  }
`;
