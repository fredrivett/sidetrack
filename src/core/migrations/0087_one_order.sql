CREATE INDEX `items_top_position` ON `items` (`position`) WHERE "items"."parent_id" is null;
--> statement-breakpoint
-- One order for every top-level item across lists (order.ts): rewrite their
-- positions into one key space, each list's items kept in their order, lists
-- in their owner's board order, owners oldest first. Keys are fractional-
-- index integers, "d" and four base-62 digits, room for 14,776,336 items.
UPDATE items SET position = (
  SELECT 'd'
    || substr(d, (n / 238328) % 62 + 1, 1)
    || substr(d, (n / 3844) % 62 + 1, 1)
    || substr(d, (n / 62) % 62 + 1, 1)
    || substr(d, n % 62 + 1, 1)
  FROM (SELECT '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' AS d)
)
FROM (
  -- Ranked once, joined to each row, rather than re-ranked per row.
  SELECT i.id, ROW_NUMBER() OVER (
    ORDER BY u.created_at, p.user_id, pp.position IS NULL, pp.position, p.id, i.position, i.id
  ) - 1 AS n
  FROM items i
  JOIN projects p ON p.id = i.project_id
  LEFT JOIN users u ON u.id = p.user_id
  LEFT JOIN project_positions pp ON pp.project_id = p.id AND pp.user_id = p.user_id
  WHERE i.parent_id IS NULL
) AS ranked
WHERE ranked.id = items.id;
