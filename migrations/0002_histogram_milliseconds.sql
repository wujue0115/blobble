-- Finishes are now counted per millisecond as well as per second, still with
-- nothing about who played. The per-second table draws the chart and ranks a
-- time down to its second; the per-millisecond one only breaks ties inside
-- that second, so a ranking never reads more than one second's rows of it.
CREATE TABLE histogram_seconds (
  seconds INTEGER PRIMARY KEY,
  count   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE histogram_milliseconds (
  milliseconds INTEGER PRIMARY KEY,
  count        INTEGER NOT NULL DEFAULT 0
);

-- The old per-second counts carry over as they are. Their milliseconds were
-- never kept, so in the per-millisecond table they sit at the middle of their
-- second (the cap stays at the cap).
INSERT INTO histogram_seconds (seconds, count)
  SELECT sec, count FROM histogram WHERE count > 0;
INSERT INTO histogram_milliseconds (milliseconds, count)
  SELECT MIN(sec * 1000 + 500, 600000), count FROM histogram WHERE count > 0;
DROP TABLE histogram;
