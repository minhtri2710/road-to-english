package handlers

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"go.laravel.com/config"
	"go.laravel.com/web"

	"app/internal/auth"
	"app/internal/storage"
	"app/services"
)

const SessionCookieName = "session"

const AuthBodyMaxBytes int64 = 4 * 1024

type contextKey string

const userIDContextKey contextKey = "userID"

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func Signup(r *web.Request) *web.Response {
	repo := services.From(r).Repo
	if err := services.From(r).Limiter.AllowIP(r.IPNetwork()); err != nil {
		return web.Fail(err)
	}
	credentials, err := decodeCredentials(r)
	if err != nil {
		return web.Fail(err)
	}
	if !storage.ValidKey(credentials.Email) {
		return web.Abortf(http.StatusBadRequest, "invalid email")
	}
	passwordHash, err := auth.HashPassword(credentials.Password)
	switch {
	case errors.Is(err, auth.ErrPasswordTooShort):
		return web.Abortf(http.StatusBadRequest, "password too short")
	case errors.Is(err, auth.ErrPasswordTooLong):
		return web.Abortf(http.StatusBadRequest, "password too long")
	case err != nil:
		return web.Abort(http.StatusInternalServerError)
	}
	user, err := repo.CreateUser(r, credentials.Email, passwordHash)
	if err != nil {
		if errors.Is(err, storage.ErrEmailTaken) {
			return web.Abortf(http.StatusConflict, "email already registered")
		}
		return web.Abort(http.StatusInternalServerError)
	}
	return startSession(r, repo, user)
}

func Login(r *web.Request) *web.Response {
	repo, limiter := services.From(r).Repo, services.From(r).Limiter
	if err := limiter.AllowIP(r.IPNetwork()); err != nil {
		return web.Fail(err)
	}
	credentials, err := decodeCredentials(r)
	if err != nil {
		return web.Fail(err)
	}
	if !validLoginCredentials(credentials) {
		return web.Abortf(http.StatusBadRequest, "invalid credentials")
	}
	reserved, err := limiter.AllowAccount(r.IPNetwork(), credentials.Email)
	if err != nil {
		return web.Fail(err)
	}
	user, passwordHash, err := repo.GetUserByEmail(r, credentials.Email)
	if err != nil {
		if errors.Is(err, storage.ErrUserNotFound) {
			auth.CheckDummyPassword(credentials.Password)
			return web.Abortf(http.StatusUnauthorized, "invalid email or password")
		}
		limiter.Release(r.IPNetwork(), credentials.Email, reserved)
		return web.Abort(http.StatusInternalServerError)
	}
	if !auth.CheckPassword(passwordHash, credentials.Password) {
		return web.Abortf(http.StatusUnauthorized, "invalid email or password")
	}
	limiter.ClearFailures(r.IPNetwork(), credentials.Email, reserved)
	return startSession(r, repo, user)
}

func Logout(r *web.Request) *web.Response {
	if token := r.CookieValue(SessionCookieName); token != "" {
		if err := services.From(r).Repo.DeleteSession(r, auth.HashSessionToken(token)); err != nil {
			return web.Abort(http.StatusInternalServerError)
		}
	}
	return web.NoContent().WithCookie(sessionCookie(r, "", time.Unix(1, 0), -1))
}

func Me(r *web.Request) *web.Response {
	user, err := services.From(r).Repo.GetUserByID(r, requestUserID(r))
	if err != nil {
		if errors.Is(err, storage.ErrUserNotFound) {
			return web.Abort(http.StatusUnauthorized)
		}
		return web.Abort(http.StatusInternalServerError)
	}
	return userResponse(user)
}

// decodeCredentials reads the credentials and normalizes the email.
func decodeCredentials(r *web.Request) (credentials, error) {
	var input credentials
	if err := decodeJSONBody(r, &input, "invalid credentials"); err != nil {
		return credentials{}, err
	}
	input.Email = normalizeEmail(input.Email)
	return input, nil
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func validLoginCredentials(input credentials) bool {
	return storage.ValidKey(input.Email) && len(input.Password) > 0 && len(input.Password) <= auth.MaxPasswordBytes
}

// userResponse encodes a map, whose sorted keys keep the body {"email":...,"id":...} byte for byte.
func userResponse(user storage.User) *web.Response {
	return jsonResponse(http.StatusOK, map[string]string{"id": user.ID, "email": user.Email})
}

func startSession(r *web.Request, repo *storage.Repository, user storage.User) *web.Response {
	rawToken, tokenHash := auth.NewSessionToken()
	expiresAt := time.Now().Add(auth.SessionTTL)
	if err := repo.CreateSession(r, user.ID, tokenHash, expiresAt); err != nil {
		return web.Abort(http.StatusInternalServerError)
	}
	return userResponse(user).WithCookie(sessionCookie(r, rawToken, expiresAt, int(auth.SessionTTL/time.Second)))
}

// sessionCookie is the one session cookie shape; logout clears it with an empty value and maxAge -1.
func sessionCookie(r *web.Request, value string, expiresAt time.Time, maxAge int) *http.Cookie {
	secure := services.From(r).SecureCookie
	return &http.Cookie{
		Name:     SessionCookieName,
		Value:    value,
		Path:     "/",
		Expires:  expiresAt,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   secure == config.SecureAlways || secure == config.SecureAuto && r.IsSecure(),
		SameSite: http.SameSiteLaxMode,
	}
}

// Authenticate is the middleware for routes that need a session.
func Authenticate(r *web.Request, next web.Next) *web.Response {
	token := r.CookieValue(SessionCookieName)
	if token == "" {
		return web.Abort(http.StatusUnauthorized)
	}
	session, err := services.From(r).Repo.GetSession(r, auth.HashSessionToken(token))
	if err != nil {
		if errors.Is(err, storage.ErrSessionInvalid) {
			return web.Abort(http.StatusUnauthorized)
		}
		return web.Abort(http.StatusInternalServerError)
	}
	res := next(WithUserID(r, session.UserID))
	if session.Extended {
		res.WithCookie(sessionCookie(r, token, session.ExpiresAt, int(time.Until(session.ExpiresAt)/time.Second)))
	}
	return res
}

// WithUserID returns r carrying the session's user id.
func WithUserID(r *web.Request, userID string) *web.Request {
	return r.WithContext(context.WithValue(r.Context(), userIDContextKey, userID))
}

// requestUserID is the session's user id; only handlers behind Authenticate call it, which always sets it.
func requestUserID(r *web.Request) string {
	return r.Value(userIDContextKey).(string)
}
