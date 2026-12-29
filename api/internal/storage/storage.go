package storage

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"go.laravel.com/db"

	"app/internal/auth"
)

var (
	ErrEmailTaken     = errors.New("email already taken")
	ErrUserNotFound   = errors.New("user not found")
	ErrSessionInvalid = errors.New("session invalid")
	// ErrInvalidState is SyncState's error for an input that breaks the wire contract; nothing was written.
	ErrInvalidState = errors.New("invalid sync state")
	// ErrTooManyCards is SyncState's error when the merged state would store more than MaxCards cards; nothing was written.
	ErrTooManyCards = errors.New("too many cards")
	// ErrTooManyPracticeDays and ErrTooManyLessonCompletions are the same refusal for the other two lists.
	ErrTooManyPracticeDays      = errors.New("too many practice days")
	ErrTooManyLessonCompletions = errors.New("too many lesson completions")
	ErrTooManyLearnProgress     = errors.New("too many learn progress entries")
)

// MaxCards caps the number of stored cards returned in one account snapshot.
const MaxCards = 13981

// MaxPracticeDays is one push's worth of the smallest practice day, {"date":"2026-09-25"} (21 B plus a comma): 4,194,304 / 22.
const MaxPracticeDays = 190650

// MaxLessonCompletions is one push's worth of the smallest completion, {"lessonId":"a"} (16 B plus a comma): 4,194,304 / 17.
const MaxLessonCompletions = 246723

// MaxLearnProgress is one push's worth of the smallest entry,
// {"lessonId":"a","passed":[],"skipsUsed":0,"updatedAt":"2026-01-01T00:00:00Z"} (75 B plus a comma): 4,194,304 / 76.
const MaxLearnProgress = 55188

// MaxPassedSentences caps one lesson's passed sentence ids; a lesson has far fewer sentences.
const MaxPassedSentences = 10000

// MaxSkipsUsed caps a lesson's skip count; the web allows 3 per lesson.
const MaxSkipsUsed = 1000

// Card is the client-compatible persisted vocabulary card.
type Card struct {
	ID     string `json:"id"`
	Front  string `json:"front"`
	Back   string `json:"back"`
	Source struct {
		LessonID   string  `json:"lessonId"`
		SentenceID string  `json:"sentenceId"`
		Word       *string `json:"word"`
	} `json:"source"`
	Fsrs      json.RawMessage `json:"fsrs"`
	UpdatedAt string          `json:"updatedAt"`
	DeletedAt DeletedAt       `json:"deletedAt"`
}

// DeletedAt is a card's required, nullable deletedAt: Present tells a missing field from null.
type DeletedAt struct {
	Present bool
	Value   *string
}

func (d *DeletedAt) UnmarshalJSON(raw []byte) error {
	d.Present = true
	d.Value = nil
	if bytes.Equal(raw, []byte("null")) {
		return nil
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return err
	}
	d.Value = &value
	return nil
}

func (d DeletedAt) MarshalJSON() ([]byte, error) {
	if d.Value == nil {
		return []byte("null"), nil
	}
	return json.Marshal(*d.Value)
}

type PracticeDay struct {
	Date string `json:"date"`
}

type LessonCompletion struct {
	LessonID string `json:"lessonId"`
}

// LearnProgress is one lesson's Learn mode progress: the sentences passed or skipped and the skips used.
type LearnProgress struct {
	LessonID  string   `json:"lessonId"`
	Passed    []string `json:"passed"`
	SkipsUsed int      `json:"skipsUsed"`
	UpdatedAt string   `json:"updatedAt"`
	// When each passed sentence passed, in the order of Passed, and the last Start over. A client that predates them sends neither.
	PassedAt []string `json:"passedAt"`
	ResetAt  *string  `json:"resetAt"`
	// undated marks a row that came without PassedAt.
	undated bool
}

