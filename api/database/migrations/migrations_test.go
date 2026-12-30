package migrations_test

import (
	"context"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/db/postgres"

	"app/database/migrations"
	"app/internal/testdb"
)

// Progress stored before passed_at keeps its sentences, passed at updated_at, and an empty row counts as a Start over.
func TestMigrateDatesLearnProgress(t *testing.T) {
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
		"ALTER TABLE learn_progress DROP COLUMN passed_at, DROP COLUMN reset_at",
		"DELETE FROM migrations WHERE migration = '2026_12_30_000000_date_learn_progress'",
		"INSERT INTO users (email, password_hash) VALUES ('kept@example.com', 'hash')",
		`INSERT INTO learn_progress (user_id, lesson_id, passed, skips_used, updated_at)
			SELECT id, lesson, passed::text[], 1, '2026-09-22T10:00:00Z' FROM users, (VALUES ('a', '{s1,s2}'), ('b', '{}')) AS rows (lesson, passed)`,
	} {
		if _, err := conn.ExecContext(ctx, statement); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}
	if ran, err := (db.Migrator{DB: conn, Migrations: migrations.All}).Migrate(ctx); err != nil || ran != 1 {
		t.Fatalf("Migrate() = %d, %v, want 1", ran, err)
	}
	var kept int
	if err := conn.QueryRowContext(ctx, `SELECT count(*) FROM learn_progress WHERE
		(lesson_id = 'a' AND passed = '{s1,s2}' AND passed_at = ARRAY[updated_at, updated_at] AND reset_at IS NULL) OR
		(lesson_id = 'b' AND passed_at = '{}' AND reset_at = updated_at)`).Scan(&kept); err != nil || kept != 2 {
		t.Fatalf("dated rows = %d, %v, want 2", kept, err)
	}
}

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
