package migrations

import (
	"context"

	"go.laravel.com/db"
)

func createInitialTables(ctx context.Context) error {
	for _, statement := range initialTables {
		if _, err := db.From(ctx).ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

var initialTables = []string{
	`CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
	`CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
)`,
	`CREATE TABLE IF NOT EXISTS cards (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    front TEXT NOT NULL,
    back TEXT NOT NULL,
    lesson_id TEXT NOT NULL,
    sentence_id TEXT NOT NULL,
    word TEXT NOT NULL,
    fsrs JSON NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    deleted_at TIMESTAMPTZ NULL,
    PRIMARY KEY (user_id, id)
)`,
	`CREATE TABLE IF NOT EXISTS practice_days (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    PRIMARY KEY (user_id, date)
)`,
	`CREATE TABLE IF NOT EXISTS lesson_completion (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
)`,
	// One row per lesson with Learn mode progress: the newer updated_at wins a sync, so a Start over carries across devices.
	`CREATE TABLE IF NOT EXISTS learn_progress (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    passed TEXT[] NOT NULL,
    skips_used INTEGER NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
)`,
	`CREATE TABLE IF NOT EXISTS sync_epochs (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    epoch UUID NOT NULL DEFAULT gen_random_uuid()
)`,
}