// dated fills in what a client that predates PassedAt left out, as web canonicalLearn does: its sentences passed at UpdatedAt, and an
// empty row is a Start over, the only change that stored one.
func (p LearnProgress) dated() LearnProgress {
	if p.PassedAt == nil {
		p.undated = true
		p.PassedAt = slices.Repeat([]string{p.UpdatedAt}, len(p.Passed))
		if len(p.Passed) == 0 && p.ResetAt == nil {
			p.ResetAt = &p.UpdatedAt
		}
	}
	return p
}

type State struct {
	Cards            []Card             `json:"cards"`
	PracticeDays     []PracticeDay      `json:"practiceDays"`
	LessonCompletion []LessonCompletion `json:"lessonCompletion"`
	LearnProgress    []LearnProgress    `json:"learnProgress"`
}

// Synced is a sync's 200 body: the user's full state and the epoch of the server's copy of it.
type Synced struct {
	State
	SyncEpoch string `json:"syncEpoch"`
}

type User struct {
	ID    string
	Email string
}

type Repository struct {
	conn *db.DB
}

// timestampGrammar is the one wire form the web also accepts: seconds, an optional 1-3 digit fraction, Z.
var timestampGrammar = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$`)

func parseTimestamp(value string) (time.Time, error) {
	if !timestampGrammar.MatchString(value) {
		return time.Time{}, fmt.Errorf("timestamp must be YYYY-MM-DDTHH:MM:SS with an optional 1-3 digit fraction and Z")
	}
	timestamp, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return time.Time{}, err
	}
	if timestamp.Year() < 1 {
		return time.Time{}, fmt.Errorf("timestamp must have year >= 1")
	}
	return timestamp, nil
}

// formatTimestamp renders a stored timestamp in the Z form parseTimestamp and the web accept.
func formatTimestamp(value time.Time) string {
	return value.UTC().Format(time.RFC3339Nano)
}

func New(conn *db.DB) *Repository {
	return &Repository{conn: conn}
}

func (r *Repository) Close() {
	_ = r.conn.Close()
}

func (r *Repository) CreateUser(ctx context.Context, email, passwordHash string) (User, error) {
	// In a transaction, since Laravel reruns a statement outside one after a lost connection: a rerun of a committed
	// insert would report the new user's own email as taken.
	tx, err := r.conn.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin create user transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var user User
	err = tx.QueryRowContext(ctx, `
		INSERT INTO users (email, password_hash)
		VALUES ($1, $2)
		RETURNING id, email
	`, email, passwordHash).Scan(&user.ID, &user.Email)
	if err != nil {
		if db.IsUniqueViolation(err) {
			return User{}, ErrEmailTaken
		}
		return User{}, fmt.Errorf("create user: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit create user: %w", err)
	}
	return user, nil
}

func (r *Repository) GetUserByID(ctx context.Context, userID string) (User, error) {
	var user User
	err := r.conn.QueryRowContext(ctx, `
		SELECT id, email
		FROM users
		WHERE id = $1
	`, userID).Scan(&user.ID, &user.Email)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrUserNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("get user by id: %w", err)
	}
	return user, nil
}

func (r *Repository) GetUserByEmail(ctx context.Context, email string) (User, string, error) {
	var user User
	var passwordHash string
	err := r.conn.QueryRowContext(ctx, `
		SELECT id, email, password_hash
		FROM users
		WHERE email = $1
	`, email).Scan(&user.ID, &user.Email, &passwordHash)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, "", ErrUserNotFound
	}
	if err != nil {
		return User{}, "", fmt.Errorf("get user by email: %w", err)
	}
	return user, passwordHash, nil
}

func (r *Repository) CreateSession(ctx context.Context, userID, tokenHash string, expiresAt time.Time) error {
	tx, err := r.conn.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin create session transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= now()`); err != nil {
		return fmt.Errorf("purge expired sessions: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO sessions (token_hash, user_id, expires_at)
		VALUES ($1, $2, $3)
	`, tokenHash, userID, expiresAt); err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit create session: %w", err)
	}
	return nil
}

// Session is a valid session. Extended reports that this lookup moved ExpiresAt forward.
type Session struct {
	UserID    string
	ExpiresAt time.Time
	Extended  bool
}

// sessionExtendInterval limits rolling extension to at most one UPDATE per session per interval.
const sessionExtendInterval = 24 * time.Hour

func (r *Repository) GetSession(ctx context.Context, tokenHash string) (Session, error) {
	var session Session
	var createdAt, now time.Time
	err := r.conn.QueryRowContext(ctx, `
		SELECT user_id, created_at, expires_at, now()
		FROM sessions
		WHERE token_hash = $1 AND expires_at > now()
	`, tokenHash).Scan(&session.UserID, &createdAt, &session.ExpiresAt, &now)
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrSessionInvalid
	}
	if err != nil {
		return Session{}, fmt.Errorf("get session: %w", err)
	}
	limit := createdAt.Add(auth.SessionMaxLifetime)
	if !now.Before(limit) {
		return Session{}, ErrSessionInvalid
	}
	fresh := now.Add(auth.SessionTTL)
	if fresh.After(limit) {
		fresh = limit
	}
	if fresh.Sub(session.ExpiresAt) <= sessionExtendInterval {
		return session, nil
	}
	if _, err := r.conn.ExecContext(ctx, `UPDATE sessions SET expires_at = $2 WHERE token_hash = $1`, tokenHash, fresh); err != nil {
		return Session{}, fmt.Errorf("extend session: %w", err)
	}
	session.ExpiresAt = fresh
	session.Extended = true
	return session, nil
}

func (r *Repository) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := r.conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash)
	if err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

// SyncState validates the whole input before any write, returning ErrInvalidState when it breaks the wire contract,
// then merges it in one transaction and returns the user's full state.
func (r *Repository) SyncState(ctx context.Context, userID string, in State) (synced Synced, err error) {
	if err := in.validate(); err != nil {
		return Synced{}, err
	}
	// Upserts in key order, so concurrent syncs of one user lock shared rows in the same order and cannot deadlock.
	slices.SortFunc(in.Cards, func(a, b Card) int { return strings.Compare(a.ID, b.ID) })
	slices.SortFunc(in.PracticeDays, func(a, b PracticeDay) int { return strings.Compare(a.Date, b.Date) })
	slices.SortFunc(in.LessonCompletion, func(a, b LessonCompletion) int { return strings.Compare(a.LessonID, b.LessonID) })
	slices.SortFunc(in.LearnProgress, func(a, b LearnProgress) int { return strings.Compare(a.LessonID, b.LessonID) })
	tx, err := r.conn.Begin(ctx)
	if err != nil {
		return Synced{}, fmt.Errorf("begin sync transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
		// Once ctx is done, database/sql may report only that the connection is bad or the transaction ended.
		if err != nil && ctx.Err() != nil && !errors.Is(err, ctx.Err()) {
			err = fmt.Errorf("%w: %w", ctx.Err(), err)
		}
	}()

	if err := syncBatch(ctx, tx, userID, in); err != nil {
		return Synced{}, err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM cards WHERE user_id = $1 AND deleted_at < now() - make_interval(secs => $2)`, userID, TombstoneRetention.Seconds()); err != nil {
		return Synced{}, fmt.Errorf("purge tombstones: %w", err)
	}
	epoch, err := syncEpoch(ctx, tx, userID)
	if err != nil {
		return Synced{}, err
	}

	out, err := readState(ctx, tx, userID)
	if err != nil {
		return Synced{}, err
	}
	if len(out.Cards) > MaxCards {
		return Synced{}, ErrTooManyCards
	}
	if len(out.PracticeDays) > MaxPracticeDays {
		return Synced{}, ErrTooManyPracticeDays
	}
	if len(out.LessonCompletion) > MaxLessonCompletions {
		return Synced{}, ErrTooManyLessonCompletions
	}
	if len(out.LearnProgress) > MaxLearnProgress {
		return Synced{}, ErrTooManyLearnProgress
	}
	if err := tx.Commit(ctx); err != nil {
		return Synced{}, fmt.Errorf("commit sync transaction: %w", err)
	}
	return Synced{State: out, SyncEpoch: epoch}, nil
}

