import { listDurableObjectIds } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { GameRoom } from "../src/durableObjects/gameRoom/gameRoom";

// 同じ群のテストは DO のストレージを共有し、テストの後も GameRoom の保存内容は残ります。
// 作成 API が乱数で前のテストの番号を引くと、残った再試行待ちのジョブや索引の版を
// 引き継いだルームになり、新しいルームを前提にした Alarm や版の確認が外れます。
// そこで前のテストまでに作られた DO は使用中として扱い、アプリの番号の再抽選に回します。
let earlierRoomIds = new Set<string>();

export async function rememberEarlierRooms(): Promise<void> {
  earlierRoomIds = new Set((await listDurableObjectIds(env.GAME_ROOM)).map(String));
}

const patched = Symbol.for("tetraboard.test.earlierRoomCodes");
const prototype = GameRoom.prototype as GameRoom & { [patched]?: true };
if (!prototype[patched]) {
  const createRoom = prototype.createRoom;
  prototype.createRoom = function (this: GameRoom, ...args: Parameters<GameRoom["createRoom"]>) {
    const id = (Reflect.get(this, "ctx") as DurableObjectState).id.toString();
    if (earlierRoomIds.has(id)) return Promise.resolve(null);
    return Reflect.apply(createRoom, this, args) as ReturnType<GameRoom["createRoom"]>;
  };
  prototype[patched] = true;
}
