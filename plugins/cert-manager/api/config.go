package api

import (
	"encoding/json"
	"flag"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// Expiry policy for Certificates. The frontend marks a certificate "critical"
// (red in the Ready bubble) when its status.notAfter is closer than
// criticalRemaining, or falls on a day of the year inside one of
// criticalDates. Both come from flags (with env fallbacks) and are served to
// the frontend as /config.json, the same asset-route pattern the other
// plugins use for settings that are read before any API call.
var (
	criticalRemainingFlag = flag.String("expiry-critical-remaining",
		os.Getenv("EXPIRY_CRITICAL_REMAINING"),
		"remaining validity below which a certificate is critical, e.g. 720h or 30d (empty: disabled)")
	criticalDatesFlag = flag.String("expiry-critical-dates",
		os.Getenv("EXPIRY_CRITICAL_DATES"),
		"days of the year on which expiring certificates are critical, e.g. \"15.10.-31.12.,1.1.-15.1.,1.5.\" (day.month.[-day.month.], evaluated in UTC)")
	criticalDatesGraceFlag = flag.String("expiry-critical-dates-grace",
		os.Getenv("EXPIRY_CRITICAL_DATES_GRACE"),
		"a certificate expiring on a critical date stays ok until it is this close to expiry, e.g. 30d (default 30d, 0: critical as soon as issued)")
)

const defaultDatesGrace = 30 * 24 * time.Hour

// DayOfYear is a month/day pair without a year.
type DayOfYear struct {
	Month int `json:"month"`
	Day   int `json:"day"`
}

// DateRange is an inclusive range of days of the year. When From is after To
// the range wraps over the new year.
type DateRange struct {
	From DayOfYear `json:"from"`
	To   DayOfYear `json:"to"`
}

// ExpiryConfig is the document served at /config.json.
type ExpiryConfig struct {
	CriticalRemainingSeconds int64       `json:"criticalRemainingSeconds"`
	CriticalDates            []DateRange `json:"criticalDates"`
	// CriticalDatesGraceSeconds is how long before expiry a certificate whose
	// notAfter is on a critical date turns critical; 0 means always.
	CriticalDatesGraceSeconds int64 `json:"criticalDatesGraceSeconds"`
}

// ParseDuration accepts everything time.ParseDuration does plus a "d" (24h)
// unit for whole days, e.g. "30d" or "1d12h".
func ParseDuration(s string) (time.Duration, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, nil
	}
	if i := strings.Index(s, "d"); i > 0 {
		days, err := strconv.ParseFloat(s[:i], 64)
		if err != nil {
			return 0, fmt.Errorf("invalid duration %q", s)
		}
		var rest time.Duration
		if tail := s[i+1:]; tail != "" {
			if rest, err = time.ParseDuration(tail); err != nil {
				return 0, fmt.Errorf("invalid duration %q", s)
			}
		}
		return time.Duration(days*float64(24*time.Hour)) + rest, nil
	}
	return time.ParseDuration(s)
}

func parseDayOfYear(s string) (DayOfYear, error) {
	parts := strings.Split(strings.TrimSuffix(strings.TrimSpace(s), "."), ".")
	if len(parts) != 2 {
		return DayOfYear{}, fmt.Errorf("invalid date %q, want day.month.", s)
	}
	day, err1 := strconv.Atoi(strings.TrimSpace(parts[0]))
	month, err2 := strconv.Atoi(strings.TrimSpace(parts[1]))
	if err1 != nil || err2 != nil || month < 1 || month > 12 {
		return DayOfYear{}, fmt.Errorf("invalid date %q, want day.month.", s)
	}
	// 2000 is a leap year, so 29.2. is accepted.
	if t := time.Date(2000, time.Month(month), day, 0, 0, 0, 0, time.UTC); t.Day() != day {
		return DayOfYear{}, fmt.Errorf("invalid date %q: no such day", s)
	}
	return DayOfYear{Month: month, Day: day}, nil
}

// ParseDateRanges parses a comma separated list of "D.M." or "D.M.-D.M."
// entries, e.g. "15.10.-31.12.,1.1.-15.1.,1.5.". Whitespace is ignored.
func ParseDateRanges(s string) ([]DateRange, error) {
	var out []DateRange
	for _, entry := range strings.Split(s, ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		from, to, isRange := strings.Cut(entry, "-")
		f, err := parseDayOfYear(from)
		if err != nil {
			return nil, err
		}
		t := f
		if isRange {
			if t, err = parseDayOfYear(to); err != nil {
				return nil, err
			}
		}
		out = append(out, DateRange{From: f, To: t})
	}
	return out, nil
}

// BuildExpiryConfig validates the raw flag values.
func BuildExpiryConfig(remaining, dates, grace string) (ExpiryConfig, error) {
	d, err := ParseDuration(remaining)
	if err != nil {
		return ExpiryConfig{}, err
	}
	if d < 0 {
		return ExpiryConfig{}, fmt.Errorf("remaining validity must not be negative")
	}
	g := defaultDatesGrace
	if strings.TrimSpace(grace) != "" {
		if g, err = ParseDuration(grace); err != nil {
			return ExpiryConfig{}, err
		}
		if g < 0 {
			return ExpiryConfig{}, fmt.Errorf("grace period must not be negative")
		}
	}
	ranges, err := ParseDateRanges(dates)
	if err != nil {
		return ExpiryConfig{}, err
	}
	if ranges == nil {
		ranges = []DateRange{}
	}
	return ExpiryConfig{CriticalRemainingSeconds: int64(d / time.Second), CriticalDates: ranges, CriticalDatesGraceSeconds: int64(g / time.Second)}, nil
}

func configHandler(w http.ResponseWriter, r *http.Request) {
	cfg, err := BuildExpiryConfig(*criticalRemainingFlag, *criticalDatesFlag, *criticalDatesGraceFlag)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-cache")
	_ = json.NewEncoder(w).Encode(cfg)
}

// ValidateConfig lets main fail fast on a malformed flag value.
func ValidateConfig() error {
	_, err := BuildExpiryConfig(*criticalRemainingFlag, *criticalDatesFlag, *criticalDatesGraceFlag)
	return err
}

func init() {
	Register(func(mux *http.ServeMux) {
		mux.HandleFunc("/config.json", configHandler)
	})
}
