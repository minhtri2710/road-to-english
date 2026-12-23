package handlers

import (
	"net/http"

	"go.laravel.com/web"

	"app/services"
)

func Healthz(*web.Request) *web.Response {
	return jsonResponse(http.StatusOK, map[string]string{"status": "ok"})
}

func Lessons(r *web.Request) *web.Response {
	return jsonResponse(http.StatusOK, services.From(r).Library.Summaries())
}

func Lesson(r *web.Request) *web.Response {
	lesson, ok := services.From(r).Library.Lesson(r.PathValue("id"))
	if !ok {
		return web.Abort(http.StatusNotFound)
	}
	return jsonResponse(http.StatusOK, lesson)
}
