package bootstrap

import (
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/db/postgres"
	"go.laravel.com/web"

	"app/database/migrations"
	"app/handlers"
	"app/routes"
	"app/services"
)

func Options() laravel.Options {
	// Laravel runs Configure before Middleware, which receives no environment of its own.
	var proxies []string
	return laravel.Options{
		Configure: func(cfg *config.Config, env *config.Env) {
			configure(cfg, env)
			proxies = env.List("TRUSTED_PROXIES")
		},
		Routes: laravel.Routes{Bare: routes.Bare},
		Middleware: func(m *laravel.Middleware, cfg *config.Config) {
			stack(m, cfg)
			if len(proxies) > 0 {
				m.Proxies = proxies
			}
		},
		Errors:     web.Errors{Respond: handlers.RenderError},
		Drivers:    []db.Driver{postgres.Driver},
		Migrations: migrations.All,
		Services:   laravel.BuildServices(services.New),
	}
}

func configure(cfg *config.Config, env *config.Env) {
	// The API keeps its own defaults: port 8080 on every interface.
	cfg.Server.Host = env.String("SERVER_HOST")
	if _, set := env.Lookup("SERVER_PORT"); !set {
		cfg.Server.Port = 8080
	}
	// The API stores no files. Laravel needs a default disk, but its own would answer under /storage.
	cfg.Filesystems.Disks = map[string]config.Disk{"local": config.LocalDisk{Root: "storage/app/private"}}
	cfg.Filesystems.Default = "local"
}

// stack replaces Laravel's defaults: trimming would change card text and passwords, and TrustHosts would refuse the
// API's own host names in production, where no response is built from the Host header.
func stack(m *laravel.Middleware, _ *config.Config) {
	m.Global = web.Stack{web.MiddlewareFunc(handlers.CORS), web.MiddlewareFunc(handlers.PlainRequest)}
}
