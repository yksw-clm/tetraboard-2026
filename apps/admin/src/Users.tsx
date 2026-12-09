import { useState } from "react";
import { UserIcon } from "lucide-react";
import { adminUsersContract, type AdminUser, type AdminUserStatus } from "@tetraboard/protocol";
import { Avatar, AvatarFallback, AvatarImage } from "./components/ui/avatar";
import { Button } from "./components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import { useAdminAvatarFramePage } from "./adminAvatarFramePage";
import { useAdminData } from "./useAdminData";

const tabs = [
  { status: "linked", label: "連携済み" },
  { status: "unlinked", label: "未連携" },
] as const;
const parseUsers = (body: unknown) => adminUsersContract.response.parse(body);
const jstDateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function Users() {
  const [status, setStatus] = useState<AdminUserStatus>("linked");
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">ユーザー</h1>
      <Tabs value={status} onValueChange={setStatus}>
        <TabsList aria-label="連携状態">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.status} value={tab.status}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => (
          <TabsContent key={tab.status} value={tab.status}>
            {status === tab.status && <UserList status={tab.status} />}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}

function UserList({ status }: { status: AdminUserStatus }) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors.at(-1);
  const query = new URLSearchParams({ status });
  if (cursor) query.set("cursor", cursor);
  const url = `${adminUsersContract.path}?${query}`;
  const { data, loading, error, refresh } = useAdminData(url, parseUsers, true);
  const { page, showFrames } = useAdminAvatarFramePage(url, data, parseUsers);
  const nextCursor = page?.nextCursor;
  return (
    <div className="space-y-4">
      {loading ? (
        <p role="status">ユーザー一覧を読み込んでいます…</p>
      ) : error ? (
        <div className="space-y-2">
          <p role="alert">{error}</p>
          <Button variant="outline" onClick={refresh}>
            再試行
          </Button>
        </div>
      ) : page?.users.length ? (
        <UsersTable users={page.users} showFrames={showFrames} />
      ) : (
        <p role="status">このページに表示するユーザーはいません。</p>
      )}
      <nav aria-label="ユーザー一覧のページ" className="flex items-center gap-3">
        <Button
          variant="outline"
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          focusableWhenDisabled
          disabled={loading || cursors.length === 1}
          onClick={() => setCursors(cursors.slice(0, -1))}
        >
          前へ
        </Button>
        <span aria-live="polite">{cursors.length} ページ目</span>
        <Button
          variant="outline"
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          focusableWhenDisabled
          disabled={loading || Boolean(error) || !nextCursor}
          onClick={() => {
            if (nextCursor) setCursors([...cursors, nextCursor]);
          }}
        >
          次へ
        </Button>
      </nav>
    </div>
  );
}

function UsersTable({ users, showFrames }: { users: AdminUser[]; showFrames: boolean }) {
  return (
    <Table
      containerProps={{
        tabIndex: 0,
        role: "region",
        "aria-label": "ユーザー一覧",
        className: "rounded-md border focus-visible:ring-2 focus-visible:ring-ring",
      }}
    >
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名前</TableHead>
          <TableHead scope="col">表示用ID</TableHead>
          <TableHead scope="col">アカウント作成日（日本時間）</TableHead>
          <TableHead scope="col">最終ログイン日（日本時間）</TableHead>
          <TableHead scope="col">プロフィール</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user, index) => (
          <TableRow key={user.username ?? user.profileId ?? index}>
            <TableCell>
              <div className="flex min-w-28 items-center gap-2 whitespace-normal wrap-anywhere">
                <Avatar aria-hidden="true" frame={showFrames ? user.avatarFrame : undefined}>
                  <AvatarImage src={user.avatarUrl} alt="" />
                  <AvatarFallback>
                    <UserIcon className="size-4" />
                  </AvatarFallback>
                </Avatar>
                {user.name ?? "未設定"}
              </div>
            </TableCell>
            <TableCell>{user.username ? `@${user.username}` : "未設定"}</TableCell>
            <TableCell>
              <UserDate value={user.createdAtMs} />
            </TableCell>
            <TableCell>
              <UserDate value={user.lastLoginAtMs} />
            </TableCell>
            <TableCell>
              {user.profileId ? (
                <a
                  className="underline underline-offset-4"
                  href={`/players/${user.profileId}`}
                  aria-label={`公開プロフィール（${user.username ? `@${user.username}` : (user.name ?? "名前未設定")}）`}
                >
                  公開プロフィール
                </a>
              ) : (
                <span className="text-muted-foreground">公開プロフィールなし</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function UserDate({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">記録なし</span>;
  return <time dateTime={new Date(value).toISOString()}>{jstDateTime.format(value)}</time>;
}
