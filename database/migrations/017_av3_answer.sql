-- AV-3: our clan for inactive members (leader 2026-12-28).
ALTER TABLE avengers_council_private.questions DROP CONSTRAINT IF EXISTS questions_answer_check;
ALTER TABLE avengers_council_private.questions ADD CONSTRAINT questions_answer_check
  CHECK (answer ~ '^(noshow|av2|av3|gone|stay|same:.{1,80})$');
