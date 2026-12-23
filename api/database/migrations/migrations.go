// Package migrations holds the application's database migrations.
package migrations

import "go.laravel.com/db"

// All are the application's migrations, which migrate runs in name order.
var All = []db.Migration{
	{Name: "2026_12_23_000000_create_initial_tables", Run: createInitialTables},
}
