-- Group-stage 4th/5th-place play-off round (Group A 4th v Group B 5th, Group B 4th v Group A 5th),
-- played before the quarter-finals per the official format. Previously had no stage value of its
-- own, so it had no correct option when scheduling a fixture.
ALTER TYPE match_stage ADD VALUE 'qualifier';
