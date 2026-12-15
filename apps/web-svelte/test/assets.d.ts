// テストの型検査では Vite の型を読まないので、画像の import を Vite と同じく URL の文字列として扱う。
// bun test でも画像の import はファイルのパスの文字列になる。
declare module "*.webp" {
  const url: string;
  export default url;
}