// ponytail: a purged tombstone is forgotten, so an offline edit made before a deletion on another device and synced after the purge brings the card back; upgrade = server-assigned per-card version.
const TombstoneRetention = 180 * 24 * time.Hour

// syncEpoch returns the user's epoch, creating it on first use. A lost row yields a new epoch, which tells each client
// that the server's copy was lost, so it re-pushes its cards instead of deleting the ones the server no longer returns.
func syncEpoch(ctx context.Context, tx *db.DB, userID string) (string, error) {
	if _, err := tx.ExecContext(ctx, `INSERT INTO sync_epochs (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, userID); err != nil {
		return "", fmt.Errorf("create sync epoch: %w", err)
	}
	var epoch string
	if err := tx.QueryRowContext(ctx, `SELECT epoch::text FROM sync_epochs WHERE user_id = $1`, userID).Scan(&epoch); err != nil {
		return "", fmt.Errorf("read sync epoch: %w", err)
	}
	return epoch, nil
}

// ponytail: LWW on device wall-clock updatedAt, so clock skew between devices can pick the wrong write; upgrade = server-assigned per-card version.
// The rule web mergeCard implements: the newer updatedAt wins, and at equal time a tombstone beats a live card. The winner is kept
// whole, except its fsrs, which comes from the copy with more reviews (reps only ever grows), or with the later last review when both
// have as many, so a device that knows less history never wipes it. The upsert therefore also updates when the incoming card loses
// but carries that history.
// ponytail: reviews made apart on two devices don't add up, and the shorter history's are dropped; upgrade = sync a review log.
const incomingWins = `(EXCLUDED.updated_at > cards.updated_at
	OR (EXCLUDED.updated_at = cards.updated_at AND EXCLUDED.deleted_at IS NOT NULL AND cards.deleted_at IS NULL))`

const (
	incomingHistory = `((EXCLUDED.fsrs->>'reps')::numeric, COALESCE((EXCLUDED.fsrs->>'last_review')::timestamptz, '-infinity'))`
	storedHistory   = `((cards.fsrs->>'reps')::numeric, COALESCE((cards.fsrs->>'last_review')::timestamptz, '-infinity'))`
)

// The client only sends locally changed cards, so every request card upserts: the server's row is
// authoritative for anything the client did not touch.
var syncCardSQL = strings.NewReplacer("{wins}", incomingWins, "{incoming}", incomingHistory, "{stored}", storedHistory).Replace(`
	INSERT INTO cards (user_id, id, front, back, lesson_id, sentence_id, word, fsrs, updated_at, deleted_at)
	SELECT $1::uuid, id, front, back, lesson_id, sentence_id, word, fsrs::json, updated_at::timestamptz, deleted_at::timestamptz
	FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])
		WITH ORDINALITY AS incoming (id, front, back, lesson_id, sentence_id, word, fsrs, updated_at, deleted_at, position)
	ORDER BY position
	ON CONFLICT (user_id, id) DO UPDATE SET
		front = CASE WHEN {wins} THEN EXCLUDED.front ELSE cards.front END,
		back = CASE WHEN {wins} THEN EXCLUDED.back ELSE cards.back END,
		lesson_id = CASE WHEN {wins} THEN EXCLUDED.lesson_id ELSE cards.lesson_id END,
		sentence_id = CASE WHEN {wins} THEN EXCLUDED.sentence_id ELSE cards.sentence_id END,
		word = CASE WHEN {wins} THEN EXCLUDED.word ELSE cards.word END,
		fsrs = CASE
			WHEN {incoming} > {stored} THEN EXCLUDED.fsrs
			WHEN {stored} > {incoming} THEN cards.fsrs
			WHEN {wins} THEN EXCLUDED.fsrs
			ELSE cards.fsrs
		END,
		updated_at = CASE WHEN {wins} THEN EXCLUDED.updated_at ELSE cards.updated_at END,
		deleted_at = CASE WHEN {wins} THEN EXCLUDED.deleted_at ELSE cards.deleted_at END
	WHERE {wins} OR {incoming} > {stored}
