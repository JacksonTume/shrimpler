// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §7.2 — HttpAdapter. The single place to handle TV web-runtime CORS/cert quirks.
// Core performs no fetch directly; shells inject an implementation.

export interface HttpAdapter {
  get(url: string, opts?: HttpOpts): Promise<HttpResponse>;
  post(url: string, body: unknown, opts?: HttpOpts): Promise<HttpResponse>;
  /**
   * Stream a GET response body as decoded UTF-8 text chunks (§8.2). Lets a caller
   * parse a large document (e.g. an XMLTV EPG, often tens of MB and gzipped)
   * incrementally instead of buffering the whole thing in memory. The adapter
   * handles transport concerns transparently: gzip (both `Content-Encoding: gzip`
   * and a `.gz` file body) and text decoding. Rejects before the first chunk on a
   * non-ok response. Breaking out of the iteration aborts the underlying request.
   *
   * Optional: a shell without streaming support omits it, and callers fall back to
   * `get().text()`. Kept as an `AsyncIterable<string>` (a plain ES type) so no
   * web-stream types leak into the DOM-less core (ADR-0001).
   */
  getTextStream?(url: string, opts?: HttpOpts): AsyncIterable<string>;
}

export interface HttpOpts {
  headers?: Record<string, string>;
  /** After this, the request rejects with an error named "AbortError". */
  timeoutMs?: number;
  /**
   * Send a POST body as `application/x-www-form-urlencoded` instead of JSON.
   * The body is expected to be a `Record<string, string>` (or a pre-encoded
   * string). Some providers (e.g. debrid REST APIs) require form encoding.
   */
  form?: boolean;
}

export interface HttpResponse {
  status: number;
  ok: boolean;
  text(): Promise<string>;
  json<T>(): Promise<T>;
}
