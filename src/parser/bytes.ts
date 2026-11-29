/**
 * The one place a caller's `Uint8Array` becomes the Node.js `Buffer` the decoders read. The public
 * signatures take `string | Uint8Array`, since `Buffer` is a Node.js type; a `Buffer` passes
 * through unchanged, and any other `Uint8Array` is viewed without a copy.
 */

import { Buffer } from "node:buffer";

/**
 * A `Buffer` over the same bytes: the value itself when it already is one, else a view of its
 * memory, so nothing is copied.
 *
 * @example
 * ```ts
 * asBuffer(new Uint8Array([0x4d, 0x53, 0x48])).toString("latin1"); // "MSH"
 * ```
 *
 * @internal
 */
export function asBuffer(bytes: Uint8Array): Buffer {
  return Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
