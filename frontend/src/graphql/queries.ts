import { gql } from "@apollo/client";

/** A page of the catalogue, plus the total the paging controls need. */
export const GET_GAMES = gql`
  query GetGames(
    $limit: Int
    $offset: Int
    $genre: String
    $reviewedBy: ID
    $sort: GameSort
  ) {
    games(
      limit: $limit
      offset: $offset
      genre: $genre
      reviewedBy: $reviewedBy
      sort: $sort
    ) {
      id
      slug
      title
      genres
      coverUrl
      releaseYear
      averageRating
      reviewCount
    }
    gamesCount(genre: $genre, reviewedBy: $reviewedBy)
  }
`;

/** The distinct genres in the catalogue, for the library's filter menu. */
export const GET_GAME_FACETS = gql`
  query GetGameFacets {
    gameFacets {
      genres
    }
  }
`;

export const SEARCH_GAMES_EXTERNAL = gql`
  query SearchGamesExternal($query: String!, $scope: GameSearchScope) {
    searchGamesExternal(query: $query, scope: $scope) {
      source
      externalId
      title
      coverUrl
      releaseYear
      genres
      metacritic
      game {
        id
        slug
        reviewCount
        posterUrl
      }
    }
  }
`;

/** A source's title as its first review will add it; nothing is written yet. */
export const GET_EXTERNAL_GAME = gql`
  query GetExternalGame($source: GameSource!, $id: ID!) {
    externalGame(source: $source, id: $id) {
      source
      externalId
      title
      coverUrl
      posterUrl
      bannerUrl
      releaseYear
      genres
      description
      game {
        id
        slug
      }
      libraryMatch {
        id
        slug
        title
        releaseYear
      }
    }
  }
`;

/** Reviewed games only; anything else is found through "Add game". */
export const SEARCH_GAMES = gql`
  query SearchGames($query: String!) {
    searchGames(query: $query) {
      id
      slug
      title
      genres
      coverUrl
      posterUrl
      releaseYear
      averageRating
      reviewCount
    }
  }
`;

export const GET_GAME = gql`
  query GetGame($id: ID!) {
    game(id: $id) {
      id
      slug
      title
      genres
      communityGenres
      communitySecondaryGenres
      description
      coverUrl
      posterUrl
      bannerUrl
      releaseYear
      averageRating
      viewerReview {
        id
        slug
        publishedAt
      }
      reviews {
        id
        slug
        rating
        content
        yearPlayed
        hoursPlayed
        publishedAt
        createdAt
        user {
          id
          slug
          username
          avatarColor
        }
        comments {
          id
          content
          createdAt
          user {
            id
            slug
            username
            avatarColor
          }
        }
      }
    }
  }
`;

/**
 * The feed's page size, and a literal in the document rather than a variable:
 * lib/maxRows.ts prices a variable limit at the field's maximum, and 50 reviews
 * times their comments and reactions is over the row budget.
 */
export const RECENT_REVIEWS_PAGE_SIZE = 10;

export const GET_RECENT_REVIEWS = gql`
  query GetRecentReviews($offset: Int) {
    recentReviews(limit: ${RECENT_REVIEWS_PAGE_SIZE}, offset: $offset) {
      id
      slug
      rating
      content
      yearPlayed
      hoursPlayed
      publishedAt
      createdAt
      user {
        id
        slug
        username
        avatarColor
      }
      game {
        id
        slug
        title
        genres
        coverUrl
        posterUrl
        releaseYear
      }
      reactions {
        emoji
        count
        reacted
      }
      comments {
        id
        content
        createdAt
        user {
          id
          slug
          username
          avatarColor
        }
      }
    }
    recentReviewsCount
  }
`;

export const GET_REVIEW = gql`
  query GetReview($id: ID!) {
    review(id: $id) {
      id
      slug
      rating
      content
      yearPlayed
      hoursPlayed
      platform
      genre
      secondaryGenres
      publishedAt
      createdAt
      user {
        id
        slug
        username
        avatarColor
      }
      game {
        id
        slug
        title
        reviewCount
        coverUrl
        posterUrl
        bannerUrl
        releaseYear
        genres
        communityGenres
        communitySecondaryGenres
      }
      reactions {
        emoji
        count
        reacted
      }
      comments {
        id
        content
        createdAt
        user {
          id
          slug
          username
          avatarColor
        }
        reactions {
          emoji
          count
          reacted
        }
      }
    }
  }
`;

