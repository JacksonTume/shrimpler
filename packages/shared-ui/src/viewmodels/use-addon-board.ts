// SPDX-License-Identifier: AGPL-3.0-or-later
// §6.1, ADR-0019 — view-model for the home board: one row per board catalog of
// the user's enabled addons (core.discovery.loadBoard). Rows that fail or come
// back empty are dropped by core, so a broken addon never blanks the home
// screen. Reloads when the core is rebuilt (e.g. after adding an addon). Plain
// React state (ADR-0011); errors surface as a label (ADR-0007).

import { useEffect, useState } from "react";
import type { AddonCatalogRow } from "@shrimpler/core";
import { labels } from "../labels/index";
import { useCore } from "../context/core-context";

export interface UseAddonBoardResult {
  rows: readonly AddonCatalogRow[];
  isLoading: boolean;
  error: string | null;
}

export function useAddonBoard(): UseAddonBoardResult {
  const discovery = useCore().discovery;
  const [rows, setRows] = useState<readonly AddonCatalogRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    setIsLoading(true);
    setError(null);
    discovery
      .loadBoard()
      .then((loaded) => {
        if (!ignore) setRows(loaded);
      })
      .catch(() => {
        if (!ignore) setError(labels.browseError);
      })
      .finally(() => {
        if (!ignore) setIsLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [discovery]);

  return { rows, isLoading, error };
}
