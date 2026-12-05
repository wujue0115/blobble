-- Sample finishes for local testing only: `pnpm db:seed` (never run on --remote).
DELETE FROM histogram_milliseconds;
INSERT INTO histogram_milliseconds (milliseconds, count) VALUES
  (14318, 2), (18702, 5), (21455, 9), (25093, 14), (28640, 20), (31207, 24), (35881, 22),
  (38419, 18), (42036, 15), (47562, 11), (53174, 8), (60920, 6), (72305, 4), (90647, 3),
  (130288, 2), (600000, 1);
DELETE FROM histogram_seconds;
INSERT INTO histogram_seconds (seconds, count)
  SELECT milliseconds / 1000, SUM(count) FROM histogram_milliseconds GROUP BY milliseconds / 1000;
