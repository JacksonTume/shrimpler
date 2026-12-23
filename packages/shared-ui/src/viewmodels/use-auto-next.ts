// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0031 — whether the next episode starts by itself at the end of one. On
// until someone turns it off; stored on the device.

import { useStoredFlag } from "./use-stored-flag";

export interface UseAutoNextResult {
  autoNext: boolean;
  setAutoNext(on: boolean): void;
}

export function useAutoNext(): UseAutoNextResult {
  const [autoNext, setAutoNext] = useStoredFlag("settings:autoNext", true);
  return { autoNext, setAutoNext };
}