export const GET_USERS = gql`
  query GetUsers {
    users {
      id
      slug
      username
      avatarColor
      reviewCount
      averageRating
    }
  }
`;

/**
 * The profile page's whole review history, read a page at a time by
 * useReviewSummaries until it is whole. Pages of 500 rather than the nested 50
 * precisely by not asking for `content`. Grouping happens in the browser;
 * `order` only picks the axis the server sorts along.
 */
export const GET_USER_REVIEW_SUMMARIES = gql`
  query GetUserReviewSummaries(
    $id: ID!
    $order: ReviewOrder!
    $limit: Int!
    $offset: Int!
  ) {
    user(id: $id) {
      id
      slug
      username
      avatarColor
      bio
      reviewCount
      averageRating
      hoursPlayed
    }
    reviewSummariesByUser(
      userId: $id
      order: $order
      limit: $limit
      offset: $offset
    ) {
      id
      slug
      rating
      genre
      secondaryGenres
      yearPlayed
      hoursPlayed
      createdAt
      commentCount
      game {
        id
        slug
        title
        coverUrl
        posterUrl
        releaseYear
        genres
        communityGenres
      }
    }
  }
`;

/** No `content`: twenty full manifestos is what the text budget exists to refuse. */
export const GET_ARTICLES = gql`
  query GetArticles($limit: Int, $offset: Int) {
    articles(limit: $limit, offset: $offset) {
      id
      slug
      title
      publishedAt
      createdAt
      author {
        id
        username
      }
    }
    articlesCount
  }
`;

export const GET_ARTICLE = gql`
  query GetArticle($id: ID!) {
    article(id: $id) {
      id
      slug
      title
      content
      publishedAt
      createdAt
      updatedAt
      author {
        id
        username
      }
    }
  }
`;

/**
 * The profile's Favorites tab. Its selection set is repeated by
 * SET_FAVORITE_GAME and CLEAR_FAVORITE_GAME so a write updates the cache
 * without a refetch; the three must stay identical.
 */
export const GET_USER_FAVORITES = gql`
  query GetUserFavorites($id: ID!) {
    user(id: $id) {
      id
      favorites {
        id
        category
        game {
          id
          slug
          title
          coverUrl
        }
      }
    }
  }
`;

const AWARD_GAME = `game { id slug title coverUrl posterUrl }`;

/** Selection set shared with SET_YEAR_AWARDS, so a save lands in the cache. */
export const YEAR_AWARDS_FIELDS = `
  id
  year
  ranking { id rank ${AWARD_GAME} }
  categories { id name ${AWARD_GAME} }
`;

/** Which years to offer, before a year's awards are fetched. */
export const GET_USER_AWARD_YEARS = gql`
  query GetUserAwardYears($id: ID!) {
    user(id: $id) {
      id
      awardYears
    }
  }
`;

export const GET_USER_AWARDS = gql`
  query GetUserAwards($id: ID!, $year: Int!) {
    user(id: $id) {
      id
      awards(year: $year) { ${YEAR_AWARDS_FIELDS} }
    }
  }
`;

/**
 * Who reacted with one emoji, for the hover card. Its own query, fetched when a
 * chip is hovered rather than with the review: a feed page carries hundreds of
 * chips and nobody hovers more than a few.
 */
export const GET_REACTION_USERS = gql`
  query GetReactionUsers($reviewId: ID, $commentId: ID, $emoji: String!) {
    reactionUsers(reviewId: $reviewId, commentId: $commentId, emoji: $emoji)
  }
`;

/** The signed-in account's drafts. Only ever its own: the server has no other. */
export const GET_DRAFT_REVIEWS = gql`
  query GetDraftReviews {
    draftReviews {
      id
      slug
      updatedAt
      game {
        id
        slug
        title
      }
    }
  }
`;
