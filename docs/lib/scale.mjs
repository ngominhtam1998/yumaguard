/**
 * YumaGuard — Pure-JS Zero-Dependency Substrate Hashers & SCALE Decoders
 * Runs identically in Node.js >=20 and modern browsers (no Buffer/node:crypto dependency).
 */

const TEXT_ENCODER = new TextEncoder();
const MASK64 = 0xffffffffffffffffn;

// xxHash64 primes
const XX_P1 = 11400714785074694791n;
const XX_P2 = 14029467366897019727n;
const XX_P3 = 1609587929392839161n;
const XX_P4 = 9650029242287828579n;
const XX_P5 = 2870177450012600261n;

// BLAKE2b IV (RFC 7693)
const BLAKE2B_IV = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];

const BLAKE2B_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

const u64 = (x) => x & MASK64;
const rotl64 = (x, r) => u64((x << BigInt(r)) | (x >> BigInt(64 - r)));
const rotr64 = (x, r) => u64((x >> BigInt(r)) | (x << BigInt(64 - r)));

export function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof input === 'string') return TEXT_ENCODER.encode(input);
  throw new TypeError('Expected Uint8Array or string');
}

export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex) {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error(`Invalid hex length: ${hex}`);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function concatBytes(...arrays) {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function readU64LE(bytes, offset) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) {
    v = (v << 8n) | BigInt(bytes[offset + i]);
  }
  return v;
}

function readU32LE(bytes, offset) {
  return (
    BigInt(bytes[offset]) |
    (BigInt(bytes[offset + 1]) << 8n) |
    (BigInt(bytes[offset + 2]) << 16n) |
    (BigInt(bytes[offset + 3]) << 24n)
  );
}

function writeU64LE(val) {
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    out[i] = Number((val >> BigInt(i * 8)) & 0xffn);
  }
  return out;
}

export function encodeU16LE(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) {
    throw new RangeError(`u16 out of range: ${n}`);
  }
  return new Uint8Array([n & 0xff, (n >> 8) & 0xff]);
}

function xxRound(acc, inp) {
  acc = u64(acc + u64(inp * XX_P2));
  acc = rotl64(acc, 31);
  return u64(acc * XX_P1);
}

function xxMergeRound(acc, val) {
  acc ^= xxRound(0n, val);
  return u64(u64(acc * XX_P1) + XX_P4);
}

/**
 * Pure-JS xxHash64 returning 8 little-endian bytes.
 */
export function xxhash64(input, seed = 0n) {
  const b = toBytes(input);
  const len = b.length;
  let p = 0;
  let h64;

  if (len >= 32) {
    let v1 = u64(seed + XX_P1 + XX_P2);
    let v2 = u64(seed + XX_P2);
    let v3 = u64(seed);
    let v4 = u64(seed - XX_P1);
    while (p <= len - 32) {
      v1 = xxRound(v1, readU64LE(b, p)); p += 8;
      v2 = xxRound(v2, readU64LE(b, p)); p += 8;
      v3 = xxRound(v3, readU64LE(b, p)); p += 8;
      v4 = xxRound(v4, readU64LE(b, p)); p += 8;
    }
    h64 = u64(rotl64(v1, 1) + rotl64(v2, 7) + rotl64(v3, 12) + rotl64(v4, 18));
    h64 = xxMergeRound(h64, v1);
    h64 = xxMergeRound(h64, v2);
    h64 = xxMergeRound(h64, v3);
    h64 = xxMergeRound(h64, v4);
  } else {
    h64 = u64(seed + XX_P5);
  }

  h64 = u64(h64 + BigInt(len));

  while (p + 8 <= len) {
    h64 ^= xxRound(0n, readU64LE(b, p));
    h64 = u64(u64(rotl64(h64, 27) * XX_P1) + XX_P4);
    p += 8;
  }

  if (p + 4 <= len) {
    h64 ^= u64(readU32LE(b, p) * XX_P1);
    h64 = u64(u64(rotl64(h64, 23) * XX_P2) + XX_P3);
    p += 4;
  }

  while (p < len) {
    h64 ^= u64(BigInt(b[p]) * XX_P5);
    h64 = u64(rotl64(h64, 11) * XX_P1);
    p += 1;
  }

  h64 ^= h64 >> 33n;
  h64 = u64(h64 * XX_P2);
  h64 ^= h64 >> 29n;
  h64 = u64(h64 * XX_P3);
  h64 ^= h64 >> 32n;

  return writeU64LE(h64);
}

/**
 * Substrate twox128: xxHash64(seed=0) || xxHash64(seed=1) -> 16 bytes (32 hex chars).
 */
export function twox128(input) {
  return bytesToHex(concatBytes(xxhash64(input, 0n), xxhash64(input, 1n)));
}

/**
 * Substrate Twox64Concat: xxHash64(bytes, 0) || bytes.
 */
export function twox64Concat(bytes) {
  const b = toBytes(bytes);
  return bytesToHex(concatBytes(xxhash64(b, 0n), b));
}

function blake2bG(v, a, b, c, d, x, y) {
  v[a] = u64(v[a] + v[b] + x);
  v[d] = rotr64(v[d] ^ v[a], 32);
  v[c] = u64(v[c] + v[d]);
  v[b] = rotr64(v[b] ^ v[c], 24);
  v[a] = u64(v[a] + v[b] + y);
  v[d] = rotr64(v[d] ^ v[a], 16);
  v[c] = u64(v[c] + v[d]);
  v[b] = rotr64(v[b] ^ v[c], 63);
}

