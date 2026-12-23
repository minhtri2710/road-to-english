package auth

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"go.laravel.com/web"
)

type testClock struct {
	now time.Time
}

func newTestClock(now time.Time) *testClock {
	return &testClock{now: now}
}

func (c *testClock) Now() time.Time {
	return c.now
}

func (c *testClock) Advance(d time.Duration) {
	c.now = c.now.Add(d)
}

func assertTooManyAttempts(t *testing.T, err error, maxRetryAfter int) {
	t.Helper()
	refused, ok := errors.AsType[*web.Error](err)
	if !ok || refused.Status != http.StatusTooManyRequests || refused.Message != "too many attempts" {
		t.Fatalf("error = %#v, want 429 too many attempts", err)
	}
	retryAfter, err := strconv.Atoi(refused.Header.Get("Retry-After"))
	if err != nil || retryAfter < 1 || retryAfter > maxRetryAfter {
		t.Fatalf("Retry-After = %q, want 1..%d", refused.Header.Get("Retry-After"), maxRetryAfter)
	}
}

func TestAuthLimiterMapCapacityPolicies(t *testing.T) {
	clock := newTestClock(time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC))
	fill := func(windows map[string]*limitWindow, start time.Time) {
		for i := 0; i < LimiterMaxEntries; i++ {
			windows["filler-"+strconv.Itoa(i)] = &limitWindow{start: start, count: 1}
		}
	}
	request := httptest.NewRequest(http.MethodPost, "/login", nil)
	request.RemoteAddr = "203.0.113.1:1000"

	t.Run("live IP entries fail closed", func(t *testing.T) {
		limiter := NewLimiter(clock.Now)
		fill(limiter.ips, clock.Now())
		err := limiter.AllowIP(request)
		if err == nil {
			t.Fatal("AllowIP() admitted a new IP with a full live map")
		}
		assertTooManyAttempts(t, err, 60)
	})

	t.Run("live pair entries fail open", func(t *testing.T) {
		limiter := NewLimiter(clock.Now)
		fill(limiter.pairs, clock.Now())
		reserved, err := limiter.AllowAccount(request, "fresh@example.com")
		if err != nil || reserved.pair != nil || reserved.account == nil || reserved.account.count != 1 {
			t.Fatalf("reservation = %#v, error = %v; want pair skipped and account counted", reserved, err)
		}
		limiter.ClearFailures(request, "fresh@example.com", reserved)
		if reserved.account.count != 0 {
			t.Fatalf("account count after success = %d, want 0", reserved.account.count)
		}
	})

	t.Run("live account entries fail open", func(t *testing.T) {
		limiter := NewLimiter(clock.Now)
		fill(limiter.accounts, clock.Now())
		other := limiter.accounts["filler-0"]
		reserved, err := limiter.AllowAccount(request, "second@example.com")
		if err != nil || reserved.account != nil {
			t.Fatalf("full account map: error = %v, reservation = %#v; want allowed with no account reservation", err, reserved)
		}
		limiter.ClearFailures(request, "second@example.com", reserved)
		if other.count != 1 {
			t.Fatalf("an unrecorded reservation changed another account: count %d", other.count)
		}
	})

	t.Run("expired IP entries are swept and admit", func(t *testing.T) {
		limiter := NewLimiter(clock.Now)
		fill(limiter.ips, clock.Now().Add(-IPAttemptWindow))
		if err := limiter.AllowIP(request); err != nil {
			t.Fatal("AllowIP() refused after all full-map entries expired")
		}
		if _, exists := limiter.ips["filler-0"]; exists {
			t.Fatal("expired filler entry remains after admit sweep")
		}
		if limiter.ips[ipKey(request)] == nil {
			t.Fatal("new IP entry was not admitted after the sweep")
		}
	})
}

func TestAuthLimiterSuccessDoesNotReturnASlotFromAnExpiredWindow(t *testing.T) {
	clock := newTestClock(time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC))
	limiter := NewLimiter(clock.Now)
	req := httptest.NewRequest(http.MethodPost, "/login", nil)
	req.RemoteAddr = "203.0.113.1:1000"
	stale, err := limiter.AllowAccount(req, "a@example.com")
	if err != nil {
		t.Fatal("first attempt refused")
	}
	clock.Advance(LoginFailureWindow)
	other := httptest.NewRequest(http.MethodPost, "/login", nil)
	other.RemoteAddr = "203.0.113.2:1000"
	fresh, err := limiter.AllowAccount(other, "a@example.com")
	if err != nil || fresh.account == stale.account {
		t.Fatal("second attempt did not start a new account window")
	}
	limiter.ClearFailures(req, "a@example.com", stale)
	if stale.account.count != 1 {
		t.Fatalf("stale window count = %d, want 1: a stale reservation was returned", stale.account.count)
	}
	if fresh.account.count != 1 {
		t.Fatalf("new window count = %d, want 1: a stale reservation was returned to it", fresh.account.count)
	}
}

func TestAuthLimiterReleaseReturnsBothSlots(t *testing.T) {
	clock := newTestClock(time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC))
	limiter := NewLimiter(clock.Now)
	req := httptest.NewRequest(http.MethodPost, "/login", nil)
	req.RemoteAddr = "203.0.113.1:1000"
	pairs := func() int { return limiter.pairs[pairKey(req, "a@example.com")].count }
	accounts := func() int { return limiter.accounts["a@example.com"].count }
	if _, err := limiter.AllowAccount(req, "a@example.com"); err != nil {
		t.Fatal("first attempt refused")
	}
	reserved, err := limiter.AllowAccount(req, "a@example.com")
	if err != nil {
		t.Fatal("second attempt refused")
	}
	limiter.Release(req, "a@example.com", reserved)
	if pairs() != 1 || accounts() != 1 {
		t.Fatalf("after release pair = %d, account = %d; want 1 and 1", pairs(), accounts())
	}

	stale, err := limiter.AllowAccount(req, "a@example.com")
	if err != nil {
		t.Fatal("third attempt refused")
	}
	clock.Advance(LoginFailureWindow)
	fresh, err := limiter.AllowAccount(req, "a@example.com")
	if err != nil || fresh.pair == stale.pair || fresh.account == stale.account {
		t.Fatal("attempt after expiry did not start new windows")
	}
	limiter.Release(req, "a@example.com", stale)
	if fresh.pair.count != 1 || fresh.account.count != 1 {
		t.Fatalf("new windows pair = %d, account = %d; want 1 and 1: a stale release lowered them", fresh.pair.count, fresh.account.count)
	}
}
