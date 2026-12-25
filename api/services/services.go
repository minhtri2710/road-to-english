package services

import (
	"context"
	"fmt"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/db"

	"app/internal/auth"
	"app/internal/library"
	"app/internal/storage"
)

const DefaultCORSOrigin = "http://localhost:5173"

type Services struct {
	Library    *library.Store
	Repo       *storage.Repository
	Limiter    *auth.Limiter
	CORSOrigin string
	// SecureCookie is SESSION_SECURE_COOKIE; unset, the session cookie is Secure when the request came over HTTPS.
	SecureCookie config.Secure
}

func New(env *config.Env, app *laravel.App) Services {
	store, err := library.LoadSeed()
	if err != nil {
		panic(fmt.Errorf("load lesson library: %w", err))
	}
	return Services{
		Library:      store,
		Repo:         storage.New(db.From(app.Context(context.Background()))),
		Limiter:      auth.NewLimiter(time.Now),
		CORSOrigin:   env.String("CORS_ORIGIN", DefaultCORSOrigin),
		SecureCookie: app.Config().Session.Secure,
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
