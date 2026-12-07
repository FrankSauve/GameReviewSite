import { describe, expect, it } from "vitest";
import { missingToPublish } from "../src/lib/reviewDrafts";

describe("what a draft still needs to publish", () => {
  it("is nothing once it has a score, a year and hours", () => {
    expect(
      missingToPublish({ rating: 8, yearPlayed: 2026, hoursPlayed: 12 }),
    ).toBeNull();
  });

  it("names one missing field on its own", () => {
    expect(
      missingToPublish({ rating: null, yearPlayed: 2026, hoursPlayed: 12 }),
    ).toBe("a score");
  });

  it("joins several with a final and", () => {
    expect(
      missingToPublish({ rating: null, yearPlayed: null, hoursPlayed: null }),
    ).toBe("a score, the year played and hours played");
  });
});
