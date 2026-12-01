-- Season 3's two matchday-10 qualifier fixtures were scheduled before the 'qualifier' stage
-- existed, so they were created as plain 'league' matches. Left as-is, entering their results
-- would wrongly add two extra games to those players' group standings. Re-tag the known rows by
-- id (scoped, not a blanket matchday-10 update, in case other matchday-10 league rows ever exist).
UPDATE matches
SET stage = 'qualifier'
WHERE stage = 'league'
  AND id IN ('0cce4877-c2b8-4cf4-be44-f94373d2d3c7', 'a9088ba5-026d-4925-a244-36988d39bf0b');
