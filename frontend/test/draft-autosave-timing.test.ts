import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Autosaver,
  outlivingPage,
  type AutosaveStatus,
} from "../src/lib/autosave";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const DELAY = 1000;

/** A save that resolves only when told, so overlap can be arranged. */
function manualSave() {
  const calls: { value: string; urgent: boolean }[] = [];
  const pending: { resolve: () => void; reject: (e: Error) => void }[] = [];
  const save = vi.fn(
    (value: string, urgent: boolean) =>
      new Promise<void>((resolve, reject) => {
        calls.push({ value, urgent });
        pending.push({ resolve, reject });
      }),
  );
  return { save, calls, pending };
}

function saver(save: (value: string, urgent: boolean) => Promise<void>) {
  const statuses: AutosaveStatus[] = [];
  const instance = new Autosaver<string>(
    save,
    DELAY,
    (s) => statuses.push(s),
    (e) => (e instanceof Error ? e.message : "?"),
  );
  return { instance, statuses };
}

describe("saving a draft as it is written", () => {
  it("waits for a pause, then saves only the latest text", async () => {
    const { save, calls, pending } = manualSave();
    const { instance } = saver(save);
    instance.schedule("a");
    await vi.advanceTimersByTimeAsync(DELAY / 2);
    instance.schedule("ab");
    await vi.advanceTimersByTimeAsync(DELAY / 2);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(DELAY / 2);
    expect(calls).toEqual([{ value: "ab", urgent: false }]);
    pending[0]?.resolve();
  });

  it("never runs two saves at once, so the one creating the draft finishes first", async () => {
    const { save, calls, pending } = manualSave();
    const { instance } = saver(save);
    instance.schedule("first");
    await vi.advanceTimersByTimeAsync(DELAY);
    instance.schedule("second");
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(calls.map((c) => c.value)).toEqual(["first"]);

    pending[0]?.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => c.value)).toEqual(["first", "second"]);
    pending[1]?.resolve();
  });

  it("does not save what is already stored", async () => {
    const save = vi.fn(() => Promise.resolve());
    const { instance } = saver(save);
    instance.baseline("loaded");
    instance.schedule("loaded");
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(save).not.toHaveBeenCalled();
  });

  it("saves at once, urgently, when flushed as the page goes", async () => {
    const save = vi.fn<(value: string, urgent: boolean) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const { instance } = saver(save);
    instance.schedule("closing");
    expect(await instance.flush(true)).toBe(true);
    expect(save).toHaveBeenCalledWith("closing", true);
  });

  it("keeps a failed save to try again, and says it is not stored", async () => {
    let fail = true;
    const save = vi.fn(() =>
      fail ? Promise.reject(new Error("offline")) : Promise.resolve(),
    );
    const { instance, statuses } = saver(save);
    instance.schedule("text");
    expect(await instance.flush()).toBe(false);
    expect(statuses.at(-1)).toEqual({ kind: "error", message: "offline" });

    fail = false;
    expect(await instance.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toEqual({ kind: "saved" });
  });

  it("says saved, not saving, when an edit made during a save is undone", async () => {
    const { save, pending } = manualSave();
    const { instance, statuses } = saver(save);
    instance.schedule("b");
    await vi.advanceTimersByTimeAsync(DELAY);
    instance.schedule("bc");
    instance.schedule("b");
    pending[0]?.resolve();
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(save).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toEqual({ kind: "saved" });
  });

  it("counts a failure as settled once the text is back to what is stored", async () => {
    let fail = false;
    const save = vi.fn(() =>
      fail ? Promise.reject(new Error("offline")) : Promise.resolve(),
    );
    const { instance, statuses } = saver(save);
    instance.schedule("a");
    await instance.flush();
    fail = true;
    instance.schedule("ab");
    expect(await instance.flush()).toBe(false);

    instance.schedule("a");
    expect(await instance.flush()).toBe(true);
    expect(statuses.at(-1)).toEqual({ kind: "saved" });
  });

  it("saves nothing once stopped for a publish, until resumed", async () => {
    const save = vi.fn(() => Promise.resolve());
    const { instance } = saver(save);
    instance.schedule("text");
    await instance.stop();
    await vi.advanceTimersByTimeAsync(DELAY);
    instance.schedule("more");
    await instance.flush();
    expect(save).not.toHaveBeenCalled();

    instance.resume();
    instance.schedule("after");
    await instance.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("a save sent as the page goes away", () => {
  it("asks the browser to finish it", () => {
    expect(outlivingPage({ content: "short" })).toEqual({
      context: { fetchOptions: { keepalive: true } },
    });
  });

  it("goes as an ordinary request when too big for keepalive", () => {
    // 20000 characters is the review limit; three bytes each in UTF-8.
    expect(outlivingPage({ content: "語".repeat(20000) })).toEqual({});
  });
});
