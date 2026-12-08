// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { MockLink } from "@apollo/client/testing";
import { MockedProvider } from "@apollo/client/testing/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AddReviewForm } from "../src/components/AddReviewForm";
import { ReviewDetailPage } from "../src/pages/ReviewDetailPage";
import {
  CREATE_REVIEW,
  GET_ME,
  PUBLISH_REVIEW,
} from "../src/graphql/mutations";
import { GET_DRAFT_REVIEWS, GET_REVIEW } from "../src/graphql/queries";
import { AuthProvider } from "../src/contexts/AuthContext";
import { DEFAULT_PLATFORM } from "../src/lib/platforms";

/** See the note in profile-views.test.tsx: vitest runs without globals here. */
afterEach(cleanup);

const ME = {
  __typename: "User",
  id: "u1",
  slug: "alice",
  username: "alice",
  avatarColor: null,
  theme: null,
  palette: null,
  email: "alice@example.com",
};

const meMock = { request: { query: GET_ME }, result: { data: { me: ME } } };

const draftsMock = {
  request: { query: GET_DRAFT_REVIEWS },
  result: { data: { draftReviews: [] } },
};

function draftMock(input: Record<string, unknown>) {
  const created = vi.fn(() => ({
    data: {
      createReview: {
        __typename: "Review",
        id: "r1",
        slug: "alice/hades",
        rating: input["rating"],
        content: input["content"],
        yearPlayed: input["yearPlayed"],
        hoursPlayed: input["hoursPlayed"],
        platform: DEFAULT_PLATFORM,
        genre: null,
        secondaryGenres: [],
        createdAt: "2026-01-01T00:00:00.000Z",
        user: { ...ME },
        comments: [],
        game: { __typename: "Game", id: "g1", slug: "hades" },
      },
    },
  }));
  const mock = {
    request: {
      query: CREATE_REVIEW,
      variables: {
        input: {
          gameId: "g1",
          content: "Halfway through.",
          yearPlayed: new Date().getFullYear(),
          platform: DEFAULT_PLATFORM,
          genre: null,
          secondaryGenres: [],
          published: false,
          ...input,
        },
      },
    },
    result: created,
  };
  return { mock, created };
}

async function renderForm(mocks: readonly MockLink.MockedResponse[]) {
  render(
    <MockedProvider mocks={[meMock, ...mocks]}>
      <AuthProvider>
        <AddReviewForm target={{ gameId: "g1" }} />
      </AuthProvider>
    </MockedProvider>,
  );
  await waitFor(() => expect(screen.getByLabelText("Platform")).toBeTruthy());
  fireEvent.change(screen.getByPlaceholderText(/Share your thoughts/), {
    target: { value: "Halfway through." },
  });
}

describe("saving a review as a draft", () => {
  it("needs only the text, where publishing needs the hours too", async () => {
    const { mock, created } = draftMock({ rating: 8, hoursPlayed: null });
    await renderForm([mock, draftsMock]);

    const publish = screen.getByRole("button", { name: "Submit Review" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(created).toHaveBeenCalled());
  });

  it("can leave the score out", async () => {
    const { mock, created } = draftMock({ rating: null, hoursPlayed: 3 });
    await renderForm([mock, draftsMock]);
    fireEvent.change(screen.getByLabelText("Hours played"), {
      target: { value: "3" },
    });

    fireEvent.click(screen.getByRole("button", { name: "No score yet" }));
    expect(
      screen.getByLabelText("Score out of 10").getAttribute("aria-valuetext"),
    ).toBe("Not scored yet");
    // Unscored, it can be saved but not published.
    const publish = screen.getByRole("button", { name: "Submit Review" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(created).toHaveBeenCalled());
  });
});

function reviewMock(fields: Record<string, unknown>) {
  return {
    request: { query: GET_REVIEW, variables: { id: "alice/hades" } },
    result: {
      data: {
        review: {
          __typename: "Review",
          id: "r1",
          slug: "alice/hades",
          rating: null,
          content: "Halfway through.",
          yearPlayed: 2026,
          hoursPlayed: null,
          platform: null,
          genre: null,
          secondaryGenres: [],
          publishedAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          user: { ...ME },
          game: {
            __typename: "Game",
            id: "g1",
            slug: "hades",
            title: "Hades",
            reviewCount: 0,
            coverUrl: null,
            posterUrl: null,
            bannerUrl: null,
            releaseYear: 2020,
            genres: [],
            communityGenres: [],
            communitySecondaryGenres: [],
          },
          reactions: [],
          comments: [],
          ...fields,
        },
      },
    },
  };
}

function renderPage(mocks: readonly MockLink.MockedResponse[]) {
  render(
    <MockedProvider mocks={[meMock, ...mocks]}>
      <AuthProvider>
        <MemoryRouter initialEntries={["/reviews/alice/hades"]}>
          <Routes>
            <Route path="/reviews/*" element={<ReviewDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </MockedProvider>,
  );
}

describe("a draft's own page", () => {
  it("says it is a draft and takes no comments", async () => {
    renderPage([reviewMock({})]);
    await screen.findByText(/Only you can see this/);
    expect(screen.queryByPlaceholderText("Add a comment…")).toBeNull();
    expect(screen.getByText("No score yet")).toBeTruthy();
  });

  it("says what publishing still needs, and will not publish without it", async () => {
    renderPage([reviewMock({})]);
    const publish = await screen.findByRole("button", { name: "Publish" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText("Add a score and hours played to publish."),
    ).toBeTruthy();
  });

  it("publishes once it is complete", async () => {
    const published = vi.fn(() => ({
      data: {
        publishReview: {
          __typename: "Review",
          id: "r1",
          publishedAt: "2026-02-01T00:00:00.000Z",
        },
      },
    }));
    renderPage([
      reviewMock({ rating: 9, hoursPlayed: 30 }),
      {
        request: { query: PUBLISH_REVIEW, variables: { id: "r1" } },
        result: published,
      },
      reviewMock({
        rating: 9,
        hoursPlayed: 30,
        publishedAt: "2026-02-01T00:00:00.000Z",
      }),
      draftsMock,
    ]);
    fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
    await waitFor(() => expect(published).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText(/Only you can see this/)).toBeNull(),
    );
    expect(screen.getByPlaceholderText("Add a comment…")).toBeTruthy();
  });
});