function blake2bCompress(h, block, tLow, tHigh, isLast) {
  const v = new Array(16);
  const m = new Array(16);
  for (let i = 0; i < 8; i++) {
    v[i] = h[i];
    v[i + 8] = BLAKE2B_IV[i];
  }
  v[12] ^= tLow;
  v[13] ^= tHigh;
  if (isLast) v[14] ^= MASK64;

  for (let i = 0; i < 16; i++) {
    m[i] = readU64LE(block, i * 8);
  }

  for (let r = 0; r < 12; r++) {
    const s = BLAKE2B_SIGMA[r % 10];
    blake2bG(v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
    blake2bG(v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
    blake2bG(v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
    blake2bG(v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
    blake2bG(v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
    blake2bG(v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
    blake2bG(v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
    blake2bG(v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
  }

  for (let i = 0; i < 8; i++) {
    h[i] ^= v[i] ^ v[i + 8];
  }
}

/**
 * Pure-JS RFC 7693 BLAKE2b (unkeyed), default 16-byte (128-bit) digest.
 */
export function blake2b(input, outLen = 16) {
  const data = toBytes(input);
  const h = BLAKE2B_IV.slice();
  h[0] ^= 0x01010000n ^ BigInt(outLen);

  let offset = 0;
  let bytesCompressed = 0n;
  const block = new Uint8Array(128);

  if (data.length === 0) {
    blake2bCompress(h, block, 0n, 0n, true);
  } else {
    while (offset + 128 < data.length) {
      block.set(data.subarray(offset, offset + 128));
      offset += 128;
      bytesCompressed += 128n;
      blake2bCompress(h, block, bytesCompressed & MASK64, bytesCompressed >> 64n, false);
    }
    block.fill(0);
    const rem = data.subarray(offset);
    block.set(rem);
    bytesCompressed += BigInt(rem.length);
    blake2bCompress(h, block, bytesCompressed & MASK64, bytesCompressed >> 64n, true);
  }

  const full = new Uint8Array(64);
  for (let i = 0; i < 8; i++) {
    full.set(writeU64LE(h[i]), i * 8);
  }
  return full.subarray(0, outLen);
}

/**
 * Substrate Blake2_128Concat: blake2b_128(bytes) || bytes.
 */
export function blake2_128Concat(bytes) {
  const b = toBytes(bytes);
  return bytesToHex(concatBytes(blake2b(b, 16), b));
}

/**
 * Build a Substrate StorageValue key: 0x + twox128(pallet) + twox128(item).
 */
export function storageKey(pallet, item) {
  return `0x${twox128(pallet)}${twox128(item)}`;
}

/**
 * Build a Substrate StorageMap key keyed by u16 (e.g. Bittensor NetUid).
 */
export function storageMapKeyU16(pallet, item, netuid, hasher = 'Identity') {
  const prefix = `${twox128(pallet)}${twox128(item)}`;
  const keyBytes = encodeU16LE(netuid);
  if (hasher === 'Identity') return `0x${prefix}${bytesToHex(keyBytes)}`;
  if (hasher === 'Twox64Concat') return `0x${prefix}${twox64Concat(keyBytes)}`;
  if (hasher === 'Blake2_128Concat') return `0x${prefix}${blake2_128Concat(keyBytes)}`;
  throw new Error(`Unsupported Substrate hasher: ${hasher}`);
}

export function decodeUnsignedLE(hex) {
  if (!hex || hex === '0x') return null;
  const b = hexToBytes(hex);
  let v = 0n;
  for (let i = b.length - 1; i >= 0; i--) {
    v = (v << 8n) | BigInt(b[i]);
  }
  return v;
}

export function decodeU16LE(hex) {
  const v = decodeUnsignedLE(hex);
  return v === null ? null : Number(v);
}

export function decodeU32LE(hex) {
  const v = decodeUnsignedLE(hex);
  return v === null ? null : Number(v);
}

export function decodeU64LE(hex) {
  return decodeUnsignedLE(hex);
}

export function decodeBool(hex) {
  if (!hex || hex === '0x') return null;
  return hexToBytes(hex)[0] !== 0;
}

export function decodeU16Tuple(hex) {
  if (!hex || hex === '0x') return null;
  const b = hexToBytes(hex);
  if (b.length < 4) return null;
  return [b[0] | (b[1] << 8), b[2] | (b[3] << 8)];
}

export function decodeHexInt(hex) {
  if (typeof hex !== 'string') return null;
  return parseInt(hex, 16);
}

/**
 * Lossless RAO (1e-9 TAO) BigInt to decimal TAO string.
 */
export function raoToTao(rao, decimals = 4) {
  if (rao === null || rao === undefined) return null;
  const bi = typeof rao === 'bigint' ? rao : BigInt(rao);
  const scale = 1_000_000_000n;
  const whole = bi / scale;
  const frac = (bi % scale).toString().padStart(9, '0').slice(0, decimals);
  return `${whole.toString()}.${frac}`;
}

export function raoToTaoNumber(rao) {
  if (rao === null || rao === undefined) return null;
  const bi = typeof rao === 'bigint' ? rao : BigInt(rao);
  return Number(bi) / 1e9;
}
