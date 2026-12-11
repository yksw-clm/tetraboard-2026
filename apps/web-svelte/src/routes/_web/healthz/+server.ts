import { json } from "@sveltejs/kit";

// 画面の Worker 自身の死活確認。ほかの URL はすべてサーバーの Worker へ渡すので、
// デプロイの確認ではここで画面の Worker が応答していることを確かめる。
export const GET = () => json({ status: "ok" }, { headers: { "cache-control": "no-store" } });
