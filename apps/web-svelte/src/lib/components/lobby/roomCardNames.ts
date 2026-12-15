import type { MatchKind } from "@tetraboard/protocol";

export function roomCardHostLabel(hostName: string | null | undefined): string {
  return hostName ?? "ホストなし";
}

export function roomCardMatchTitle(kind?: MatchKind, sequence?: number): string | undefined {
  if (kind === "tournament") return sequence === undefined ? "大会戦" : `大会${sequence}局目`;
  if (kind === "rated") return sequence === undefined ? "レート戦" : `レート戦 #${sequence}`;
  return undefined;
}
