import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@apollo/client/react";
import { GET_DRAFT_REVIEWS } from "../graphql/queries";
import { DraftReviews, type DraftReview } from "../components/DraftReviews";
import { useAuth } from "../contexts/AuthContext";
import { formatRating, ratingColor } from "../lib/rating";
import { formatHours } from "../lib/playtime";
import {
  ORDER_FOR,
  genreFilterOptions,
  groupReviews,
  type Grouping,
} from "../lib/grouping";
import { useReviewSummaries } from "../hooks/useReviewSummaries";
import { GroupedReviewList } from "../components/GroupedReviewList";
import { FavoritesGrid } from "../components/FavoritesGrid";
import { YearAwards } from "../components/YearAwards";
import { pickableGames } from "../lib/favorites";
import { parseAwardYear } from "../lib/awards";
import { ProfileBio } from "../components/ProfileBio";
import { Avatar } from "../components/Avatar";
import { AvatarColorPicker } from "../components/AvatarColorPicker";
import {
  EXPORT_REVIEWS_PATH,
  favoritesImagePath,
  isKeyOf,
  userPath,
} from "../lib/links";
import { useCanonicalPath } from "../hooks/useCanonicalPath";
import {
  PROFILE_TAB_PATH,
  PROFILE_TABS,
  isReviewTab,
  type ProfileTab,
} from "../lib/profileViews";

interface UserProfilePageProps {
  /** Which view this route renders; see PROFILE_ROUTES. */
  tab?: ProfileTab;
}

