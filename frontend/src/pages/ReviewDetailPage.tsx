import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useApolloClient, useMutation, useQuery } from "@apollo/client/react";
import { GET_REVIEW } from "../graphql/queries";
import {
  CREATE_COMMENT,
  DELETE_COMMENT,
  DELETE_REVIEW,
  PUBLISH_REVIEW,
  UPDATE_REVIEW,
} from "../graphql/mutations";
import { errorMessage } from "../lib/errorMessage";
import { useAutosave } from "../hooks/useAutosave";
import { outlivingPage, type AutosaveStatus } from "../lib/autosave";
import { missingToPublish } from "../lib/reviewDrafts";
import { useAuth } from "../contexts/AuthContext";
import { formatRating, ratingColor } from "../lib/rating";
import { currentYear, formatPlaytime, snapHours } from "../lib/playtime";
import { RatingInput } from "../components/RatingInput";
import { PlaytimeInput } from "../components/PlaytimeInput";
import { PlatformSelect } from "../components/PlatformSelect";
import { GenreInput } from "../components/GenreInput";
import { LabelChips } from "../components/LabelChips";
import { SecondaryGenresInput } from "../components/SecondaryGenresInput";
import { Markdown } from "../components/Markdown";
import { ReactionBar } from "../components/ReactionBar";
import type { ReactionSummary } from "../types";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { gamePath, reviewPath, userPath } from "../lib/links";
import { GameArtBand } from "../components/GameArtBand";
import { useCanonicalPath } from "../hooks/useCanonicalPath";
import { Avatar } from "../components/Avatar";

interface CommentUser {
  id: string;
  slug?: string | null;
  username: string;
  avatarColor?: string | null;
}
interface ReviewComment {
  id: string;
  content: string;
  createdAt: string;
  user?: CommentUser | null;
  reactions?: ReactionSummary[] | null;
}
interface ReviewGame {
  id: string;
  slug?: string | null;
  title: string;
  coverUrl?: string | null;
  posterUrl?: string | null;
  bannerUrl?: string | null;
  releaseYear?: number | null;
  genres?: string[];
  communityGenres?: string[];
  communitySecondaryGenres?: string[];
  reviewCount?: number | null;
}
interface ReviewDetail {
  id: string;
  slug?: string | null;
  /** Null only on a draft. */
  rating: number | null;
  content: string;
  /** Null while it is a draft, which only its author is ever sent. */
  publishedAt?: string | null;
  createdAt: string;
  yearPlayed?: number | null;
  hoursPlayed?: number | null;
  platform?: string | null;
  genre?: string | null;
  secondaryGenres?: string[];
  user?: CommentUser | null;
  game?: ReviewGame | null;
  comments?: ReviewComment[];
  reactions?: ReactionSummary[] | null;
}