`)

const syncPracticeDaySQL = `
	INSERT INTO practice_days (user_id, date)
	SELECT $1::uuid, date::date
	FROM unnest($2::text[]) WITH ORDINALITY AS incoming (date, position)
	ORDER BY position
	ON CONFLICT (user_id, date) DO NOTHING
`

const syncLessonSQL = `
	INSERT INTO lesson_completion (user_id, lesson_id)
	SELECT $1::uuid, lesson_id
	FROM unnest($2::text[]) WITH ORDINALITY AS incoming (lesson_id, position)
	ORDER BY position
	ON CONFLICT (user_id, lesson_id) DO NOTHING
`

// mergedPassed yields the sentences of both copies passed after the latest Start over, each at its latest time.
const mergedPassed = `FROM (
			SELECT id, max(at) AS at
			FROM (
				SELECT * FROM unnest(learn_progress.passed, learn_progress.passed_at)
				UNION ALL
				SELECT * FROM unnest(EXCLUDED.passed, EXCLUDED.passed_at)
			) AS copies (id, at)
			GROUP BY id
		) AS merged
		WHERE at > COALESCE(GREATEST(learn_progress.reset_at, EXCLUDED.reset_at), '-infinity')`

// The rule web mergeLearn implements: a sentence passed on either device after the latest Start over stays passed, and the skips are
// the most used on one device since that Start over. The result does not depend on the order devices sync in.
// ponytail: times are device wall clocks, as for cards, so clock skew can put a pass on the wrong side of a Start over.
// Only here, an undated row takes the stored Start over it is newer than, as it can't say which one it follows and its skips would
// never count; so with such rows, the skips can depend on that order.
// passed and passed_at arrive as JSON text, since unnest would flatten an array of arrays.
var syncLearnProgressSQL = strings.ReplaceAll(`
	INSERT INTO learn_progress (user_id, lesson_id, passed, skips_used, updated_at, passed_at, reset_at)
	SELECT $1::uuid, lesson_id,
		ARRAY(SELECT id FROM json_array_elements_text(passed::json) WITH ORDINALITY AS sentence (id, place) ORDER BY place),
		skips_used, updated_at::timestamptz,
		ARRAY(SELECT at::timestamptz FROM json_array_elements_text(passed_at::json) WITH ORDINALITY AS sentence (at, place) ORDER BY place),
		COALESCE(reset_at::timestamptz, (
			SELECT stored.reset_at FROM learn_progress AS stored
			WHERE incoming.undated AND stored.user_id = $1::uuid AND stored.lesson_id = incoming.lesson_id
				AND stored.reset_at < incoming.updated_at::timestamptz
		))
	FROM unnest($2::text[], $3::text[], $4::integer[], $5::text[], $6::text[], $7::text[], $8::boolean[])
		WITH ORDINALITY AS incoming (lesson_id, passed, skips_used, updated_at, passed_at, reset_at, undated, position)
	ORDER BY position
	ON CONFLICT (user_id, lesson_id) DO UPDATE SET
		passed = ARRAY(SELECT id {merged} ORDER BY at, id),
		passed_at = ARRAY(SELECT at {merged} ORDER BY at, id),
		skips_used = CASE
			WHEN EXCLUDED.reset_at IS NOT DISTINCT FROM learn_progress.reset_at THEN GREATEST(EXCLUDED.skips_used, learn_progress.skips_used)
			WHEN COALESCE(EXCLUDED.reset_at, '-infinity') > COALESCE(learn_progress.reset_at, '-infinity') THEN EXCLUDED.skips_used
			ELSE learn_progress.skips_used
		END,
		reset_at = GREATEST(EXCLUDED.reset_at, learn_progress.reset_at),
		updated_at = GREATEST(EXCLUDED.updated_at, learn_progress.updated_at)
	WHERE (EXCLUDED.passed, EXCLUDED.passed_at, EXCLUDED.skips_used, EXCLUDED.reset_at, EXCLUDED.updated_at)
		IS DISTINCT FROM (learn_progress.passed, learn_progress.passed_at, learn_progress.skips_used, learn_progress.reset_at, learn_progress.updated_at)
