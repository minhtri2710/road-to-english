package main

import (
	"net/http"
	"strconv"
	"testing"

	"app/bootstrap"
	"app/internal/testdb"
)

func newTestHandlerWithEnv(t *testing.T, env map[string]string) http.Handler {
	t.Helper()
	var dsn string
	testdb.Open(t, func(scoped string) { dsn = scoped })
	return newTestAppWithEnv(t, dsn, bootstrap.Options(), env)
}

func TestTrustedProxyLimitsEachClient(t *testing.T) {
	handler := newTestHandlerWithEnv(t, map[string]string{"TRUSTED_PROXIES": "10.0.0.0/8, 192.0.2.1"})
	from := func(remoteAddr, client string) int {
		return doAuthFrom(handler, "/login", `{}`, remoteAddr, http.Header{"X-Forwarded-For": {client}}).Code
	}
	for i := 0; i < ipAttemptLimit; i++ {
		// The client can prepend anything; the address the proxy appended counts.
		if code := from("10.1.2.3:1000", "192.0.2."+strconv.Itoa(100+i)+", 203.0.113.1"); code != http.StatusBadRequest {
			t.Fatalf("request %d status = %d, want 400", i, code)
		}
	}
	if code := from("192.0.2.1:1000", "203.0.113.1"); code != http.StatusTooManyRequests {
		t.Fatalf("same client through another trusted proxy status = %d, want 429", code)
	}
	if code := from("10.1.2.3:1000", "203.0.113.2"); code != http.StatusBadRequest {
		t.Fatalf("another client status = %d, want 400", code)
	}
}

func TestSessionCookieSecure(t *testing.T) {
	proxied := map[string]string{"TRUSTED_PROXIES": "10.0.0.0/8"}
	for _, test := range []struct {
		name       string
		env        map[string]string
		remoteAddr string
		want       bool
	}{
		{name: "https at a trusted proxy", env: proxied, remoteAddr: "10.1.2.3:1000", want: true},
		{name: "forwarded header from an untrusted peer", env: proxied, remoteAddr: "203.0.113.1:1000", want: false},
		{name: "SESSION_SECURE_COOKIE=true", env: map[string]string{"SESSION_SECURE_COOKIE": "true"}, remoteAddr: "203.0.113.1:1000", want: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			handler := newTestHandlerWithEnv(t, test.env)
			response := doAuthFrom(handler, "/signup", `{"email":"secure@example.com","password":"correct horse"}`, test.remoteAddr, http.Header{"X-Forwarded-Proto": {"https"}})
			if response.Code != http.StatusOK {
				t.Fatalf("signup status = %d, body = %s", response.Code, response.Body.String())
			}
			if got := responseCookie(t, response).Secure; got != test.want {
				t.Fatalf("Secure = %v, want %v", got, test.want)
			}
		})
	}
}
