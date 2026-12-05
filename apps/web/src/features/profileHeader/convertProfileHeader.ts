import {
  profileHeaderHeight,
  profileHeaderImageLimit,
  profileHeaderWidth,
} from "@tetraboard/protocol/profile-header";

export async function convertProfileHeader(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const width = Math.min(
      bitmap.width,
      (bitmap.height * profileHeaderWidth) / profileHeaderHeight,
    );
    const height = (width * profileHeaderHeight) / profileHeaderWidth;
    const canvas = document.createElement("canvas");
    canvas.width = profileHeaderWidth;
    canvas.height = profileHeaderHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Header image conversion unavailable");
    context.drawImage(
      bitmap,
      (bitmap.width - width) / 2,
      (bitmap.height - height) / 2,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const { encodeWebp } = await import("../../shared/images/webpEncoder");
    const blob = await encodeWebp(context.getImageData(0, 0, canvas.width, canvas.height));
    if (blob.size > profileHeaderImageLimit || blob.size === 0)
      throw new Error("Converted header image exceeds the size limit");
    return blob;
  } finally {
    bitmap.close();
  }
}
