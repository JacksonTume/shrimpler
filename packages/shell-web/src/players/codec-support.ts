// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0023 — which formats this browser's <video> can play. Containers are left
// out on purpose: browsers under-report MKV, which Chromium often plays anyway.

import type { CanPlayCodec, MediaCodec } from "@shrimpler/core";

/** Any one of these types being supported counts as support for the codec. */
const MIME_TYPES: Record<MediaCodec, readonly string[]> = {
  h264: ['video/mp4; codecs="avc1.640028"'],
  hevc: [
    'video/mp4; codecs="hvc1.1.6.L120.B0"',
    'video/mp4; codecs="hev1.1.6.L120.B0"',
  ],
  av1: ['video/mp4; codecs="av01.0.08M.08"'],
  aac: ['audio/mp4; codecs="mp4a.40.2"'],
  mp3: ["audio/mpeg"],
  opus: ['audio/webm; codecs="opus"', 'audio/mp4; codecs="opus"'],
  flac: ["audio/flac", 'audio/mp4; codecs="flac"'],
  ac3: ['audio/mp4; codecs="ac-3"'],
  eac3: ['audio/mp4; codecs="ec-3"'],
  dts: ['audio/mp4; codecs="dtsc"'],
  truehd: ['audio/mp4; codecs="mlpa"'],
};

export function createCodecSupport(
  video: Pick<HTMLVideoElement, "canPlayType"> = document.createElement(
    "video",
  ),
): CanPlayCodec {
  const known = new Map<MediaCodec, boolean>();
  return (codec) => {
    let supported = known.get(codec);
    if (supported === undefined) {
      supported = MIME_TYPES[codec].some(
        (type) => video.canPlayType(type) !== "",
      );
      known.set(codec, supported);
    }
    return supported;
  };
}
