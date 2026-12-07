import { useId } from "react";
import {
  RATING_MAX,
  RATING_MIN,
  RATING_STEP,
  formatRating,
  ratingColor,
} from "../lib/rating";

interface RatingInputProps {
  /** Null is unscored, which only a draft may be. */
  value: number | null;
  onChange: (rating: number) => void;
  /** Offered only where unscored is allowed; omit it and there is no way back. */
  onClear?: (() => void) | undefined;
  /** `sm` is the inline edit form on a review card, `md` the write form. */
  size?: "sm" | "md";
}

/** Where the thumb rests while unscored. */
const UNSCORED_AT = (RATING_MIN + RATING_MAX) / 2;

/**
 * A range input rather than a row of buttons: `step` makes an off-scale value
 * unrepresentable rather than merely validated, and the keyboard handling comes
 * for free.
 */
export function RatingInput({
  value,
  onChange,
  onClear,
  size = "md",
}: RatingInputProps) {
  const id = useId();
  const readout = size === "md" ? "text-display" : "text-title";

  return (
    <div className="flex items-center gap-4">
      <div className="flex-1">
        <input
          id={id}
          type="range"
          min={RATING_MIN}
          max={RATING_MAX}
          step={RATING_STEP}
          value={value ?? UNSCORED_AT}
          onChange={(e) => onChange(Number(e.target.value))}
          // A click on the resting thumb changes nothing, so no change event
          // would score it.
          onPointerUp={(e) => {
            if (value === null) onChange(Number(e.currentTarget.value));
          }}
          className={`w-full accent-warning-text cursor-pointer ${value === null ? "opacity-40" : ""}`}
          aria-label="Score out of 10"
          aria-valuetext={
            value === null
              ? "Not scored yet"
              : `${formatRating(value)} out of ${RATING_MAX}`
          }
        />
        <div className="flex justify-between text-meta text-content-subtle mt-0.5 select-none">
          <span>{RATING_MIN}</span>
          <span>{RATING_MAX}</span>
        </div>
      </div>

      <div className="flex flex-col items-end shrink-0 w-20">
        <div className="flex items-baseline gap-1">
          <span
            className={`${readout} font-numeric font-extrabold ${value === null ? "text-content-subtle" : ratingColor(value)}`}
          >
            {value === null ? "–" : formatRating(value)}
          </span>
          <span className="text-meta text-content-subtle">/ {RATING_MAX}</span>
        </div>
        {onClear && value !== null && (
          <button
            type="button"
            onClick={onClear}
            className="text-micro text-content-subtle hover:text-content-body transition-colors duration-theme"
          >
            No score yet
          </button>
        )}
      </div>
    </div>
  );
}
