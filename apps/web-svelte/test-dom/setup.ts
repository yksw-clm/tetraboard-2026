import { Window } from "happy-dom";
import { compile, compileModule } from "svelte/compiler";

const window = new Window({ settings: { enableImageFileLoading: false } });
for (const key of [
  "window",
  "sessionStorage",
  "localStorage",
  "document",
  "navigator",
  "Element",
  "Text",
  "Node",
  "Comment",
  "HTMLElement",
  "HTMLButtonElement",
  "Image",
  "Event",
  "MouseEvent",
  "PointerEvent",
  "KeyboardEvent",
  "ResizeObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "MutationObserver",
  "CustomEvent",
  "HTMLMediaElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "SVGElement",
  "Document",
  "DocumentFragment",
  "DOMRect",
  "customElements",
]) {
  Object.defineProperty(globalThis, key, { configurable: true, value: Reflect.get(window, key) });
}
window.HTMLImageElement.prototype.decode = () => new Promise(() => {});
Bun.plugin({
  name: "svelte",
  setup(build) {
    build.onLoad({ filter: /\.svelte(\.ts)?$/ }, async ({ path }) => {
      const source = await Bun.file(path).text();
      const result = path.endsWith(".ts")
        ? compileModule(new Bun.Transpiler({ loader: "ts" }).transformSync(source), {
            filename: path,
          })
        : compile(source, { filename: path });
      return { contents: result.js.code, loader: "js" };
    });
  },
});
