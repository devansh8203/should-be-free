const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64(input) {
  const cleaned = String(input).replace(/[^A-Za-z0-9+/=]/g, '');
  const len = cleaned.length;
  if (len === 0) return new Uint8Array(0);
  let padding = 0;
  if (cleaned.endsWith('==')) padding = 2;
  else if (cleaned.endsWith('=')) padding = 1;
  const outLen = Math.floor((len * 3) / 4) - padding;
  const bytes = new Uint8Array(outLen);
  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const a = BASE64_CHARS.indexOf(cleaned[i]);
    const b = BASE64_CHARS.indexOf(cleaned[i + 1]);
    const c =
      cleaned[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(cleaned[i + 2]);
    const d =
      cleaned[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(cleaned[i + 3]);
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (outIdx < outLen) bytes[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) bytes[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) bytes[outIdx++] = triple & 0xff;
  }
  return bytes;
}

class BufferPolyfill extends Uint8Array {
  static from(value, encoding) {
    if (typeof value === 'string') {
      if (encoding === 'base64') {
        return new BufferPolyfill(decodeBase64(value));
      }
      if (typeof TextEncoder !== 'undefined') {
        return new BufferPolyfill(new TextEncoder().encode(value));
      }
      const arr = new BufferPolyfill(value.length);
      for (let i = 0; i < value.length; i++) {
        arr[i] = value.charCodeAt(i) & 0xff;
      }
      return arr;
    }
    if (value instanceof ArrayBuffer) {
      return new BufferPolyfill(new Uint8Array(value));
    }
    return new BufferPolyfill(value);
  }

  static alloc(size, fill = 0) {
    const buf = new BufferPolyfill(size);
    if (fill !== 0) buf.fill(fill);
    return buf;
  }

  static allocUnsafe(size) {
    return new BufferPolyfill(size);
  }

  static allocUnsafeSlow(size) {
    return new BufferPolyfill(size);
  }

  static isBuffer(obj) {
    return obj instanceof Uint8Array;
  }
}

export const Buffer = BufferPolyfill;
export const SlowBuffer = BufferPolyfill;
export default { Buffer: BufferPolyfill, SlowBuffer: BufferPolyfill };
