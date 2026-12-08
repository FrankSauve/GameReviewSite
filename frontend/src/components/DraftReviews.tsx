import { useState } from "react";
import { Link } from "react-router-dom";
import { reviewPath } from "../lib/links";

export interface DraftReview {
  id: string;
  slug?: string | null;
  updatedAt?: string | null;
  game?: { id: string; slug?: string | null; title: string } | null;
}

/** Enough to pick up where you left off without pushing the reviews out of view. */
export const DRAFTS_SHOWN = 3;

/** Your own drafts, on your own profile; nobody else is ever sent them. */
export function DraftReviews({ drafts }: { drafts: DraftReview[] }) {
  const [expanded, setExpanded] = useState(false);
  if (drafts.length === 0) return null;
  // Newest edit first, as the server orders them.
  const shown = expanded ? drafts : drafts.slice(0, DRAFTS_SHOWN);
  const hidden = drafts.length - DRAFTS_SHOWN;
  return (
    <section aria-labelledby="drafts-heading" className="card p-card-pad">
      <h2
        id="drafts-heading"
        className="font-semibold text-content-body text-meta mb-2"
      >
        Drafts{" "}
        <span className="text-content-subtle font-normal">
          · only you can see these
        </span>
      </h2>
      <ul className="divide-y divide-line">
        {shown.map((draft) => (
          <li
            key={draft.id}
            className="flex items-baseline justify-between gap-3 py-2"
          >
            <Link
              to={reviewPath(draft)}
              className="text-body text-content hover:text-accent-subtle-text transition-colors duration-theme truncate"
            >
              {draft.game?.title ?? "Untitled"}
            </Link>
            {draft.updatedAt && (
              <span className="text-micro text-content-subtle shrink-0">
                edited{" "}
                {new Date(draft.updatedAt).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            )}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          className="text-micro font-medium text-content-muted hover:text-accent-subtle-text transition-colors duration-theme mt-1"
        >
          {expanded ? "Show fewer" : `Show all ${drafts.length} drafts`}
        </button>
      )}
    </section>
  );
}
