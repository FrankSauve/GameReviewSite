import { useEffect, useRef, useState } from "react";
import { Autosaver, type AutosaveStatus, type Save } from "../lib/autosave";
import { errorMessage } from "../lib/errorMessage";

export const AUTOSAVE_DELAY_MS = 1500;

export interface Autosave {
  status: AutosaveStatus;
  /** Saves what is waiting now; true once all of it is stored. */
  flush: () => Promise<boolean>;
  /** Pauses autosaving, as publishing does, and waits out a save in flight. */
  stop: () => Promise<void>;
  /** After a publish that failed, so the edits that fix it are kept too. */
  resume: () => void;
}

/**
 * Saves `value` a moment after it stops changing, again when the component
 * unmounts, and as the page is hidden, which is the last chance a closing tab
 * or a backgrounded phone gives. A null value is one not worth saving yet.
 * Whatever `value` is when `enabled` turns on is taken as already saved.
 */
export function useAutosave<T>(
  value: T | null,
  save: Save<T>,
  enabled: boolean,
): Autosave {
  const [status, setStatus] = useState<AutosaveStatus>({ kind: "idle" });
  const [saver] = useState(
    () =>
      new Autosaver<T>(save, AUTOSAVE_DELAY_MS, setStatus, (err) =>
        err instanceof Error ? errorMessage(err) : "Could not save.",
      ),
  );

  const valueRef = useRef(value);
  // Declared first, so the effects below see this render's values.
  useEffect(() => {
    saver.setSave(save);
    valueRef.current = value;
  });

  const key = JSON.stringify(value);
  const wasEnabled = useRef(false);
  useEffect(() => {
    if (!enabled) {
      wasEnabled.current = false;
      return;
    }
    const current = valueRef.current;
    if (!wasEnabled.current) {
      wasEnabled.current = true;
      if (current !== null) saver.baseline(current);
      return;
    }
    if (current !== null) saver.schedule(current);
  }, [key, enabled, saver]);

  useEffect(() => {
    const onHide = () => void saver.flush(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void saver.flush(true);
    };
  }, [saver]);

  return {
    status,
    flush: () => saver.flush(),
    stop: () => saver.stop(),
    resume: () => saver.resume(),
  };
}
