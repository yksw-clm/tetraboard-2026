CREATE INDEX `user_admin_status_created_at_idx` ON `user` (
  COALESCE("isAnonymous", 0),
  CAST(ROUND(unixepoch(createdAt, 'subsec') * 1000) AS INTEGER)
);
