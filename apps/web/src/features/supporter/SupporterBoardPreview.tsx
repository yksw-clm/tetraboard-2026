// 対局で描画した盤から、駒・石が並ぶ部分を切り出した画像を使います。
export function SupporterBoardPreview({
  id,
  name,
  alt = "",
}: {
  id: string;
  name: string;
  alt?: string;
}) {
  return (
    <figure className="m-0 grid min-w-0 grid-cols-1 content-start gap-1">
      <img
        src={`/assets/supporter/${id}.webp`}
        alt={alt}
        width={256}
        height={256}
        loading="lazy"
        decoding="async"
        className="block aspect-square h-auto w-full min-w-0 rounded-md"
      />
      <figcaption className="wrap-anywhere">{name}</figcaption>
    </figure>
  );
}
