// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  DRAFTS_SHOWN,
  DraftReviews,
  type DraftReview,
} from "../src/components/DraftReviews";

/** See the note in profile-views.test.tsx: vitest runs without globals here. */
afterEach(cleanup);

function drafts(count: number): DraftReview[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    slug: `alice/game-${i}`,
    updatedAt: "2026-12-01T00:00:00.000Z",
    game: { id: `g${i}`, slug: `game-${i}`, title: `Game ${i}` },
  }));
}

function renderDrafts(count: number) {
  render(
    <MemoryRouter>
      <DraftReviews drafts={drafts(count)} />
    </MemoryRouter>,
  );
}

describe("the drafts on your own profile", () => {
  it("shows the latest few, so twenty drafts do not push the reviews out of view", () => {
    renderDrafts(20);
    expect(screen.getAllByRole("listitem")).toHaveLength(DRAFTS_SHOWN);
    expect(screen.getByText("Game 0")).toBeTruthy();
  });

  it("shows the rest when asked, and folds them away again", () => {
    renderDrafts(20);
    fireEvent.click(screen.getByRole("button", { name: "Show all 20 drafts" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(DRAFTS_SHOWN);
  });

  it("offers no button when every draft already fits", () => {
    renderDrafts(DRAFTS_SHOWN);
    expect(screen.getAllByRole("listitem")).toHaveLength(DRAFTS_SHOWN);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
