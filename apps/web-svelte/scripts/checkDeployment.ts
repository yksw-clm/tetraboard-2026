// 画面の Worker のデプロイ後の確認です。画面の Worker 自身の応答と、
// Service Binding 越しにサーバーの Worker へ届くことを確かめます。
const origin = process.argv[2];
if (!origin) throw new Error("Usage: bun scripts/checkDeployment.ts <origin>");
const base = new URL(origin);

async function check(path: string, validate: (response: Response) => Promise<void>) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await fetch(new URL(path, base), {
        signal: AbortSignal.timeout(10_000),
        headers: { "Cache-Control": "no-cache" },
        redirect: "manual",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await validate(response);
      console.log(`OK ${path}`);
      return;
    } catch (error) {
      if (attempt === 5) throw new Error(`Web deployment check failed: ${path}`, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
}

const expectStatusOk = async (response: Response) => {
  const body = (await response.json()) as { status?: unknown };
  if (body.status !== "ok") throw new Error("Unexpected health response");
};

// 画面の Worker 自身
await check("/_web/healthz", expectStatusOk);
// Service Binding 越しのサーバーの Worker
await check("/api/healthz", expectStatusOk);
// まだ移していない React のページ
await check("/", async (response) => {
  if (!response.headers.get("content-type")?.includes("text/html"))
    throw new Error("Expected HTML");
  await response.text();
});
