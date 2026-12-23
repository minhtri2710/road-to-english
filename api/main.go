package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/db"

	"app/bootstrap"
)

// requestTimeout is 5 s under WriteTimeout so a timed-out handler can still write its error.
const requestTimeout = 25 * time.Second

func withRequestTimeout(next http.Handler, timeout time.Duration) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), timeout)
		defer cancel()
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func newServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           withRequestTimeout(handler, requestTimeout),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
}

// serve replaces Laravel's serve command, whose server has no read or write timeout.
func serve() error {
	app, err := laravel.New(bootstrap.Options())
	if err != nil {
		return err
	}
	defer app.Close()

	cfg := app.Config()
	if cfg.Database.URL == "" {
		return errors.New("DATABASE_URL must be set")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// Laravel connects on first use; a wrong DATABASE_URL should stop the server from starting.
	if err := db.From(app.Context(ctx)).Pool().PingContext(ctx); err != nil {
		return fmt.Errorf("connect to database: %w", err)
	}
	server := newServer(net.JoinHostPort(cfg.Server.Host, strconv.Itoa(cfg.Server.Port)), app)
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	log.Printf("API server listening on %s", server.Addr)
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}

	// A second signal ends the process at once.
	stop()
	deadline, cancel := context.WithTimeout(context.Background(), cfg.Server.ShutdownTimeout)
	defer cancel()
	return server.Shutdown(deadline)
}

// servesHTTP reports whether args run Laravel's serve command, its default when they name no other.
func servesHTTP(args []string) bool {
	for _, arg := range args {
		if arg == "-h" || arg == "-help" || arg == "--help" {
			return false
		}
		if !strings.HasPrefix(arg, "-") {
			return arg == "serve"
		}
	}
	return true
}

func main() {
	args := os.Args[1:]
	if !servesHTTP(args) {
		laravel.Run(bootstrap.Options())
		return
	}
	if len(args) > 1 || len(args) == 1 && args[0] != "serve" {
		log.Fatal("serve takes no options: set SERVER_HOST and SERVER_PORT")
	}
	if err := serve(); err != nil {
		log.Fatal(err)
	}
}
