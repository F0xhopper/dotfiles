// What an image file is, without drawing it: its kind, size, whether it is blank,
// and whether it needs a backing tile to stay visible. Pure: no Herdr imports, so
// `node --test` runs it. Everything takes the file's bytes as a Uint8Array.

const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const be16 = (b, o) => (b[o] << 8) | b[o + 1];
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

// Bytes as text, one character per byte. Enough for SVG markup, whose syntax is ASCII.
export function text(bytes, limit = 262144) {
  let out = "";
  const end = Math.min(bytes.length, limit);
  for (let i = 0; i < end; i += 8192) out += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 8192)));
  return out;
}

// ---- SHA-1, as git names a file's contents -------------------------------------

export function sha1(bytes) {
  const size = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(size);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(size - 8, Math.floor((bytes.length * 8) / 2 ** 32));
  view.setUint32(size - 4, (bytes.length * 8) >>> 0);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  for (let block = 0; block < size; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const next = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = next;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
  }
  return h.map((word) => (word >>> 0).toString(16).padStart(8, "0")).join("");
}

// The id `git hash-object` gives these bytes. Stock icons are listed by it.
export function blobId(bytes) {
  const head = `blob ${bytes.length}\0`;
  const all = new Uint8Array(head.length + bytes.length);
  for (let i = 0; i < head.length; i++) all[i] = head.charCodeAt(i);
  all.set(bytes, head.length);
  return sha1(all);
}

// ---- inflate (zlib), enough to read a PNG's pixels ------------------------------

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// A canonical Huffman table: how many codes of each length, and the symbols in code order.
function table(lengths) {
  const count = new Uint16Array(16);
  for (const length of lengths) count[length]++;
  count[0] = 0;
  const start = new Uint16Array(16);
  for (let i = 1; i < 16; i++) start[i] = start[i - 1] + count[i - 1];
  const symbol = new Uint16Array(lengths.length);
  lengths.forEach((length, s) => {
    if (length) symbol[start[length]++] = s;
  });
  return { count, symbol };
}

let FIXED = null;
function fixedTables() {
  if (!FIXED) {
    const lit = new Uint8Array(288);
    lit.fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
    FIXED = [table(lit), table(new Uint8Array(30).fill(5))];
  }
  return FIXED;
}

// src: a zlib stream (two header bytes, then deflate). limit: the most bytes it may produce.
export function inflate(src, limit = 1 << 22) {
  let pos = 2;
  let hold = 0;
  let held = 0;
  let out = new Uint8Array(Math.min(limit, Math.max(1024, src.length * 4)));
  let n = 0;

  const bits = (want) => {
    while (held < want) {
      if (pos >= src.length) throw new Error("deflate data ends early");
      hold |= src[pos++] << held;
      held += 8;
    }
    const value = hold & ((1 << want) - 1);
    hold >>>= want;
    held -= want;
    return value;
  };
  const decode = ({ count, symbol }) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length++) {
      code |= bits(1);
      if (code - count[length] < first) return symbol[index + (code - first)];
      index += count[length];
      first = (first + count[length]) << 1;
      code <<= 1;
    }
    throw new Error("bad deflate code");
  };
  const room = (more) => {
    if (n + more > limit) throw new Error("image data is larger than expected");
    if (n + more <= out.length) return;
    const bigger = new Uint8Array(Math.min(limit, Math.max(out.length * 2, n + more)));
    bigger.set(out.subarray(0, n));
    out = bigger;
  };

  for (let last = 0; !last; ) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      hold = 0;
      held = 0;
      const length = le16(src, pos);
      pos += 4;
      if (pos + length > src.length) throw new Error("deflate data ends early");
      room(length);
      out.set(src.subarray(pos, pos + length), n);
      n += length;
      pos += length;
      continue;
    }
    if (type === 3) throw new Error("bad deflate block");
    let lit;
    let dist;
    if (type === 1) [lit, dist] = fixedTables();
    else {
      const nlit = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      const lengths = new Uint8Array(19);
      for (let i = 0; i < ncode; i++) lengths[CODE_ORDER[i]] = bits(3);
      const codes = table(lengths);
      const all = new Uint8Array(nlit + ndist);
      for (let i = 0; i < all.length; ) {
        const s = decode(codes);
        if (s < 16) all[i++] = s;
        else {
          const prev = s === 16 ? all[i - 1] : 0;
          let repeat = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
          if (i + repeat > all.length) throw new Error("bad deflate lengths");
          while (repeat--) all[i++] = prev;
        }
      }
      lit = table(all.subarray(0, nlit));
      dist = table(all.subarray(nlit));
    }
    for (;;) {
      const s = decode(lit);
      if (s === 256) break;
      if (s < 256) {
        room(1);
        out[n++] = s;
        continue;
      }
      const length = LEN_BASE[s - 257] + bits(LEN_EXTRA[s - 257]);
      const d = decode(dist);
      const back = DIST_BASE[d] + bits(DIST_EXTRA[d]);
      if (back > n) throw new Error("bad deflate distance");
      room(length);
      for (let i = 0; i < length; i++, n++) out[n] = out[n - back];
    }
  }
  return out.subarray(0, n);
}

