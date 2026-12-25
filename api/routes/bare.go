package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"app/handlers"
)

// Bare registers the API at the root path. The server's request deadline replaces Laravel's route timeout, and each
// handler reads its own body, so neither Laravel's field limit nor its JSON parsing applies.
func Bare(route *routing.Router, _ *config.Config) {
	api := route.Timeout(0).Limits(web.Limits{Fields: web.NoLimit}).Middleware(web.MiddlewareFunc(handlers.KeepBody))
	api.Get("/healthz", handlers.Healthz)
	api.Get("/lessons", handlers.Lessons)
	api.Get("/lessons/{id}", handlers.Lesson)
	api.Post("/signup", handlers.Signup).Limits(web.Limits{Body: handlers.AuthBodyMaxBytes})
	api.Post("/login", handlers.Login).Limits(web.Limits{Body: handlers.AuthBodyMaxBytes})
	api.Post("/logout", handlers.Logout)

	account := api.Middleware(web.MiddlewareFunc(handlers.Authenticate))
	account.Get("/me", handlers.Me)
	account.Post("/sync", handlers.Sync).Limits(web.Limits{Body: handlers.SyncBodyMaxBytes})
}
