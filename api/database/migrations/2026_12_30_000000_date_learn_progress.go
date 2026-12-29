package migrations

import (
	"context"

	"go.laravel.com/db"
)

// Dates each passed sentence and the last Start over, so two devices' progress can merge. A row from before gets what the app
// assumes for a row without these fields: its sentences passed at updated_at, and an empty one is a Start over. The check
// refuses writes from an api that predates the columns.
func dateLearnProgress(ctx context.Context) error {
	for _, statement := range []string{
		`ALTER TABLE learn_progress ADD COLUMN IF NOT EXISTS passed_at TIMESTAMPTZ[], ADD COLUMN IF NOT EXISTS reset_at TIMESTAMPTZ`,
		`UPDATE learn_progress SET
    passed_at = array_fill(updated_at, ARRAY[cardinality(passed)]),
    reset_at = CASE WHEN cardinality(passed) = 0 THEN updated_at END
WHERE passed_at IS NULL`,
		`ALTER TABLE learn_progress
    ALTER COLUMN passed_at SET NOT NULL,
    DROP CONSTRAINT IF EXISTS learn_progress_passed_at_check,
    ADD CONSTRAINT learn_progress_passed_at_check CHECK (cardinality(passed_at) = cardinality(passed))`,
	} {
		if _, err := db.From(ctx).ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}
