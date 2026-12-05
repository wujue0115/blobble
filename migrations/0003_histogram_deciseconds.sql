-- Counts per tenth of a second replace the per-second table, all kept in one
-- row as a JSON array (index i = finishes that took i tenths, 0 to 600 s):
-- D1 bills rows read, so ranking a time and drawing the chart read one row
-- however many finishes pile up. Built from the per-millisecond table, which
-- stays the full record and can rebuild this row at any time.
CREATE TABLE histogram_deciseconds (
  id     INTEGER PRIMARY KEY CHECK (id = 1),
  counts TEXT NOT NULL
);
INSERT INTO histogram_deciseconds (id, counts)
  SELECT 1, json_group_array(count) FROM (
    WITH RECURSIVE bucket(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM bucket WHERE i < 6000)
    SELECT bucket.i, COALESCE(SUM(m.count), 0) AS count
      FROM bucket
      LEFT JOIN histogram_milliseconds AS m ON m.milliseconds / 100 = bucket.i
     GROUP BY bucket.i
     ORDER BY bucket.i
  );
DROP TABLE histogram_seconds;
