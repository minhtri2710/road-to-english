package migrations

import (
	"context"

	"go.laravel.com/db"
)

// Every login deletes the expired sessions, which this index finds without a full scan.
func indexSessionsExpiresAt(ctx context.Context) error {
	_, err := db.From(ctx).ExecContext(ctx, `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at)`)
	return err
}
