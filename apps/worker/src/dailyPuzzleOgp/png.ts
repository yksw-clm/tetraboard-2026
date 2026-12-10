export type Image = { width: number; height: number; pixels: Uint8Array };
const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const encoder = new TextEncoder();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function concat(parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}
function word(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}
function chunk(name: string, data: Uint8Array): Uint8Array {
  const payload = concat([encoder.encode(name), data]);
  return concat([word(data.length), payload, word(crc32(payload))]);
}
async function transform(
  data: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const result = new Response(
    new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream),
  );
  return new Uint8Array(await result.arrayBuffer());
}
function unfilter(raw: Uint8Array, stride: number, height: number, channels: number): Uint8Array {
  const decoded = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    if (filter > 4) throw new Error("Invalid PNG filter");
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? decoded[y * stride + x - channels]! : 0;
      const b = y ? decoded[(y - 1) * stride + x]! : 0;
      const c = y && x >= channels ? decoded[(y - 1) * stride + x - channels]! : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      const predictor =
        filter === 1
          ? a
          : filter === 2
            ? b
            : filter === 3
              ? Math.floor((a + b) / 2)
              : filter === 4
                ? pa <= pb && pa <= pc
                  ? a
                  : pb <= pc
                    ? b
                    : c
                : 0;
      decoded[y * stride + x] = (raw[y * (stride + 1) + 1 + x]! + predictor) & 255;
    }
  }
  return decoded;
}
export async function decodePng(data: Uint8Array): Promise<Image> {
  if (!signature.every((v, i) => data[i] === v)) throw new Error("Invalid PNG");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let width = 0,
    height = 0,
    channels = 0;
  const idat: Uint8Array[] = [];
  for (let pos = 8; pos + 12 <= data.length;) {
    const size = view.getUint32(pos);
    const end = pos + 12 + size;
    if (end > data.length) throw new Error("Invalid PNG chunk");
    const name = new TextDecoder().decode(data.subarray(pos + 4, pos + 8));
    const body = data.subarray(pos + 8, pos + 8 + size);
    if (crc32(data.subarray(pos + 4, pos + 8 + size)) !== view.getUint32(pos + 8 + size))
      throw new Error("Invalid PNG CRC");
    if (name === "IHDR") {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      channels = body[9] === 2 ? 3 : body[9] === 6 ? 4 : 0;
      if (body[8] !== 8 || !channels || body[10] || body[11] || body[12])
        throw new Error("Unsupported PNG");
    } else if (name === "IDAT") idat.push(body);
    else if (name === "IEND") break;
    pos = end;
  }
  if (!width || !height || !channels) throw new Error("Invalid PNG header");
  const raw = await transform(concat(idat), new DecompressionStream("deflate"));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error("Invalid PNG data");
  const decoded = unfilter(raw, stride, height, channels);
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    pixels.set(decoded.subarray(i * channels, i * channels + 3), i * 4);
    pixels[i * 4 + 3] = channels === 4 ? decoded[i * channels + 3]! : 255;
  }
  return { width, height, pixels };
}
export async function encodePng(image: Image): Promise<Uint8Array> {
  const { width, height, pixels } = image;
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const source = (y * width + x) * 4,
        target = y * (width * 3 + 1) + 1 + x * 3;
      raw.set(pixels.subarray(source, source + 3), target);
    }
  const header = concat([word(width), word(height), new Uint8Array([8, 2, 0, 0, 0])]);
  return concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", await transform(raw, new CompressionStream("deflate"))),
    chunk("IEND", new Uint8Array()),
  ]);
}