`, "{merged}", mergedPassed)

// syncBatch upserts an already validated, sorted State on tx with one statement per list.
func syncBatch(ctx context.Context, tx *db.DB, userID string, in State) error {
	if err := syncRows(ctx, tx, "card", syncCardSQL, in.Cards, func(card Card) string { return card.ID }, func(cards []Card) []any {
		return []any{
			userID,
			column(cards, func(card Card) string { return card.ID }),
			column(cards, func(card Card) string { return card.Front }),
			column(cards, func(card Card) string { return card.Back }),
			column(cards, func(card Card) string { return card.Source.LessonID }),
			column(cards, func(card Card) string { return card.Source.SentenceID }),
			column(cards, func(card Card) string { return *card.Source.Word }),
			column(cards, func(card Card) string { return string(card.Fsrs) }),
			column(cards, func(card Card) string { return card.UpdatedAt }),
			column(cards, func(card Card) *string { return card.DeletedAt.Value }),
		}
	}); err != nil {
		return err
	}
	date := func(practiceDay PracticeDay) string { return practiceDay.Date }
	if err := syncRows(ctx, tx, "practice day", syncPracticeDaySQL, in.PracticeDays, date, func(practiceDays []PracticeDay) []any {
		return []any{userID, column(practiceDays, date)}
	}); err != nil {
		return err
	}
	lessonID := func(completion LessonCompletion) string { return completion.LessonID }
	if err := syncRows(ctx, tx, "lesson", syncLessonSQL, in.LessonCompletion, lessonID, func(completions []LessonCompletion) []any {
		return []any{userID, column(completions, lessonID)}
	}); err != nil {
		return err
	}
	learnProgress := column(in.LearnProgress, LearnProgress.dated)
	return syncRows(ctx, tx, "learn progress", syncLearnProgressSQL, learnProgress, func(progress LearnProgress) string { return progress.LessonID }, func(progress []LearnProgress) []any {
		return []any{
			userID,
			column(progress, func(progress LearnProgress) string { return progress.LessonID }),
			column(progress, func(progress LearnProgress) string {
				passed, _ := json.Marshal(progress.Passed) // a []string always marshals
				return string(passed)
			}),
			column(progress, func(progress LearnProgress) int { return progress.SkipsUsed }),
			column(progress, func(progress LearnProgress) string { return progress.UpdatedAt }),
			column(progress, func(progress LearnProgress) string {
				passedAt, _ := json.Marshal(progress.PassedAt)
				return string(passedAt)
			}),
			column(progress, func(progress LearnProgress) *string { return progress.ResetAt }),
			column(progress, func(progress LearnProgress) bool { return progress.undated }),
		}
	})
}

func column[T, V any](rows []T, value func(T) V) []V {
	values := make([]V, len(rows))
	for i, row := range rows {
		values[i] = value(row)
	}
	return values
}

// syncRows runs query once for all rows. When Postgres refuses it, syncRows halves the rows down to the first one
// refused, so the error names it; the caller then rolls back.
func syncRows[T any](ctx context.Context, tx *db.DB, kind, query string, rows []T, key func(T) string, args func([]T) []any) error {
	if len(rows) == 0 {
		return nil
	}
	run := func(rows []T) error {
		savepoint, err := tx.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := savepoint.ExecContext(ctx, query, args(rows)...); err != nil {
			_ = savepoint.Rollback(ctx)
			return err
		}
		return savepoint.Commit(ctx)
	}
	err := run(rows)
	if err == nil {
		return nil
	}
	for len(rows) > 1 && ctx.Err() == nil {
		half := len(rows) / 2
		if run(rows[:half]) != nil {
			rows = rows[:half]
		} else {
			rows = rows[half:]
		}
	}
	return fmt.Errorf("sync %s %q: %w", kind, key(rows[0]), err)
}

func readState(ctx context.Context, tx *db.DB, userID string) (State, error) {
	cards, err := readCards(ctx, tx, userID)
	if err != nil {
		return State{}, err
	}
	practiceDays, err := readPracticeDays(ctx, tx, userID)
	if err != nil {
		return State{}, err
	}
	lessonCompletion, err := readLessonCompletion(ctx, tx, userID)
	if err != nil {
		return State{}, err
	}
	learnProgress, err := readLearnProgress(ctx, tx, userID)
	if err != nil {
		return State{}, err
	}
	return State{
		Cards:            cards,
		PracticeDays:     practiceDays,
		LessonCompletion: lessonCompletion,
		LearnProgress:    learnProgress,
	}, nil
}

func readCards(ctx context.Context, tx *db.DB, userID string) ([]Card, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT id, front, back, lesson_id, sentence_id, word, fsrs, updated_at, deleted_at
		FROM cards
		WHERE user_id = $1
		ORDER BY id
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list cards: %w", err)
	}
	defer rows.Close()

	cards := make([]Card, 0)
	for rows.Next() {
		var card Card
		var updatedAt time.Time
		var deletedAt *time.Time
		if err := rows.Scan(
			&card.ID,
			&card.Front,
			&card.Back,
			&card.Source.LessonID,
			&card.Source.SentenceID,
			&card.Source.Word,
			(*[]byte)(&card.Fsrs),
			&updatedAt,
			&deletedAt,
		); err != nil {
			return nil, fmt.Errorf("scan card: %w", err)
		}
		card.UpdatedAt = formatTimestamp(updatedAt)
		card.DeletedAt.Present = true
		if deletedAt != nil {
			value := formatTimestamp(*deletedAt)
			card.DeletedAt.Value = &value
		}
		cards = append(cards, card)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate cards: %w", err)
	}
	return cards, nil
}

func readPracticeDays(ctx context.Context, tx *db.DB, userID string) ([]PracticeDay, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT date
		FROM practice_days
		WHERE user_id = $1
		ORDER BY date
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list practice days: %w", err)
	}
	defer rows.Close()

	practiceDays := make([]PracticeDay, 0)
	for rows.Next() {
		var date time.Time
		if err := rows.Scan(&date); err != nil {
			return nil, fmt.Errorf("scan practice day: %w", err)
		}
		practiceDays = append(practiceDays, PracticeDay{Date: date.Format("2006-01-02")})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate practice days: %w", err)
	}
	return practiceDays, nil
}

func readLessonCompletion(ctx context.Context, tx *db.DB, userID string) ([]LessonCompletion, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT lesson_id
		FROM lesson_completion
		WHERE user_id = $1
		ORDER BY lesson_id
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list completed lessons: %w", err)
	}
	defer rows.Close()

	lessonCompletion := make([]LessonCompletion, 0)
	for rows.Next() {
		var completion LessonCompletion
		if err := rows.Scan(&completion.LessonID); err != nil {
			return nil, fmt.Errorf("scan completed lesson: %w", err)
		}
		lessonCompletion = append(lessonCompletion, completion)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate completed lessons: %w", err)
	}
	return lessonCompletion, nil
}

func readLearnProgress(ctx context.Context, tx *db.DB, userID string) ([]LearnProgress, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT lesson_id, passed, skips_used, updated_at, passed_at, reset_at
		FROM learn_progress
		WHERE user_id = $1
		ORDER BY lesson_id
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list learn progress: %w", err)
	}
	defer rows.Close()

	types := pgtype.NewMap()
	learnProgress := make([]LearnProgress, 0)
	for rows.Next() {
		var progress LearnProgress
		var updatedAt time.Time
		var passedAt []time.Time
		var resetAt *time.Time
		if err := rows.Scan(&progress.LessonID, types.SQLScanner(&progress.Passed), &progress.SkipsUsed, &updatedAt, types.SQLScanner(&passedAt), &resetAt); err != nil {
			return nil, fmt.Errorf("scan learn progress: %w", err)
		}
		if progress.Passed == nil {
			progress.Passed = []string{}
		}
		progress.UpdatedAt = formatTimestamp(updatedAt)
		progress.PassedAt = column(passedAt, formatTimestamp)
		if resetAt != nil {
			value := formatTimestamp(*resetAt)
			progress.ResetAt = &value
		}
		learnProgress = append(learnProgress, progress)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate learn progress: %w", err)
	}
	return learnProgress, nil
}
