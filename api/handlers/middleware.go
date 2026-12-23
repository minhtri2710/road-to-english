package handlers

import (
	"net/http"
	"net/url"
	"path"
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

// PlainRequest keeps net/http's reading of a request where Laravel's differs: a path such as //lessons redirects to its
// clean form, a trailing slash (which Laravel's kernel has already trimmed from r.URL) makes a path unknown, and the
// Precognition header means nothing.
func PlainRequest(r *web.Request, next web.Next) *web.Response {
	requested, err := url.ParseRequestURI(r.RequestURI)
	if err != nil {
		return web.Abort(http.StatusBadRequest)
	}
	sent := requested.EscapedPath()
	clean := path.Clean("/" + sent)
	if strings.HasSuffix(sent, "/") && clean != "/" {
		clean += "/"
	}
	if clean != sent {
		target := url.URL{Path: clean, RawQuery: requested.RawQuery}
		return (&web.Response{Status: http.StatusTemporaryRedirect, Header: http.Header{}}).
			WithHeader("Content-Type", "application/json").
			WithHeader("Location", target.String())
	}
	if strings.HasSuffix(sent, "/") {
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