// ---- PNG ------------------------------------------------------------------------

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

// { w, h, alpha, pixels }. `alpha`: the file can carry transparency. `pixels` is RGBA,
// or null when the image is larger than maxPixels, interlaced, or damaged.
export function png(bytes, maxPixels = 65536) {
  let w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  let palette = null;
  let trns = null;
  const idat = [];
  for (let p = 8; p + 8 <= bytes.length; ) {
    const length = be32(bytes, p);
    const name = ascii(bytes, p + 4, p + 8);
    const at = p + 8;
    if (name === "IHDR") {
      w = be32(bytes, at);
      h = be32(bytes, at + 4);
      depth = bytes[at + 8];
      type = bytes[at + 9];
      interlace = bytes[at + 12];
    } else if (name === "PLTE") palette = bytes.subarray(at, at + length);
    else if (name === "tRNS") trns = bytes.subarray(at, at + length);
    else if (name === "IDAT") idat.push(bytes.subarray(at, at + length));
    else if (name === "IEND") break;
    p = at + length + 4;
  }
  const info = { w, h, alpha: type === 4 || type === 6 || Boolean(trns), pixels: null };
  const channels = CHANNELS[type];
  if (!w || !h || !channels || interlace || w * h > maxPixels || ![1, 2, 4, 8, 16].includes(depth)) return info;
  if (type === 3 && !palette) return info;
  try {
    const packed = new Uint8Array(idat.reduce((sum, part) => sum + part.length, 0));
    idat.reduce((at, part) => (packed.set(part, at), at + part.length), 0);
    const row = Math.ceil((w * channels * depth) / 8);
    const step = Math.max(1, (channels * depth) >> 3);
    const raw = inflate(packed, (row + 1) * h);
    if (raw.length < (row + 1) * h) return info;
    const pixels = new Uint8Array(w * h * 4);
    let prev = new Uint8Array(row);
    for (let y = 0; y < h; y++) {
      const filter = raw[y * (row + 1)];
      const line = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
      for (let i = 0; i < row; i++) {
        const left = i >= step ? line[i - step] : 0;
        const up = prev[i];
        const corner = i >= step ? prev[i - step] : 0;
        let add = 0;
        if (filter === 1) add = left;
        else if (filter === 2) add = up;
        else if (filter === 3) add = (left + up) >> 1;
        else if (filter === 4) {
          const guess = left + up - corner;
          const a = Math.abs(guess - left), b = Math.abs(guess - up), c = Math.abs(guess - corner);
          add = a <= b && a <= c ? left : b <= c ? up : corner;
        }
        line[i] = (line[i] + add) & 255;
      }
      // One sample: its high byte at 16 bits, its bits scaled up below 8.
      const sample = (i) => {
        if (depth === 8) return line[i];
        if (depth === 16) return line[i * 2];
        const bit = i * depth;
        return (line[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      };
      const full = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (type === 3) {
          const index = sample(x);
          pixels[o] = palette[index * 3];
          pixels[o + 1] = palette[index * 3 + 1];
          pixels[o + 2] = palette[index * 3 + 2];
          pixels[o + 3] = trns && index < trns.length ? trns[index] : 255;
        } else if (type === 0 || type === 4) {
          const grey = Math.round(sample(x * channels) * full);
          pixels[o] = pixels[o + 1] = pixels[o + 2] = grey;
          pixels[o + 3] = type === 4 ? sample(x * 2 + 1) : 255;
        } else {
          pixels[o] = sample(x * channels);
          pixels[o + 1] = sample(x * channels + 1);
          pixels[o + 2] = sample(x * channels + 2);
          pixels[o + 3] = type === 6 ? sample(x * 4 + 3) : 255;
        }
      }
      prev = line;
    }
    info.pixels = pixels;
  } catch {
    // A file we can't read is still a file Herdr may be able to draw.
  }
  return info;
}

// ---- ICO ------------------------------------------------------------------------

// The largest picture in an .ico: { w, h, png } for an embedded PNG, { w, h, pixels }
// for a 24 or 32 bit bitmap, { w, h } alone for older palette bitmaps.
export function ico(bytes) {
  if (bytes.length < 22 || le16(bytes, 0) !== 0 || le16(bytes, 2) !== 1) return null;
  let best = null;
  for (let i = 0; i < le16(bytes, 4); i++) {
    const o = 6 + i * 16;
    if (o + 16 > bytes.length) break;
    const entry = { w: bytes[o] || 256, h: bytes[o + 1] || 256, bpp: le16(bytes, o + 6), size: le32(bytes, o + 8), offset: le32(bytes, o + 12) };
    if (entry.offset + entry.size > bytes.length) continue;
    if (!best || entry.w > best.w || (entry.w === best.w && entry.bpp > best.bpp)) best = entry;
  }
  if (!best) return null;
  const data = bytes.subarray(best.offset, best.offset + best.size);
  if (sniff(data) === "png") return { w: best.w, h: best.h, png: data };
  const head = le32(data, 0);
  const bpp = le16(data, 14);
  const { w, h } = best;
  if (head < 40 || le32(data, 16) !== 0 || (bpp !== 32 && bpp !== 24)) return { w, h };
  const stride = Math.ceil((w * bpp) / 32) * 4;
  const maskStride = Math.ceil(w / 32) * 4;
  const mask = head + stride * h;
  if (data.length < mask) return { w, h };
  const pixels = new Uint8Array(w * h * 4);
  let anyAlpha = false;
  for (let y = 0; y < h; y++) {
    const from = head + (h - 1 - y) * stride; // bitmap rows run bottom to top
    for (let x = 0; x < w; x++) {
      const i = from + x * (bpp >> 3);
      const o = (y * w + x) * 4;
      pixels[o] = data[i + 2];
      pixels[o + 1] = data[i + 1];
      pixels[o + 2] = data[i];
      pixels[o + 3] = bpp === 32 ? data[i + 3] : 255;
      if (pixels[o + 3]) anyAlpha = true;
    }
  }
  // Without real alpha, the one-bit mask after the picture says which pixels are clear.
  if (bpp === 24 || !anyAlpha) {
    const masked = data.length >= mask + maskStride * h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const clear = masked && (data[mask + (h - 1 - y) * maskStride + (x >> 3)] >> (7 - (x & 7))) & 1;
        pixels[(y * w + x) * 4 + 3] = clear ? 0 : 255;
      }
    }
  }
  return { w, h, pixels };
}

