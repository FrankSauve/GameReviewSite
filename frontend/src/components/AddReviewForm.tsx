import type { GameSource } from "../types";
import { useId, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";
import type { ApolloCache } from "@apollo/client";
import {
  CREATE_REVIEW,
  PUBLISH_REVIEW,
  UPDATE_REVIEW,
} from "../graphql/mutations";
import { GET_GAME } from "../graphql/queries";
import { useAuth } from "../contexts/AuthContext";
import { useAutosave } from "../hooks/useAutosave";
import { outlivingPage, type Save } from "../lib/autosave";
import { currentYear, snapHours } from "../lib/playtime";
import { RatingInput } from "./RatingInput";
import { PlaytimeInput } from "./PlaytimeInput";
import { PlatformSelect } from "./PlatformSelect";
import { GenreInput } from "./GenreInput";
import { SecondaryGenresInput } from "./SecondaryGenresInput";
import { DEFAULT_PLATFORM } from "../lib/platforms";
import { MarkdownEditor } from "./MarkdownEditor";
import { errorMessage } from "../lib/errorMessage";

interface AddReviewFormProps {
  /** A game in the library, or a source's title its first review will add. */
  target: { gameId: string } | { source: GameSource; externalId: string };
  gameGenres?: string[] | undefined;
  communityGenres?: string[] | undefined;
  communitySecondaryGenres?: string[] | undefined;
  onSuccess?: (game: { id: string; slug?: string | null }) => void;
}

interface CreatedGame {
  id: string;
  slug?: string | null;
}

interface CreateReviewResult {
  createReview: { id: string; game: CreatedGame };
}

interface ReviewFields {
  rating: number | null;
  content: string;
  yearPlayed: number;
  hoursPlayed: number | null;
  platform: string | null;
  genre: string | null;
  secondaryGenres: string[];
}

const DEFAULT_RATING = 8;

/** The draft lists change with every save; the rest only once it publishes. */
function evictDrafts(cache: ApolloCache) {
  cache.evict({ id: "ROOT_QUERY", fieldName: "draftReviews" });
}

// The profile reads these as ReviewSummary, a separate cache entity this write
// does not touch. Evicted rather than refetched: the library is not mounted
// while this form is.
function evictPublished(cache: ApolloCache) {
  for (const fieldName of [
    "reviewSummariesByUser",
    "recentReviews",
    "recentReviewsCount",
    "games",
    "gamesCount",
    "draftReviews",
  ])
    cache.evict({ id: "ROOT_QUERY", fieldName });
}

export function AddReviewForm({
  target,
  gameGenres,
  communityGenres,
  communitySecondaryGenres,
  onSuccess,
}: AddReviewFormProps) {
  const { user, signIn } = useAuth();
  const client = useApolloClient();
  const bodyId = useId();
  const [content, setContent] = useState("");
  const [rating, setRating] = useState<number | null>(DEFAULT_RATING);
  const [yearPlayed, setYearPlayed] = useState<number>(currentYear());
  const [hoursPlayed, setHoursPlayed] = useState("");
  const [platform, setPlatform] = useState(DEFAULT_PLATFORM);
  const [genre, setGenre] = useState("");
  const [secondaryGenres, setSecondaryGenres] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  /** Set by the first save; every later save and the publish name it. */
  const draft = useRef<{ id: string; game: CreatedGame } | null>(null);

  const hours = Number(hoursPlayed);
  const hoursValid =
    hoursPlayed.trim() !== "" && Number.isFinite(hours) && hours > 0;
  const hasContent = content.trim() !== "";
  const canPublish = hasContent && hoursValid && rating !== null;
  // A draft needs only the text, but hours it does give must be valid.
  const canDraft = hasContent && (hoursPlayed.trim() === "" || hoursValid);

  const fields: ReviewFields = {
    rating,
    content: content.trim(),
    yearPlayed,
    hoursPlayed: hoursValid ? snapHours(hours) : null,
    platform: platform || null,
    genre: genre.trim() || null,
    secondaryGenres,
  };

  const saveDraft: Save<ReviewFields> = async (input, urgent) => {
    const context = urgent ? outlivingPage(input) : {};
    const saved = draft.current;
    if (saved) {
      await client.mutate({
        mutation: UPDATE_REVIEW,
        variables: { id: saved.id, input },
        update: evictDrafts,
        ...context,
      });
      return;
    }
    const { data } = await client.mutate<CreateReviewResult>({
      mutation: CREATE_REVIEW,
      variables: { input: { ...target, ...input, published: false } },
      update: evictDrafts,
      ...context,
    });
    if (data) draft.current = data.createReview;
  };

  const autosave = useAutosave(
    user && canDraft ? fields : null,
    saveDraft,
    Boolean(user),
  );

  if (!user) {
    return (
      <p className="text-meta text-content-subtle">
        <button
          onClick={() => signIn()}
          className="text-accent-subtle-text hover:text-accent-subtle-text font-medium"
        >
          Sign in
        </button>{" "}
        to write a review.
      </p>
    );
  }

  const reset = () => {
    draft.current = null;
    setContent("");
    setRating(DEFAULT_RATING);
    setYearPlayed(currentYear());
    setHoursPlayed("");
    setPlatform(DEFAULT_PLATFORM);
    setGenre("");
    setSecondaryGenres([]);
  };

  // Publishes the draft autosave made, or writes the review outright if it
  // made none yet. Autosave is paused first, so no save can land after it.
  const publish = async () => {
    if (!canPublish || publishing) return;
    setPublishing(true);
    setPublishError(null);
    await autosave.stop();
    const refetchQueries =
      "gameId" in target
        ? [{ query: GET_GAME, variables: { id: target.gameId } }]
        : [];
    try {
      const saved = draft.current;
      let game: CreatedGame | undefined;
      if (saved) {
        await client.mutate({
          mutation: UPDATE_REVIEW,
          variables: { id: saved.id, input: fields },
        });
        await client.mutate({
          mutation: PUBLISH_REVIEW,
          variables: { id: saved.id },
          update: evictPublished,
          refetchQueries,
        });
        game = saved.game;
      } else {
        const { data } = await client.mutate<CreateReviewResult>({
          mutation: CREATE_REVIEW,
          variables: { input: { ...target, ...fields } },
          update: evictPublished,
          refetchQueries,
        });
        game = data?.createReview.game;
      }
      reset();
      if (game) onSuccess?.(game);
    } catch (err: unknown) {
      setPublishError(
        err instanceof Error ? errorMessage(err) : "Could not publish.",
      );
      autosave.resume();
    } finally {
      setPublishing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void publish();
  };

  const status = autosave.status;
  // Nothing saves while this holds, whatever the last save said.
  const blocked =
    hasContent && !canDraft ? "hours must be a number above 0" : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-body font-medium text-content-muted mb-2">
          Your Rating
        </label>
        <RatingInput
          value={rating}
          onChange={setRating}
          onClear={() => setRating(null)}
        />
      </div>

      <PlaytimeInput
        year={yearPlayed}
        hours={hoursPlayed}
        onYearChange={setYearPlayed}
        onHoursChange={setHoursPlayed}
      />

      <PlatformSelect value={platform} onChange={setPlatform} />

      <GenreInput
        value={genre}
        onChange={setGenre}
        gameGenres={gameGenres}
        communityGenres={communityGenres}
        communitySecondaryGenres={communitySecondaryGenres}
      />

      <SecondaryGenresInput
        value={secondaryGenres}
        onChange={setSecondaryGenres}
        genre={genre}
        gameGenres={gameGenres}
        communityGenres={communityGenres}
        communitySecondaryGenres={communitySecondaryGenres}
      />

      <div>
        <label htmlFor={bodyId} className="field-label text-body">
          Your Review
        </label>
        <MarkdownEditor
          id={bodyId}
          value={content}
          onChange={setContent}
          placeholder="Share your thoughts on this game..."
          required
        />
      </div>

      {publishError && (
        <p className="text-danger-text text-meta bg-danger-subtle/20 border border-danger-subtle-border rounded-control px-3 py-2">
          {publishError}
        </p>
      )}

      <p
        aria-live="polite"
        className={`text-micro ${blocked || status.kind === "error" ? "text-danger-text" : "text-content-subtle"}`}
      >
        {blocked
          ? `Not saving: ${blocked}.`
          : status.kind === "saving"
            ? "Saving draft…"
            : status.kind === "saved"
              ? "Draft saved. Only you can see it until you publish."
              : status.kind === "error"
                ? `Couldn't save the draft: ${status.message}`
                : "Saved as a draft while you write. Only you can see it until you publish."}
      </p>

      <button
        type="submit"
        disabled={publishing || !canPublish}
        className="btn-primary w-full"
      >
        {publishing ? "Submitting…" : "Submit Review"}
      </button>
    </form>
  );
}
