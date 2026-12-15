import type { PageLoad } from "./$types";

export const load: PageLoad = ({ setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex, follow" });
  return { shell: { ownMain: true, background: "page", homeTo: "/", homeLabel: "ロビーへ" } };
};
