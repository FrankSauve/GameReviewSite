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
  UPDATE_REVIEW,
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

describe("a review being written saves itself as a draft", () => {
  it("creates the draft once the writing pauses, with only the text needed", async () => {
    const { mock, created } = draftMock({ rating: 8, hoursPlayed: null });
    await renderForm([mock]);

    const publish = screen.getByRole("button", { name: "Submit Review" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(created).toHaveBeenCalled(), { timeout: 4000 });
    await screen.findByText(/Draft saved/);
  });

  it("can leave the score out", async () => {
    const { mock, created } = draftMock({ rating: null, hoursPlayed: 3 });
    await renderForm([mock]);
    fireEvent.change(screen.getByLabelText("Hours played"), {
      target: { value: "3" },
    });

    fireEvent.click(screen.getByRole("button", { name: "No score yet" }));
    expect(
      screen.getByLabelText("Score out of 10").getAttribute("aria-valuetext"),
    ).toBe("Not scored yet");
    // Unscored, it saves but cannot be published.
    const publish = screen.getByRole("button", { name: "Submit Review" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(created).toHaveBeenCalled(), { timeout: 4000 });
  });

  it("publishes the draft it saved rather than writing a second review", async () => {
    const { mock, created } = draftMock({ rating: 8, hoursPlayed: null });
    const updated = vi.fn(() => ({
      data: {
        updateReview: {
          __typename: "Review",
          id: "r1",
          rating: 8,
          content: "Halfway through.",
          yearPlayed: new Date().getFullYear(),
          hoursPlayed: 12,
          platform: DEFAULT_PLATFORM,
          genre: null,
          secondaryGenres: [],
        },
      },
    }));
    const published = vi.fn(() => ({
      data: {
        publishReview: {
          __typename: "Review",
          id: "r1",
          publishedAt: "2026-02-01T00:00:00.000Z",
        },
      },
    }));
    const onSuccess = vi.fn();
    render(
      <MockedProvider
        mocks={[
          meMock,
          mock,
          {
            request: {
              query: UPDATE_REVIEW,
              variables: {
                id: "r1",
                input: {
                  rating: 8,
                  content: "Halfway through.",
                  yearPlayed: new Date().getFullYear(),
                  hoursPlayed: 12,
                  platform: DEFAULT_PLATFORM,
                  genre: null,
                  secondaryGenres: [],
                },
              },
            },
            result: updated,
          },
          {
            request: { query: PUBLISH_REVIEW, variables: { id: "r1" } },
            result: published,
          },
        ]}
      >
        <AuthProvider>
          <AddReviewForm target={{ gameId: "g1" }} onSuccess={onSuccess} />
        </AuthProvider>
      </MockedProvider>,
    );
    await waitFor(() => expect(screen.getByLabelText("Platform")).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(/Share your thoughts/), {
      target: { value: "Halfway through." },
    });
    await waitFor(() => expect(created).toHaveBeenCalled(), { timeout: 4000 });

    fireEvent.change(screen.getByLabelText("Hours played"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit Review" }));
    await waitFor(() => expect(published).toHaveBeenCalled());
    expect(created).toHaveBeenCalledTimes(1);
    expect(updated).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ id: "g1" }),
    );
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

  it("saves itself while being edited, with no Cancel to lose it to", async () => {
    const updated = vi.fn(() => ({
      data: {
        updateReview: {
          __typename: "Review",
          id: "r1",
          rating: null,
          content: "Nearly done.",
          yearPlayed: 2026,
          hoursPlayed: null,
          platform: null,
          genre: null,
          secondaryGenres: [],
        },
      },
    }));
    renderPage([
      reviewMock({}),
      {
        request: {
          query: UPDATE_REVIEW,
          variables: {
            id: "r1",
            input: {
              rating: null,
              content: "Nearly done.",
              yearPlayed: 2026,
              hoursPlayed: null,
              platform: null,
              genre: null,
              secondaryGenres: [],
            },
          },
        },
        result: updated,
      },
    ]);
    fireEvent.click(await screen.findByRole("button", { name: /Edit/ }));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Update your review…"), {
      target: { value: "Nearly done." },
    });
    await waitFor(() => expect(updated).toHaveBeenCalled(), { timeout: 4000 });
    await screen.findByText("Saved");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await screen.findByText("Nearly done.");
    expect(updated).toHaveBeenCalledTimes(1);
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
