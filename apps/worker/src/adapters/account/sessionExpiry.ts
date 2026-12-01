// 旧形式のミリ秒と現行の ISO 文字列を同じ期限として比較します。
export function sessionExpiryMsSql(column: string) {
  return `CASE WHEN typeof(${column}) IN ('integer','real') THEN ${column} ELSE unixepoch(${column},'subsec')*1000 END`;
}