export function UserProfilePage({ tab = "year" }: UserProfilePageProps) {
  const { id, year: yearParam } = useParams<{ id: string; year: string }>();
  const { user: me } = useAuth();
  const [params, setParams] = useSearchParams();
  const genreFilter = params.get("genre")?.trim() ?? "";

  // Favorites and Awards still need the summaries: the header comes from the
  // same query, and the pickers offer exactly the games they name. Borrowing the
  // default tab's ordering shares its cache entry rather than adding a fourth.
  const grouping: Grouping = isReviewTab(tab) ? tab : "year";

  const {
    data: fresh,
    previousData,
    loading,
    error,
    complete,
    partial,
  } = useReviewSummaries(id, ORDER_FOR[grouping]);

  // Always the signed-in account's own, so it is fetched on that profile only.
  const { data: draftData } = useQuery<{ draftReviews: DraftReview[] }>(
    GET_DRAFT_REVIEWS,
    { skip: !me || !isKeyOf(me, id) },
  );

  // While another view of the same profile loads, the header and tabs stay up
  // from the last result, so focus and a bio draft survive; only the list
  // waits. The header's totals don't depend on the ordering.
  const prevUser = previousData?.user;
  const data =
    fresh ?? (prevUser && isKeyOf(prevUser, id) ? previousData : undefined);

  const awardYear = tab === "awards" ? parseAwardYear(yearParam) : null;
  const tabPath =
    awardYear != null
      ? `${PROFILE_TAB_PATH.awards}/${awardYear}`
      : PROFILE_TAB_PATH[tab];
  useCanonicalPath(fresh?.user ? userPath(fresh.user, tabPath) : null);

  if (loading && !data) {
    return (
      <div className="space-y-6 page-column">
        <div className="card p-card-pad flex items-center gap-5 animate-pulse">
          <div className="w-16 h-16 rounded-pill bg-surface-raised shrink-0" />
          <div className="space-y-2 flex-1">
            <div className="h-5 skeleton-bar w-40" />
            <div className="h-3 skeleton-bar w-28" />
          </div>
        </div>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="card h-16 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error || !data?.user) {
    return (
      <div className="empty-state space-y-3">
        <p className="text-4xl">👤</p>
        <p className="text-content-body font-medium">User not found</p>
        <Link
          to="/"
          className="text-accent-subtle-text hover:text-accent-subtle-text text-meta transition-colors duration-theme"
        >
          Back to home
        </Link>
      </div>
    );
  }

  const profile = data.user;
  const reviews = data.reviewSummariesByUser ?? [];
  const genreOptions = genreFilterOptions(reviews);
  // The URL may spell it in any case; the menu shows the profile's spelling.
  const selectedGenre =
    genreOptions.find((g) => g.toLowerCase() === genreFilter.toLowerCase()) ??
    genreFilter;
  const groups = groupReviews(reviews, grouping, genreFilter);
  const setGenreFilter = (genre: string) => {
    const next = new URLSearchParams(params);
    if (genre) next.set("genre", genre);
    else next.delete("genre");
    setParams(next);
  };
  const isOwnProfile = me?.id === profile.id;
  const drafts = isOwnProfile ? (draftData?.draftReviews ?? []) : [];

  const totalHours = profile.hoursPlayed ?? 0;

  return (
    <div className="space-y-6 page-column">
      {/* ── Profile header ── */}
      <div className="card p-card-pad flex flex-col sm:flex-row items-center sm:items-start gap-5">
        {isOwnProfile ? (
          <AvatarColorPicker user={profile} />
        ) : (
          <Avatar user={profile} size={16} />
        )}
        <div className="flex-1 text-center sm:text-left space-y-1">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <h1 className="font-display text-title text-content">
              {profile.username}
            </h1>
            {isOwnProfile && (
              <span className="text-micro font-medium px-2 py-0.5 rounded-pill bg-accent-subtle/60 text-accent-subtle-text border border-accent-subtle-border">
                You
              </span>
            )}
            {/*
              A plain link, not a fetch-then-Blob: the request carries the
              session cookie either way, and letting the browser handle the
              download means the file never has to exist in memory here. Only
              on your own profile, because the endpoint only ever writes the
              reviews of whoever is signed in.
            */}
            {isOwnProfile && (profile.reviewCount > 0 || drafts.length > 0) && (
              <a
                href={EXPORT_REVIEWS_PATH}
                download
                className="text-micro font-medium text-content-muted hover:text-accent-subtle-text transition-colors duration-theme"
              >
                Export as zip
              </a>
            )}
          </div>
          <div className="pt-1">
            <ProfileBio bio={profile.bio} isOwnProfile={isOwnProfile} />
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-2">
            <div className="text-center">
              <p className="font-display text-title text-content">
                {profile.reviewCount}
              </p>
              <p className="text-micro text-content-subtle">
                {profile.reviewCount === 1 ? "review" : "reviews"}
              </p>
            </div>
            {profile.averageRating != null && (
              <div className="text-center">
                <p
                  className={`text-title font-bold ${ratingColor(profile.averageRating)}`}
                >
                  {formatRating(Math.round(profile.averageRating * 10) / 10)}
                </p>
                <p className="text-micro text-content-subtle">avg score</p>
              </div>
            )}
            {totalHours > 0 && (
              <div className="text-center">
                <p className="font-display text-title text-content">
                  {formatHours(Math.round(totalHours))}
                </p>
                <p className="text-micro text-content-subtle">played</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <DraftReviews drafts={drafts} />

      {/* ── View tabs ── */}
      <nav className="flex gap-1 border-b border-line overflow-x-auto">
        {PROFILE_TABS.map((entry) => {
          const active = entry.tab === tab;
          return (
            <Link
              key={entry.tab}
              to={{
                pathname: userPath(profile, PROFILE_TAB_PATH[entry.tab]),
                // The filter carries across the review tabs only.
                search:
                  genreFilter && isReviewTab(entry.tab)
                    ? `?${new URLSearchParams({ genre: genreFilter })}`
                    : "",
              }}
              aria-current={active ? "page" : undefined}
              className={`px-2 sm:px-3 py-2 text-meta font-medium -mb-px border-b-2 whitespace-nowrap transition-colors duration-theme ${
                active
                  ? "border-accent-hover text-accent-subtle-text"
                  : "border-transparent text-content-subtle hover:text-content-body"
              }`}
            >
              {entry.label}
            </Link>
          );
        })}
      </nav>

      {isReviewTab(tab) && (genreOptions.length > 0 || genreFilter) && (
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by genre"
            value={selectedGenre}
            onChange={(e) => setGenreFilter(e.target.value)}
            className="input-field w-auto text-meta px-2 py-1.5"
          >
            <option value="">All genres</option>
            {!genreOptions.includes(selectedGenre) && selectedGenre && (
              <option value={selectedGenre}>{selectedGenre}</option>
            )}
            {genreOptions.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
      )}

      {fresh && !complete && (
        <p aria-live="polite" className="text-micro text-content-subtle">
          {partial
            ? "Couldn't load older reviews. Reload to try again."
            : "Loading older reviews…"}
        </p>
      )}

      {/* ── Favorites, awards, or the review list in the chosen view ── */}
      {!fresh ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="card h-16 animate-pulse" />
          ))}
        </div>
      ) : tab === "favorites" ? (
        <FavoritesGrid
          userId={profile.id}
          isOwnProfile={isOwnProfile}
          pickable={pickableGames(reviews)}
          imagePath={favoritesImagePath(profile)}
        />
      ) : tab === "awards" ? (
        <YearAwards
          profile={profile}
          isOwnProfile={isOwnProfile}
          summaries={reviews}
          urlYear={awardYear}
        />
      ) : groups.length === 0 && genreFilter ? (
        <div className="card p-10 text-center space-y-2">
          <p className="text-content-muted">
            No reviews under {selectedGenre}.
          </p>
          <button
            onClick={() => setGenreFilter("")}
            className="text-meta text-accent-subtle-text hover:text-accent-subtle-text font-medium"
          >
            Clear filter
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="card p-10 text-center space-y-2">
          <p className="text-3xl">✍️</p>
          <p className="text-content-muted">
            {isOwnProfile
              ? "You haven't written any reviews yet."
              : "No reviews yet."}
          </p>
        </div>
      ) : (
        <GroupedReviewList
          key={grouping}
          groups={groups}
          showGroupAverage={grouping === "year" || grouping === "genre"}
        />
      )}
    </div>
  );
}