// ---- other raster kinds: size only ---------------------------------------------

function jpeg(bytes) {
  for (let p = 2; p + 9 < bytes.length; ) {
    if (bytes[p] !== 0xff) return null;
    const marker = bytes[p + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { w: be16(bytes, p + 7), h: be16(bytes, p + 5) };
    p += 2 + be16(bytes, p + 2);
  }
  return null;
}

function webp(bytes) {
  const kind = ascii(bytes, 12, 16);
  if (kind === "VP8 ") return { w: le16(bytes, 26) & 0x3fff, h: le16(bytes, 28) & 0x3fff };
  if (kind === "VP8L") {
    const b = bytes.subarray(21, 25);
    return { w: 1 + (((b[1] & 0x3f) << 8) | b[0]), h: 1 + (((b[3] & 0x0f) << 10) | (b[2] << 2) | (b[1] >> 6)) };
  }
  if (kind === "VP8X")
    return { w: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), h: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
  return null;
}

// ---- SVG ------------------------------------------------------------------------

const NAMED = { black: 0, white: 1, currentcolor: 0, red: 0.3, green: 0.3, blue: 0.11, gray: 0.5, grey: 0.5 };

// A CSS color's lightness, 0 (black) to 1 (white); null for "none", NaN when unknown.
function lightness(value) {
  const v = value.trim().toLowerCase();
  if (!v || v === "none" || v === "transparent") return null;
  if (v in NAMED) return NAMED[v];
  let rgb = null;
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1];
  if (hex && (hex.length === 3 || hex.length === 4)) rgb = [0, 1, 2].map((i) => parseInt(hex[i] + hex[i], 16));
  else if (hex && hex.length >= 6) rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(v);
  if (fn) rgb = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  return rgb ? (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 : NaN;
}

// A tag's attribute, also when it is written inside style="...".
function attribute(tag, name) {
  const direct = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  if (direct) return direct[1] ?? direct[2];
  const style = /(?:^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const inner = style && new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(style[1] ?? style[2]);
  return inner ? inner[1] : undefined;
}

// { w, h, ownBackground, blank, tones }. `ownBackground`: it starts with a shape that
// fills the picture. `blank`: that shape is all there is. `tones`: the lightest and
// darkest color drawn on top, or null when a gradient, image or odd color is involved.
export function svg(markup) {
  const source = markup.replace(/<!--[\s\S]*?-->/g, "");
  const root = /<svg\b([^>]*)>/i.exec(source);
  if (!root) return null;
  const number = (value) => (value === undefined || /%/.test(value) ? NaN : parseFloat(value));
  const box = (attribute(root[1], "viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const w = box.length === 4 && box[2] > 0 ? box[2] : number(attribute(root[1], "width"));
  const h = box.length === 4 && box[3] > 0 ? box[3] : number(attribute(root[1], "height"));
  const body = source
    .slice(root.index + root[0].length)
    .replace(/<(defs|style|title|desc|metadata|clipPath|mask|symbol)\b[\s\S]*?<\/\1>/gi, "");
  const shapes = [...body.matchAll(/<(rect|circle|ellipse|path|polygon|polyline|line|text|image|use)\b([^>]*)>/gi)]
    .map((m) => ({ tag: m[1].toLowerCase(), attrs: m[2] }));
  const groups = [...body.matchAll(/<g\b([^>]*)>/gi)].map((m) => m[1]);

  const covers = (value, whole) => /^\s*100%\s*$/.test(value ?? "") || number(value) >= whole * 0.9;
  const first = shapes[0];
  let ownBackground = false;
  if (first && w > 0 && h > 0 && lightness(attribute(first.attrs, "fill") ?? "black") !== null) {
    if (first.tag === "rect") ownBackground = covers(attribute(first.attrs, "width"), w) && covers(attribute(first.attrs, "height"), h);
    if (first.tag === "circle") ownBackground = number(attribute(first.attrs, "r")) >= Math.min(w, h) * 0.45;
  }
  const drawn = ownBackground ? shapes.slice(1) : shapes;

  // What the drawn shapes are painted with. A shape with no fill of its own takes its
  // group's or the root's; with none anywhere, SVG paints it black.
  const seen = [];
  const inherited = [root[1], ...groups].map((tag) => attribute(tag, "fill")).filter((v) => v !== undefined);
  for (const shape of drawn) {
    if (shape.tag === "image") seen.push("url(image)");
    const fill = attribute(shape.attrs, "fill");
    const stroke = attribute(shape.attrs, "stroke");
    if (fill !== undefined) seen.push(fill);
    else if (inherited.length) seen.push(...inherited);
    else if (shape.tag !== "line" && shape.tag !== "polyline") seen.push("black");
    if (stroke !== undefined) seen.push(stroke);
  }
  const lights = seen.map(lightness).filter((value) => value !== null);
  const tones = lights.length && !lights.some(Number.isNaN) ? { min: Math.min(...lights), max: Math.max(...lights) } : null;
  return { w: w || 0, h: h || 0, ownBackground, blank: drawn.length === 0, tones };
}

// ---- reading an image as a whole -----------------------------------------------

export function sniff(bytes) {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
  if (ascii(bytes, 0, 4) === "GIF8") return "gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
  if (le16(bytes, 0) === 0 && le16(bytes, 2) === 1 && le16(bytes, 4) > 0 && le16(bytes, 4) < 64) return "ico";
  if (/<svg[\s>]/i.test(text(bytes, 4096))) return "svg";
  return null;
}

// What RGBA pixels look like as a mark.
//   clear:  the share of pixels that are transparent
//   lum:    mean lightness of the solid ones, 0 to 1 (null with none)
//   flat:   the solid ones are all one color
//   framed: solid at the middle of all four edges, as a square, squircle or disc is
export function measure(pixels, w, h) {
  let clear = 0, solid = 0, sum = 0;
  const low = [255, 255, 255];
  const high = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 32) clear++;
    if (a < 128) continue;
    solid++;
    sum += (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) / 255;
    for (let c = 0; c < 3; c++) {
      if (pixels[i + c] < low[c]) low[c] = pixels[i + c];
      if (pixels[i + c] > high[c]) high[c] = pixels[i + c];
    }
  }
  const at = (fx, fy) => pixels[(Math.min(h - 1, Math.floor(fy * h)) * w + Math.min(w - 1, Math.floor(fx * w))) * 4 + 3] >= 128;
  return {
    clear: clear / (w * h),
    lum: solid ? sum / solid : null,
    flat: solid > 0 && [0, 1, 2].every((c) => high[c] - low[c] <= 10),
    framed: at(0.5, 0.08) && at(0.5, 0.92) && at(0.08, 0.5) && at(0.92, 0.5),
  };
}

const DARK = 0.3;
const LIGHT = 0.8;

// Everything Signa needs to know about one image file.
//   kind    "png" | "ico" | "svg" | "jpg" | "gif" | "webp" | null (not an image we draw)
//   w, h    its size, 0 when the file doesn't say
//   square  near enough square to sit in a tile
//   blank   nothing drawn but one flat fill
//   tile    "light" | "dark": it is a one-tone glyph on a clear ground and needs that
//           backing to be seen; null: it stands on its own
//   seen    its pixels (or markup) were read, so blank and tile are known and not guessed
export function inspect(bytes) {
  const kind = sniff(bytes);
  const out = { kind, w: 0, h: 0, square: false, blank: false, tile: null, seen: false };
  if (!kind) return out;
  let pixels = null;
  if (kind === "svg") {
    const info = svg(text(bytes));
    if (!info) return { ...out, kind: null };
    out.w = info.w;
    out.h = info.h;
    out.seen = true;
    out.blank = info.blank;
    if (!info.ownBackground && info.tones) out.tile = info.tones.max < DARK ? "light" : info.tones.min > LIGHT ? "dark" : null;
  } else if (kind === "png" || kind === "ico") {
    let info = kind === "png" ? png(bytes) : ico(bytes);
    if (info?.png) info = png(info.png);
    if (!info) return { ...out, kind: null };
    out.w = info.w;
    out.h = info.h;
    pixels = info.pixels ?? null;
    // A PNG that cannot hold transparency fills its square: nothing to back.
    if (!pixels && kind === "png" && info.alpha === false) out.seen = true;
  } else {
    const size = kind === "jpg" ? jpeg(bytes) : kind === "gif" ? { w: le16(bytes, 6), h: le16(bytes, 8) } : webp(bytes);
    out.w = size?.w ?? 0;
    out.h = size?.h ?? 0;
    out.seen = kind === "jpg";
  }
  if (pixels) {
    const m = measure(pixels, pixels.length / 4 / out.h, out.h);
    out.seen = true;
    out.blank = m.lum === null || (m.flat && m.clear < 0.12);
    const ownBackground = m.framed && m.clear < 0.45;
    if (!ownBackground && m.lum !== null) out.tile = m.lum < DARK ? "light" : m.lum > LIGHT ? "dark" : null;
  }
  // An SVG that states no size scales to whatever box it is given.
  out.square = out.w > 0 && out.h > 0 ? out.w / out.h >= 0.8 && out.w / out.h <= 1.25 : kind === "svg";
  return out;
}
