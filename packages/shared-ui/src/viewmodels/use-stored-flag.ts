// SPDX-License-Identifier: AGPL-3.0-or-later
// An on/off setting stored on the device, applied at once.

import { useCallback, useEffect, useRef, useState } from "react";
import { useCore } from "../context/core-context";

export function useStoredFlag(
  key: string,
  fallback: boolean,
): [value: boolean, set: (value: boolean) => void] {
  const storage = useCore().adapters.storage;
  const [value, setState] = useState(fallback);
  const hasChosen = useRef(false);

  useEffect(() => {
    let ignore = false;
    storage
      .get<unknown>(key)
      .then((stored) => {
        if (ignore || hasChosen.current) return;
        setState(typeof stored === "boolean" ? stored : fallback);
      })
      .catch(() => undefined); // unreadable counts as not set
    return () => {
      ignore = true;
    };
  }, [storage, key, fallback]);

  const set = useCallback(
    (next: boolean) => {
      hasChosen.current = true;
      setState(next);
      // Not stored (e.g. storage is full): show what is.
      storage.set(key, next).catch(() => setState(!next));
    },
    [storage, key],
  );

  return [value, set];
}
