import { Link } from "react-router-dom";
import { reviewPath } from "../lib/links";

export interface DraftReview {
  id: string;
  slug?: string | null;
  updatedAt?: string | null;
  game?: { id: string; slug?: string | null; title: string } | null;
}

/** Your own drafts, on your own profile; nobody else is ever sent them. */
export function DraftReviews({ drafts }: { drafts: DraftReview[] }) {
  if (drafts.length === 0) return null;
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
        {drafts.map((draft) => (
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
    </section>
  );
}
