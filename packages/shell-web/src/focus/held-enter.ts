// SPDX-License-Identifier: AGPL-3.0-or-later

import type { KeyPressDetails } from "./engine";

/** True for the auto-repeats of a held Enter key; only the first press counts. */
export function isHeldEnter(details?: KeyPressDetails): boolean {
  return (details?.pressedKeys["enter"] ?? 1) > 1;
}
