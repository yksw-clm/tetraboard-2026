import {
  profileHeaderHeight,
  profileHeaderImageLimit,
  profileHeaderOperationSchema,
  profileHeaderWidth,
} from "@tetraboard/protocol/profile-header";
import { decodesAsProfileHeader } from "./profileHeaderDecoder";
import { readLimitedBody } from "./readLimitedBody";

export async function readProfileHeaderInput(request: Request) {
  const contentType = request.headers.get("Content-Type");
  if (!contentType?.startsWith("multipart/form-data;")) return null;
  const bytes = await readLimitedBody(request, profileHeaderImageLimit + 4096);
  if (!bytes) return null;
  let data;
  try {
    const form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
    const operation = form.get("operation");
    if (typeof operation !== "string" || operation.length > 1024) return null;
    const parsed = profileHeaderOperationSchema.safeParse(JSON.parse(operation));
    if (!parsed.success) return null;
    const input = parsed.data;
    const count = [...form.keys()].length;
    if (input.action === "remove") return count === 1 ? { input, image: null } : null;
    const file = form.get("image");
    if (
      count !== 2 ||
      !(file instanceof File) ||
      file.type !== "image/webp" ||
      file.size > profileHeaderImageLimit
    )
      return null;
    data = { input, image: new Uint8Array(await file.arrayBuffer()) };
  } catch {
    return null;
  }
  return validProfileHeaderWebp(data.image) && (await decodesAsProfileHeader(data.image))
    ? data
    : null;
}

function uint24(view: DataView, offset: number) {
  return (
    view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16)
  );
}

function validVp8Frame(view: DataView, start: number, length: number) {
  const tag = uint24(view, start);
  return (
    (tag & 0x19) === 0x10 &&
    tag >>> 5 > 0 &&
    tag >>> 5 <= length - 10 &&
    uint24(view, start + 3) === 0x2a019d &&
    view.getUint16(start + 6, true) === profileHeaderWidth &&
    view.getUint16(start + 8, true) === profileHeaderHeight
  );
}

export function validProfileHeaderWebp(bytes: Uint8Array) {
  if (bytes.length < 26 || bytes.length > profileHeaderImageLimit) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fourCC = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (fourCC(0) !== "RIFF" || view.getUint32(4, true) !== bytes.length - 8 || fourCC(8) !== "WEBP")
    return false;

  let offset = 12;
  let extended = false;
  let alphaFlag = false;
  let alphaChunk = false;
  while (offset + 8 <= bytes.length) {
    const type = fourCC(offset);
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + length;
    const next = end + (length % 2);
    if (next > bytes.length || (next !== end && bytes[end] !== 0)) return false;

    if (type === "VP8X" && offset === 12 && length === 10) {
      if (
        (view.getUint32(start, true) & ~0x10) !== 0 ||
        uint24(view, start + 4) + 1 !== profileHeaderWidth ||
        uint24(view, start + 7) + 1 !== profileHeaderHeight
      )
        return false;
      extended = true;
      alphaFlag = Boolean(bytes[start] & 0x10);
    } else if (type === "ALPH" && alphaFlag && !alphaChunk && length > 1) {
      const compression = bytes[start] & 3;
      if (
        compression > 1 ||
        bytes[start] >> 4 > 1 ||
        (compression === 0 && length !== 1 + profileHeaderWidth * profileHeaderHeight)
      )
        return false;
      alphaChunk = true;
    } else if (type === "VP8 " && length > 10 && next === bytes.length) {
      return alphaFlag === alphaChunk && validVp8Frame(view, start, length);
    } else if (type === "VP8L" && length > 5 && next === bytes.length) {
      const bits = view.getUint32(start + 1, true);
      return (
        !alphaChunk &&
        (!extended || alphaFlag === Boolean(bits & 0x10000000)) &&
        bytes[start] === 0x2f &&
        bits >>> 29 === 0 &&
        (bits & 0x3fff) + 1 === profileHeaderWidth &&
        ((bits >>> 14) & 0x3fff) + 1 === profileHeaderHeight
      );
    } else return false;
    offset = next;
  }
  return false;
}
