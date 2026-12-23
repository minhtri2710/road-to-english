package handlers

import (
	"net/http"
	"strings"

	"go.laravel.com/web"

	"app/services"
)

// CORS answers CORS only for the configured origin. Every response varies by Origin; a request from any other origin,
// preflight included, is served as a plain request without CORS headers.
func CORS(r *web.Request, next web.Next) *web.Response {
	origin := services.From(r).CORSOrigin
	if r.Header.Get("Origin") != origin {
		return varyByOrigin(serve(r, next))
	}
	var res *web.Response
	if r.Method == http.MethodOptions {
		res = web.NoContent().
			WithHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS").
			WithHeader("Access-Control-Allow-Headers", "Content-Type, X-RTE-Sync-Owner")
	} else {
		// The web app reads the wait on a 429.
		res = serve(r, next).WithHeader("Access-Control-Expose-Headers", "Retry-After")
	}
	return varyByOrigin(res).
		WithHeader("Access-Control-Allow-Origin", origin).
		WithHeader("Access-Control-Allow-Credentials", "true")
}

// PlainRequest undoes two Laravel conveniences the API never had: it answers a path with a trailing slash as unknown,
// where Laravel's kernel has already trimmed the slash, and it ignores the Precognition header.
func PlainRequest(r *web.Request, next web.Next) *web.Response {
	if path, _, _ := strings.Cut(r.RequestURI, "?"); strings.HasSuffix(path, "/") {
		return web.Abort(http.StatusNotFound)
	}
	r.Header.Del("Precognition")
	return next(r)
}

func varyByOrigin(res *web.Response) *web.Response {
	res.Header.Add("Vary", "Origin")
	return res
}

// serve refuses OPTIONS on a known path, which no route accepts but Laravel's router answers with an empty 200.
func serve(r *web.Request, next web.Next) *web.Response {
	res := next(r)
	if r.Method == http.MethodOptions && res.Status == http.StatusOK {
		return RenderError(r, res.WithStatus(http.StatusMethodNotAllowed), nil)
	}
	return res
}
