-- How many finishes took each whole number of seconds; nothing about who played.
CREATE TABLE histogram (
  sec   INTEGER PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