const TAG =
  "text-micro font-medium bg-surface-raised text-content-body px-2 py-0.5 rounded-pill border border-line-strong";

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function ReviewDetailPage() {
  // The whole path under /reviews is the key: `alice/elden-ring` is what the
  // review stores as its slug, and a UUID arrives as the same single string.
  const id = useParams()["*"] || undefined;
  const { user, signIn } = useAuth();

  const { data, loading, error } = useQuery<{ review: ReviewDetail | null }>(
    GET_REVIEW,
    { variables: { id }, skip: !id },
  );

  useCanonicalPath(data?.review ? reviewPath(data.review) : null);

  const refetchOpts = {
    refetchQueries: [{ query: GET_REVIEW, variables: { id } }],
  };

  const [deleteReview, { loading: deleting }] = useMutation(DELETE_REVIEW, {
    ...refetchOpts,
    // Evicted rather than refetched: the library is not mounted while this page is.
    update: (cache) => {
      cache.evict({ id: "ROOT_QUERY", fieldName: "games" });
      cache.evict({ id: "ROOT_QUERY", fieldName: "gamesCount" });
      cache.evict({ id: "ROOT_QUERY", fieldName: "draftReviews" });
    },
  });
  const [updateReview, { loading: saving }] = useMutation(UPDATE_REVIEW, {
    ...refetchOpts,
    // The profile reads these as ReviewSummary, a separate cache entity this
    // write does not touch; its drafts list is ordered by the last edit.
    update: (cache) => {
      for (const fieldName of ["reviewSummariesByUser", "draftReviews"])
        cache.evict({ id: "ROOT_QUERY", fieldName });
    },
  });
  const [publishReview, { loading: publishing, error: publishError }] =
    useMutation(PUBLISH_REVIEW, {
      ...refetchOpts,
      // Everything that counts reviews now counts this one.
      update: (cache) => {
        for (const fieldName of [
          "reviewSummariesByUser",
          "recentReviews",
          "recentReviewsCount",
          "games",
          "gamesCount",
          "draftReviews",
        ])
          cache.evict({ id: "ROOT_QUERY", fieldName });
      },
    });
  const [deleteComment] = useMutation(DELETE_COMMENT, refetchOpts);
  const [createComment, { loading: submitting }] = useMutation(
    CREATE_COMMENT,
    refetchOpts,
  );

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editYear, setEditYear] = useState(currentYear());
  const [editHours, setEditHours] = useState("");
  const [editPlatform, setEditPlatform] = useState("");
  const [editGenre, setEditGenre] = useState("");
  const [editSecondaryGenres, setEditSecondaryGenres] = useState<string[]>([]);
  const [newComment, setNewComment] = useState("");
  const client = useApolloClient();

  const draftId =
    data?.review && !data.review.publishedAt ? data.review.id : null;
  const editHoursNum = Number(editHours);
  const editHoursGiven =
    editHours.trim() !== "" &&
    Number.isFinite(editHoursNum) &&
    editHoursNum > 0;
  const editFields = {
    rating: editRating,
    content: editContent.trim(),
    yearPlayed: editYear,
    hoursPlayed: editHoursGiven ? snapHours(editHoursNum) : null,
    platform: editPlatform || null,
    genre: editGenre.trim() || null,
    secondaryGenres: editSecondaryGenres,
  };
  // A draft saves itself while it is edited; a published review only when asked.
  const editBlocked = !editContent.trim()
    ? "a draft needs some text"
    : editHoursGiven || editHours.trim() === ""
      ? null
      : "hours must be a number above 0";
  const autosave = useAutosave(
    draftId && editing && !editBlocked ? editFields : null,
    async (input, urgent) => {
      if (!draftId) return;
      await client.mutate({
        mutation: UPDATE_REVIEW,
        variables: { id: draftId, input },
        update: (cache) =>
          void cache.evict({ id: "ROOT_QUERY", fieldName: "draftReviews" }),
        ...(urgent ? outlivingPage(input) : {}),
      });
    },
    Boolean(draftId) && editing,
  );

  if (loading && !data) {
    return (
      <div className="w-screen relative left-1/2 right-1/2 -mx-[50vw] px-4 sm:px-6 lg:px-10">
        <div className="page-column space-y-4 animate-pulse">
          <div className="h-52 bg-surface-raised rounded-card" />
          <div className="card p-card-pad space-y-3">
            <div className="h-5 skeleton-bar w-1/3" />
            <div className="h-3 skeleton-bar w-1/5" />
            <div className="h-24 skeleton-bar" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data?.review) {
    return (
      <div className="empty-state space-y-3 max-w-2xl mx-auto">
        <p className="text-4xl">💬</p>
        <p className="text-content-body font-medium">Review not found</p>
        <Link
          to="/"
          className="text-accent-subtle-text hover:text-accent-subtle-text text-meta transition-colors duration-theme"
        >
          Back to home
        </Link>
      </div>
    );
  }

  const review = data.review;
  const isDraft = !review.publishedAt;
  const game = review.game;
  const isOwner = user?.id === review.user?.id;
  const comments = review.comments ?? [];
  const playtime = formatPlaytime(review.yearPlayed, review.hoursPlayed);

  const startEdit = () => {
    setEditRating(review.rating);
    setEditContent(review.content);
    setEditYear(review.yearPlayed ?? currentYear());
    setEditHours(review.hoursPlayed != null ? String(review.hoursPlayed) : "");
    setEditPlatform(review.platform ?? "");
    setEditGenre(review.genre ?? "");
    setEditSecondaryGenres(review.secondaryGenres ?? []);
    setEditing(true);
  };

  // A draft may leave the score and the hours empty; publishing asks for them.
  const editHoursValid = editHoursGiven || (isDraft && editHours.trim() === "");
  const editRatingValid = editRating !== null || isDraft;
  const canSave =
    Boolean(editContent.trim()) && editHoursValid && editRatingValid;
  const missingText = missingToPublish(review);

  const handleSave = async () => {
    if (!canSave) return;
    await updateReview({ variables: { id: review.id, input: editFields } });
    setEditing(false);
  };

  const handleDone = async () => {
    if (await autosave.flush()) setEditing(false);
  };

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newComment.trim();
    if (!trimmed || submitting) return;
    void createComment({
      variables: { input: { reviewId: review.id, content: trimmed } },
    });
    setNewComment("");
  };

  return (
    <div className="w-screen relative left-1/2 right-1/2 -mx-[50vw] px-4 sm:px-6 lg:px-10">
      <div className="page-column space-y-5">
        {/* ── Back breadcrumb ── */}
        <div className="flex items-center gap-2 text-meta">
          <Link
            to="/"
            className="text-content-subtle hover:text-content-body transition-colors duration-theme"
          >
            Home
          </Link>
          <span className="text-content-faint">/</span>
          {game && (
            <>
              <Link
                to={gamePath(game)}
                className="text-content-subtle hover:text-content-body transition-colors duration-theme truncate max-w-xs"
              >
                {game.title}
              </Link>
              <span className="text-content-faint">/</span>
            </>
          )}
          <span className="text-content-muted truncate">Review</span>
        </div>

        {/* ── Game banner ── */}
        {game && (
          <Link to={gamePath(game)} className="group block">
            <GameArtBand game={game} className="h-40 rounded-card" pad="p-4">
              <h2 className="text-title font-bold text-content-on-art group-hover:text-accent-subtle-text transition-colors duration-theme">
                {game.title}
              </h2>
              <div className="flex items-center gap-2 mt-0.5">
                {game.releaseYear && (
                  <span className="text-micro text-content-on-art/80">
                    {game.releaseYear}
                  </span>
                )}
                {game.genres && game.genres.length > 0 && (
                  <span className="text-micro text-content-on-art/65">
                    · {game.genres.join(", ")}
                  </span>
                )}
              </div>
            </GameArtBand>
          </Link>
        )}

        {/* ── Review body ── */}
        <div className="card p-card-pad space-y-4">
          {/* Header: avatar + name + rating + actions */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link to={userPath(review.user)}>
                <Avatar user={review.user} size={10} />
              </Link>
              <div>
                <Link
                  to={userPath(review.user)}
                  className="font-semibold text-content hover:text-accent-subtle-text transition-colors duration-theme"
                >
                  {review.user?.username ?? "Unknown"}
                </Link>
                <p className="font-meta text-meta text-content-subtle">
                  {review.publishedAt
                    ? timeAgo(review.publishedAt)
                    : `Draft · started ${timeAgo(review.createdAt)}`}
                  {playtime && <span> · played {playtime}</span>}
                </p>
                {(review.platform ||
                  review.genre ||
                  (review.secondaryGenres?.length ?? 0) > 0) && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {review.platform && (
                      <span className={TAG}>{review.platform}</span>
                    )}
                    {review.genre && (
                      <span className={TAG}>{review.genre}</span>
                    )}
                    <LabelChips
                      labels={review.secondaryGenres}
                      className={TAG}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Score */}
            {!editing && review.rating !== null && (
              <div className="flex items-baseline gap-1 shrink-0">
                <span
                  className={`text-display font-black ${ratingColor(review.rating)}`}
                >
                  {formatRating(review.rating)}
                </span>
                <span className="text-meta text-content-subtle">/ 10</span>
              </div>
            )}
            {!editing && review.rating === null && (
              <span className="text-meta text-content-subtle shrink-0">
                No score yet
              </span>
            )}
          </div>

          {isDraft && (
            <p className="text-meta text-content-muted bg-surface-raised border border-line-strong rounded-control px-3 py-2">
              Draft. Only you can see this until you publish it.
            </p>
          )}

          {/* Delete confirmation */}
          {confirmDelete && (
            <div className="flex items-center gap-3 bg-danger-subtle/40 border border-danger-subtle-border/50 rounded-control px-3 py-2.5">
              <p className="text-meta text-danger-text flex-1">
                Delete this review?
              </p>
              <Link
                // The game's only review takes the game with it; a draft is
                // not in the count.
                to={
                  game?.reviewCount === (isDraft ? 0 : 1)
                    ? "/games"
                    : gamePath(game)
                }
                onClick={() =>
                  void deleteReview({ variables: { id: review.id } })
                }
                className="text-micro font-semibold bg-danger hover:bg-danger-hover text-danger-contrast px-3 py-1 rounded-control transition-colors duration-theme disabled:opacity-50"
              >
                {deleting ? "Deleting…" : "Delete"}
              </Link>
              <button
                onClick={() => setConfirmDelete(false)}
                className="text-micro text-content-muted hover:text-content transition-colors duration-theme"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Edit form */}
          {editing ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-micro text-content-muted w-14 shrink-0">
                  Rating
                </span>
                <div className="flex-1 min-w-[16rem]">
                  <RatingInput
                    value={editRating}
                    onChange={setEditRating}
                    onClear={isDraft ? () => setEditRating(null) : undefined}
                    size="sm"
                  />
                </div>
              </div>

              <PlaytimeInput
                year={editYear}
                hours={editHours}
                onYearChange={setEditYear}
                onHoursChange={setEditHours}
                size="sm"
                optional={isDraft}
              />
              <PlatformSelect
                value={editPlatform}
                onChange={setEditPlatform}
                size="sm"
              />
              <GenreInput
                value={editGenre}
                onChange={setEditGenre}
                gameGenres={game?.genres}
                communityGenres={game?.communityGenres}
                communitySecondaryGenres={game?.communitySecondaryGenres}
                editing
                size="sm"
              />
              <SecondaryGenresInput
                value={editSecondaryGenres}
                onChange={setEditSecondaryGenres}
                genre={editGenre}
                gameGenres={game?.genres}
                communityGenres={game?.communityGenres}
                communitySecondaryGenres={game?.communitySecondaryGenres}
                size="sm"
              />
              <MarkdownEditor
                value={editContent}
                onChange={setEditContent}
                placeholder="Update your review…"
              />
              {isDraft ? (
                <div className="flex items-center gap-3 justify-end">
                  <DraftStatus status={autosave.status} blocked={editBlocked} />
                  <button
                    onClick={() => void handleDone()}
                    disabled={!canSave || autosave.status.kind === "saving"}
                    className="btn-primary text-meta py-1.5 px-3 disabled:opacity-50"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 justify-end">
                  <button
                    onClick={() => setEditing(false)}
                    className="btn-secondary text-meta py-1.5 px-3"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => void handleSave()}
                    disabled={saving || !canSave}
                    className="btn-primary text-meta py-1.5 px-3 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="prose-longform text-content">
                <Markdown>{review.content}</Markdown>
              </div>
              {!isDraft && (
                <ReactionBar
                  reviewId={review.id}
                  reactions={review.reactions}
                />
              )}
            </div>
          )}

          {/* Owner actions */}
          {isOwner && !editing && !confirmDelete && (
            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-line">
              {isDraft && (
                <button
                  onClick={() =>
                    void publishReview({ variables: { id: review.id } })
                  }
                  disabled={publishing || missingText !== null}
                  title={
                    missingText !== null
                      ? `Add ${missingText} to publish.`
                      : undefined
                  }
                  className="btn-primary text-micro py-1 px-3 disabled:opacity-50"
                >
                  {publishing ? "Publishing…" : "Publish"}
                </button>
              )}
              <button
                onClick={startEdit}
                className="flex items-center gap-1 text-micro text-content-muted hover:text-accent-subtle-text transition-colors duration-theme"
              >
                <PencilIcon /> Edit
              </button>
              <button
                onClick={() => setConfirmDelete(true)}
                className="flex items-center gap-1 text-micro text-content-muted hover:text-danger-text transition-colors duration-theme"
              >
                <TrashIcon /> Delete
              </button>
              {isDraft && missingText !== null && (
                <span className="text-micro text-content-subtle">
                  Add {missingText} to publish.
                </span>
              )}
            </div>
          )}
          {publishError && (
            <p className="text-danger-text text-meta">
              {errorMessage(publishError)}
            </p>
          )}
        </div>

        {/* ── Comments: a draft takes none ── */}
        {!isDraft && (
          <div className="card p-card-pad space-y-4">
            <h3 className="font-semibold text-content-body text-meta">
              {comments.length} {comments.length === 1 ? "Comment" : "Comments"}
            </h3>

            {comments.length > 0 && (
              <div className="space-y-4 divide-y divide-line">
                {comments.map((comment) => (
                  <div key={comment.id} className="flex gap-3 pt-4 first:pt-0">
                    <Link to={userPath(comment.user)} className="shrink-0">
                      <Avatar user={comment.user} size={8} />
                    </Link>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <Link
                          to={userPath(comment.user)}
                          className="text-meta font-semibold text-content hover:text-accent-subtle-text transition-colors duration-theme"
                        >
                          {comment.user?.username ?? "Unknown"}
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-micro text-content-subtle">
                            {timeAgo(comment.createdAt)}
                          </span>
                          {user?.id === comment.user?.id && (
                            <button
                              onClick={() =>
                                void deleteComment({
                                  variables: { id: comment.id },
                                })
                              }
                              className="text-content-subtle hover:text-danger-text transition-colors duration-theme"
                              title="Delete comment"
                            >
                              <TrashIcon size="sm" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-body text-content-body mt-1">
                        {comment.content}
                      </p>
                      <div className="mt-2">
                        <ReactionBar
                          commentId={comment.id}
                          reactions={comment.reactions}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Add comment */}
            {user ? (
              <form
                onSubmit={handleSubmitComment}
                className="flex items-center gap-3 pt-2 border-t border-line"
              >
                <Avatar user={user} size={8} />
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Add a comment…"
                  maxLength={500}
                  disabled={submitting}
                  className="flex-1 bg-surface-raised/60 border border-line-strong rounded-pill px-4 py-2 text-body text-content placeholder-content-subtle focus:outline-none focus:border-accent-border disabled:opacity-50 transition-colors duration-theme"
                />
                <button
                  type="submit"
                  disabled={!newComment.trim() || submitting}
                  className="px-4 py-2 bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-accent-contrast text-meta font-semibold rounded-pill transition-colors duration-theme"
                >
                  {submitting ? "…" : "Post"}
                </button>
              </form>
            ) : (
              <p className="text-meta text-content-subtle pt-2 border-t border-line">
                <button
                  onClick={() => signIn()}
                  className="text-accent-subtle-text hover:text-accent-subtle-text transition-colors duration-theme"
                >
                  Sign in
                </button>{" "}
                to leave a comment.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function DraftStatus({
  status,
  blocked,
}: {
  status: AutosaveStatus;
  /** Why nothing is saving now, which outranks whatever the last save said. */
  blocked: string | null;
}) {
  return (
    <span
      aria-live="polite"
      className={`text-micro ${blocked || status.kind === "error" ? "text-danger-text" : "text-content-subtle"}`}
    >
      {blocked
        ? `Not saving: ${blocked}.`
        : status.kind === "saving"
          ? "Saving…"
          : status.kind === "saved"
            ? "Saved"
            : status.kind === "error"
              ? `Couldn't save: ${status.message}`
              : "Saves as you type"}
    </span>
  );
}

function PencilIcon() {
  return (
    <svg
      className="w-3.5 h-3.5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
      />
    </svg>
  );
}

function TrashIcon({ size = "md" }: { size?: "sm" | "md" }) {
  const cls = size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5";
  return (
    <svg className={cls} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
      />
    </svg>
  );
}
