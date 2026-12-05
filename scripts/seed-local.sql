-- Sample finishes for local testing only: `pnpm db:seed` (never run on --remote).
DELETE FROM histogram_milliseconds;
INSERT INTO histogram_milliseconds (milliseconds, count) VALUES
  (14318, 2), (18702, 5), (21455, 9), (25093, 14), (28640, 20), (31207, 24), (35881, 22),
  (38419, 18), (42036, 15), (47562, 11), (53174, 8), (60920, 6), (72305, 4), (90647, 3),
  (130288, 2), (600000, 1);
-- Rebuild the per-tenth counts from them, as migrations/0003 does.
DELETE FROM histogram_deciseconds;
INSERT INTO histogram_deciseconds (id, counts)
  SELECT 1, json_group_array(count) FROM (
    WITH RECURSIVE bucket(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM bucket WHERE i < 6000)
    SELECT bucket.i, COALESCE(SUM(m.count), 0) AS count
      FROM bucket
      LEFT JOIN histogram_milliseconds AS m ON m.milliseconds / 100 = bucket.i
     GROUP BY bucket.i
     ORDER BY bucket.i
  );
