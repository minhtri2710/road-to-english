package handlers

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"

	"go.laravel.com/web"
)

// jsonResponse encodes with encoding/json: web.JSON's v2 encoder orders map keys at random and escapes differently.
func jsonResponse(status int, value any) *web.Response {
	var body bytes.Buffer
	if err := json.NewEncoder(&body).Encode(value); err != nil {
		return web.Fail(err)
	}
	return &web.Response{Status: status, Header: http.Header{"Content-Type": {"application/json"}}, Body: body.Bytes()}
}

// RenderError gives every error response, Laravel's own included, the body {"error": message}. It keeps the headers of
// res, such as Allow and Retry-After.
func RenderError(_ *web.Request, res *web.Response, err error) *web.Response {
	message := strings.ToLower(http.StatusText(res.Status))
	if chosen, ok := errors.AsType[*web.Error](err); ok && chosen.Message != "" {
		message = chosen.Message
	}
	if res.Status == http.StatusNotFound || res.Status == http.StatusMethodNotAllowed {
		// net/http's router sent this with its own 404 and 405.
		res.WithHeader("X-Content-Type-Options", "nosniff")
	}
	return res.WithBody(jsonResponse(res.Status, map[string]string{"error": message}))
}

// KeepBody leaves the request body for decodeJSONBody: Laravel would otherwise parse it before the handler runs.
func KeepBody(r *web.Request, next web.Next) *web.Response {
	route := r.Route()
	route.Standard = true
	r.SetRoute(route)
	return next(r)
}

func decodeJSONBody(r *web.Request, dst any, invalidMessage string) error {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		return web.Errorf(http.StatusUnsupportedMediaType, "unsupported media type")
	}

	decodeError := func(err error) error {
		if web.StatusOf(err) == http.StatusRequestEntityTooLarge {
			return web.Errorf(http.StatusRequestEntityTooLarge, "request body too large")
		}
		return &web.Error{Status: http.StatusBadRequest, Message: invalidMessage}
	}
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(dst); err != nil {
		return decodeError(err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return decodeError(err)
	}
	return nil
}
