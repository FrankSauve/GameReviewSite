import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation } from "@apollo/client/react";
import {
  GET_RECENT_REVIEWS,
  RECENT_REVIEWS_PAGE_SIZE,
} from "../graphql/queries";
import { CREATE_COMMENT } from "../graphql/mutations";
import { useAuth } from "../contexts/AuthContext";
import { usePageParam } from "../hooks/usePageParam";
import type { Comment, Review } from "../types";
import { formatRating, ratingColor } from "../lib/rating";
import { excerpt } from "../lib/markdown";
import { formatPlaytime } from "../lib/playtime";
import { gamePath, reviewPath, userPath } from "../lib/links";
import { GameCover } from "../components/GameCover";
import { Pagination } from "../components/Pagination";
import { ReactionBar } from "../components/ReactionBar";
import { Avatar } from "../components/Avatar";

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

// ─── Review feed card ────────────────────────────────────────────────────────

function ReviewFeedCard({ review }: { review: Review }) {
  const game = review.game;
  const navigate = useNavigate();
  const { user, signIn } = useAuth();
  const [showComments, setShowComments] = useState(false);
  const [newComment, setNewComment] = useState("");
  const [localComments, setLocalComments] = useState(review.comments ?? []);

  const [createComment, { loading: submitting }] = useMutation<{
    createComment: Comment;
  }>(CREATE_COMMENT, {
    onCompleted(data) {
      setLocalComments((prev) => [...prev, data.createComment]);
      setNewComment("");
    },
  });

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newComment.trim();
    if (!trimmed || submitting) return;
    void createComment({
      variables: { input: { reviewId: review.id, content: trimmed } },
    });
  };

  const summary = excerpt(review.content, 220);

  return (
    // No overflow-hidden on the card: the cover art rounds its own corners
    // instead. What opens below the bar on the bottom edge escapes the card
    // entirely — see AnchoredOverlay.
    <article className="card card-interactive flex flex-col">
      {/* Main clickable row */}
      <button
        onClick={() => void navigate(reviewPath(review))}
        className="flex gap-0 text-left group w-full"
      >
        {/* Cover art */}
        <div className="w-28 sm:w-36 shrink-0 self-start sm:self-stretch relative overflow-hidden rounded-tl-card sm:rounded-l-card">
          {/* Poster-shaped on a phone, where the narrow text runs too tall for
              a poster to crop into; from sm the card's text sets the height. */}
          <div className="aspect-[2/3] sm:aspect-auto sm:absolute sm:inset-0">
            <GameCover game={game} size="md" art="poster" />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 p-4 min-w-0 flex flex-col gap-2">
          {/* Game title + meta */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={gamePath(game)}
              onClick={(e) => e.stopPropagation()}
              className="font-display text-content hover:text-accent-subtle-text transition-colors duration-theme truncate"
            >
              {game?.title ?? "Unknown Game"}
            </Link>
            {game?.releaseYear && (
              <span className="text-meta text-content-subtle">
                {game.releaseYear}
              </span>
            )}
          </div>

          {/* Score out of 10 */}
          <div className="flex items-baseline gap-1">
            <span
              className={`font-numeric text-title font-extrabold ${ratingColor(review.rating)}`}
            >
              {formatRating(review.rating)}
            </span>
            <span className="text-meta text-content-subtle">/ 10</span>
          </div>

          {/* Excerpt */}
          <p className="text-body text-content-muted flex-1">{summary}</p>

          {/* Footer: reviewer + time */}
          <div className="flex items-center gap-2 pt-1 border-t border-line/60">
            <Avatar user={review.user} size={6} />
            <Link
              to={userPath(review.user)}
              onClick={(e) => e.stopPropagation()}
              className="text-meta font-medium text-accent-subtle-text hover:text-accent-subtle-text transition-colors duration-theme"
            >
              {review.user?.username ?? "Anonymous"}
            </Link>
            <span className="text-meta text-content-subtle ml-auto shrink-0">
              {formatPlaytime(review.yearPlayed, review.hoursPlayed) ??
                timeAgo(review.publishedAt ?? review.createdAt)}
            </span>
          </div>
        </div>
      </button>

      {/* Reactions and comments */}
      <div className="px-4 pb-3 border-t border-line/60">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2.5">
          {/* Toggle button */}
          <button
            onClick={() => setShowComments((v) => !v)}
            className="flex items-center gap-1.5 text-micro text-content-muted hover:text-content transition-colors duration-theme"
          >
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
                d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
              />
            </svg>
            {localComments.length}{" "}
            {localComments.length === 1 ? "comment" : "comments"}
            <svg
              className={`w-3 h-3 transition-transform duration-theme ${showComments ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>

          <ReactionBar reviewId={review.id} reactions={review.reactions} />
        </div>

        {showComments && (
          <div className="mt-2 space-y-3">
            {/* Existing comments */}
            {localComments.length > 0 && (
              <div className="space-y-2 pl-3 border-l-2 border-line">
                {localComments.map((comment) => (
                  <div key={comment.id} className="flex gap-2">
                    <Avatar user={comment.user} size={5} className="mt-0.5" />
                    <div className="min-w-0">
                      <span className="text-micro font-semibold text-content-body">
                        {comment.user?.username ?? "Unknown"}
                      </span>
                      <span className="text-micro text-content-subtle ml-2">
                        {timeAgo(comment.createdAt)}
                      </span>
                      <p className="text-meta text-content-muted mt-0.5">
                        {comment.content}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Add comment form (logged-in users only) */}
            {user ? (
              <form
                onSubmit={handleSubmitComment}
                className="flex items-center gap-2 pt-1"
              >
                <Avatar user={user} size={6} />
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Add a comment…"
                  maxLength={500}
                  disabled={submitting}
                  className="input-field flex-1 rounded-pill px-3 py-1.5 text-micro"
                />
                <button
                  type="submit"
                  disabled={!newComment.trim() || submitting}
                  className="btn-primary rounded-pill px-3 py-1.5 text-micro"
                >
                  {submitting ? "…" : "Post"}
                </button>
              </form>
            ) : (
              <p className="text-micro text-content-subtle pt-1 pl-1">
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
    </article>
  );
}

// ─── Skeletons ────────────────────────────────────────────────────────────────

function ReviewFeedSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="card overflow-hidden flex animate-pulse h-36">
          <div className="w-28 sm:w-36 bg-surface-raised shrink-0" />
          <div className="flex-1 p-4 space-y-3">
            <div className="h-4 skeleton-bar w-2/3" />
            <div className="h-3 skeleton-bar w-1/4" />
            <div className="h-12 skeleton-bar" />
            <div className="h-3 skeleton-bar w-1/3 mt-auto" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function HomePage() {
  const [page, goTo] = usePageParam();

  const { data: reviewsData, loading: reviewsLoading } = useQuery<{
    recentReviews: Review[];
    recentReviewsCount: number;
  }>(GET_RECENT_REVIEWS, {
    variables: { offset: page * RECENT_REVIEWS_PAGE_SIZE },
    fetchPolicy: "network-only",
  });
  const reviewsPending = reviewsLoading && !reviewsData;

  const reviews = reviewsData?.recentReviews ?? [];
  const totalReviews = reviewsData?.recentReviewsCount ?? 0;
  const totalPages = Math.ceil(totalReviews / RECENT_REVIEWS_PAGE_SIZE);

  return (
    <div className="space-y-10">
      {/* ── Recent Reviews ───────────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="section-head text-title">Recent Reviews</h2>
          {totalReviews > 0 && (
            <span className="text-micro text-content-subtle">
              {totalReviews} total
            </span>
          )}
        </div>

        {reviewsPending && <ReviewFeedSkeleton />}

        {!reviewsPending && reviews.length === 0 && (
          <div className="empty-state space-y-3">
            <p className="text-4xl">✍️</p>
            <p className="text-content-muted font-medium">
              {totalReviews > 0 ? "Nothing on this page" : "No reviews yet"}
            </p>
            <p className="text-meta text-content-subtle">
              {totalReviews > 0 ? (
                <button
                  onClick={() => goTo(0)}
                  className="text-accent-subtle-text transition-colors duration-theme"
                >
                  The feed is not that long — back to page one.
                </button>
              ) : (
                "Search for a game in the navbar, then be the first to leave a review."
              )}
            </p>
          </div>
        )}

        {!reviewsPending && reviews.length > 0 && (
          <>
            <div className="space-y-3">
              {reviews.map((review) => (
                <ReviewFeedCard key={review.id} review={review} />
              ))}
            </div>

            <Pagination
              page={page}
              totalPages={totalPages}
              onChange={goTo}
              label="Recent review pages"
            />
          </>
        )}
      </section>
    </div>
  );
}
