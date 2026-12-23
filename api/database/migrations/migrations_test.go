package migrations_test

import (
	"context"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/db/postgres"

	"app/database/migrations"
	"app/internal/testdb"
)

// A database whose tables predate the migrations table is adopted: its rows stay and the migration is recorded.
func TestMigrateAdoptsExistingTables(t *testing.T) {
	ctx := context.Background()
	var conn *db.DB
	testdb.Open(t, func(dsn string) {
		var err error
		if conn, err = db.Open(db.Config{URL: dsn}, postgres.Driver); err != nil {
			t.Fatalf("db.Open() error = %v", err)
		}
		t.Cleanup(func() { _ = conn.Close() })
	})
	for _, statement := range []string{
		"DROP TABLE migrations",
		"INSERT INTO users (email, password_hash) VALUES ('kept@example.com', 'hash')",
	} {
		if _, err := conn.ExecContext(ctx, statement); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}

	migrator := db.Migrator{DB: conn, Migrations: migrations.All}
	for _, want := range []int{len(migrations.All), 0} {
		if ran, err := migrator.Migrate(ctx); err != nil || ran != want {
			t.Fatalf("Migrate() = %d, %v, want %d", ran, err, want)
		}
	}
	var email string
	if err := conn.QueryRowContext(ctx, "SELECT email FROM users").Scan(&email); err != nil || email != "kept@example.com" {
		t.Fatalf("email = %q, %v, want the existing row", email, err)
	}
}
