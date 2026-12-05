import createDecoder from "@jsquash/webp/codec/dec/webp_dec.js";
import wasm from "@jsquash/webp/codec/dec/webp_dec.wasm";
import { profileHeaderHeight, profileHeaderWidth } from "@tetraboard/protocol/profile-header";

let decoder: ReturnType<typeof createDecoder> | undefined;

export async function decodesAsProfileHeader(bytes: Uint8Array<ArrayBuffer>) {
  decoder ??= createDecoder({
    noInitialRun: true,
    instantiateWasm(
      imports: WebAssembly.Imports,
      receiveInstance: (instance: WebAssembly.Instance) => void,
    ) {
      const instance = new WebAssembly.Instance(wasm, imports);
      receiveInstance(instance);
      return instance.exports;
    },
  }).catch((error: unknown) => {
    decoder = undefined;
    throw error;
  });
  const instance = await decoder;
  try {
    const image = instance.decode(bytes);
    return image?.width === profileHeaderWidth && image.height === profileHeaderHeight;
  } catch {
    return false;
  }
}
