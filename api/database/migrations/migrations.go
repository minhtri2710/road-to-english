// Package migrations holds the application's database migrations.
package migrations

import "go.laravel.com/db"

// All are the application's migrations, which migrate runs in name order.
var All = []db.Migration{
	{Name: "2026_12_23_000000_create_initial_tables", Run: createInitialTables},
	{Name: "2026_12_24_000000_index_sessions_expires_at", Run: indexSessionsExpiresAt},
	{Name: "2026_12_30_000000_date_learn_progress", Run: dateLearnProgress},
}
