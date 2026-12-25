package handlers

import (
	"errors"
	"net/http"

	"go.laravel.com/web"

	"app/internal/storage"
	"app/services"
)

// SyncBodyMaxBytes bounds one push of changed cards and progress; the server returns the full account state.
const SyncBodyMaxBytes int64 = 4 * 1024 * 1024

func Sync(r *web.Request) *web.Response {
	owner := r.Header.Get("X-RTE-Sync-Owner")
	if owner == "" {
		return web.Abortf(http.StatusBadRequest, "missing sync owner")
	}
	if owner != requestUserID(r) {
		return web.Abortf(http.StatusConflict, "sync owner mismatch")
	}
	var input storage.State
	if err := decodeJSONBody(r, &input, "invalid sync state"); err != nil {
		return web.Fail(err)
	}
	state, err := services.From(r).Repo.SyncState(r, requestUserID(r), input)
	switch {
	case errors.Is(err, storage.ErrInvalidState):
		return web.Abortf(http.StatusBadRequest, "invalid sync state")
	case errors.Is(err, storage.ErrTooManyCards):
		return web.Abortf(http.StatusRequestEntityTooLarge, "too many cards")
	case errors.Is(err, storage.ErrTooManyPracticeDays):
		return web.Abortf(http.StatusRequestEntityTooLarge, "too many practice days")
	case errors.Is(err, storage.ErrTooManyLessonCompletions):
		return web.Abortf(http.StatusRequestEntityTooLarge, "too many lesson completions")
	case errors.Is(err, storage.ErrTooManyLearnProgress):
		return web.Abortf(http.StatusRequestEntityTooLarge, "too many learn progress entries")
	case err != nil:
		return web.Abort(http.StatusInternalServerError)
	}
	return jsonResponse(http.StatusOK, state)
}
