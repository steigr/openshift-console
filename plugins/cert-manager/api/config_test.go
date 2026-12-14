package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestParseDateRanges(t *testing.T) {
	got, err := ParseDateRanges("15.10.-31.12., 1.1. - 15.1.,1.5.")
	if err != nil {
		t.Fatal(err)
	}
	want := []DateRange{
		{DayOfYear{10, 15}, DayOfYear{12, 31}},
		{DayOfYear{1, 1}, DayOfYear{1, 15}},
		{DayOfYear{5, 1}, DayOfYear{5, 1}},
	}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("%d: got %v want %v", i, got[i], want[i])
		}
	}
	for _, bad := range []string{"31.2.", "1.13.", "x", "1.1.-", "1.1.-2"} {
		if _, err := ParseDateRanges(bad); err == nil {
			t.Errorf("%q: expected error", bad)
		}
	}
}

func TestParseDuration(t *testing.T) {
	for in, want := range map[string]time.Duration{
		"":      0,
		"720h":  720 * time.Hour,
		"30d":   30 * 24 * time.Hour,
		"1d12h": 36 * time.Hour,
	} {
		got, err := ParseDuration(in)
		if err != nil || got != want {
			t.Errorf("%q: got %v, %v", in, got, err)
		}
	}
	if _, err := ParseDuration("abc"); err == nil {
		t.Error("expected error")
	}
}

func TestConfigHandler(t *testing.T) {
	*criticalRemainingFlag, *criticalDatesFlag, *criticalDatesGraceFlag = "30d", "1.5.", ""
	rec := httptest.NewRecorder()
	configHandler(rec, httptest.NewRequest(http.MethodGet, "/config.json", nil))
	want := `{"criticalRemainingSeconds":2592000,"criticalDates":[{"from":{"month":5,"day":1},"to":{"month":5,"day":1}}],"criticalDatesGraceSeconds":2592000}` + "\n"
	if rec.Body.String() != want {
		t.Errorf("got %s", rec.Body.String())
	}
}

func TestGrace(t *testing.T) {
	c, err := BuildExpiryConfig("", "", "0")
	if err != nil || c.CriticalDatesGraceSeconds != 0 {
		t.Errorf("0: %v %v", c, err)
	}
	c, _ = BuildExpiryConfig("", "", "7d")
	if c.CriticalDatesGraceSeconds != 7*86400 {
		t.Errorf("7d: %v", c)
	}
	if _, err := BuildExpiryConfig("", "", "-1h"); err == nil {
		t.Error("expected error")
	}
}
