// SPDX-License-Identifier: AGPL-3.0-or-later
// How the picture is shown: in a small window over other apps
// (picture-in-picture), and cropped to fill the screen instead of having bars.

import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";
import { leaveFullscreen } from "../fullscreen";
import { readCrop, writeCrop } from "./player-prefs";

/** The share of the picture that cropping leaves. Above the first there are no
 *  bars to speak of; below the second (a film on an upright phone) too little of
 *  it is left. */
const MAX_CROP_SHARE = 0.98;
const MIN_CROP_SHARE = 0.5;

/** Media events don't bubble, but the container does see them being captured. */
const PICTURE_EVENTS = [
  "loadstart",
  "loadedmetadata",
  "resize",
  "enterpictureinpicture",
  "leavepictureinpicture",
];

export interface Picture {
  /** This browser can, and there is a picture. */
  canPip: boolean;
  isPip: boolean;
  togglePip(): void;
  /** The picture leaves bars that are worth filling by cropping it. */
  canCrop: boolean;
  /** Remembered, also while there is nothing to crop. */
  crop: boolean;
  /** Returns whether it is now cropped. */
  toggleCrop(): boolean;
}

/** `containerRef` is what the player puts its <video> in. */
export function usePicture(
  containerRef: RefObject<HTMLElement | null>,
): Picture {
  const [canPip, setCanPip] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [canCrop, setCanCrop] = useState(false);
  const [crop, setCrop] = useState(readCrop);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return undefined;
    const update = (): void => {
      const video = container.querySelector("video");
      const { videoWidth = 0, videoHeight = 0 } = video ?? {};
      const hasPicture = videoWidth > 0 && videoHeight > 0;
      setCanPip(
        hasPicture &&
          document.pictureInPictureEnabled === true &&
          typeof video?.requestPictureInPicture === "function",
      );
      setIsPip(video !== null && document.pictureInPictureElement === video);
      // The player always fills the window.
      const shape = videoWidth / videoHeight;
      const room = window.innerWidth / window.innerHeight;
      const share = Math.min(shape / room, room / shape);
      setCanCrop(
        hasPicture && share < MAX_CROP_SHARE && share > MIN_CROP_SHARE,
      );
    };
    update();
    for (const name of PICTURE_EVENTS) {
      container.addEventListener(name, update, true);
    }
    window.addEventListener("resize", update);
    return () => {
      for (const name of PICTURE_EVENTS) {
        container.removeEventListener(name, update, true);
      }
      window.removeEventListener("resize", update);
    };
  }, [containerRef]);

  const togglePip = useCallback(() => {
    if (!canPip) return;
    if (document.pictureInPictureElement != null) {
      void document.exitPictureInPicture().catch(() => {});
      return;
    }
    // Full screen would show nothing but a note that the video is elsewhere.
    void containerRef.current
      ?.querySelector("video")
      ?.requestPictureInPicture()
      .then(leaveFullscreen, () => {});
  }, [canPip, containerRef]);

  const toggleCrop = useCallback(() => {
    setCrop(!crop);
    writeCrop(!crop);
    return !crop;
  }, [crop]);

  return { canPip, isPip, togglePip, canCrop, crop, toggleCrop };
}
