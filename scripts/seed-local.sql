-- Sample finishes for local testing only: `pnpm db:seed` (never run on --remote).
DELETE FROM histogram;
INSERT INTO histogram (sec, count) VALUES
  (14, 2), (18, 5), (21, 9), (25, 14), (28, 20), (31, 24), (35, 22), (38, 18),
  (42, 15), (47, 11), (53, 8), (60, 6), (72, 4), (90, 3), (130, 2), (600, 1);
