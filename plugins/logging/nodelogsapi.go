package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"time"

	"github.com/spf13/cobra"

	"console-logging-plugin/api"
)

const (
	defaultTailLines = 1000
	maxTailLines     = 10000
	maxUnits         = 20
	journalTimeout   = 30 * time.Second
	// An unlimited read walks the whole journal, which on a long-lived node
	// is far more than a tail and needs correspondingly longer.
	journalFullTimeout = 5 * time.Minute
)

// Systemd unit names; the leading character set excludes '-' so a unit can
// never be parsed as a journalctl flag.
var unitRE = regexp.MustCompile(`^[A-Za-z0-9@:._][A-Za-z0-9@:._-]*$`)

// A journald cursor, e.g.
// "s=ca7d...;i=5ca012;b=39e9...;m=517d...;t=65c2...;x=fd47...". As with a unit
// name, the leading character set excludes '-' so a cursor can never reach
// journalctl as a flag.
var cursorRE = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9=;:._-]{0,511}$`)

// journalctlPath is resolved once at startup (see runNodeLogsAPI): the
// host's journal directories and the journalctl binary itself (plus its
// dynamic-linking dependencies) are bind-mounted into the container at
// their normal host paths, so journalctl runs unchrooted and finds
// everything at its usual, default locations.
var journalctlPath string

func newNodeLogsAPICommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "node-logs-api",
		Short: "Serve systemd journal logs from the local node",
		Args:  cobra.NoArgs,
		RunE:  runNodeLogsAPI,
	}
	cmd.Flags().StringSlice("masked-directories", defaultMaskedDirectories, "Read-only empty directory mounts to validate (overridden by NODE_LOGS_MASKED_DIRECTORIES unless the flag is set)")
	return cmd
}

func runNodeLogsAPI(cmd *cobra.Command, _ []string) error {
	masked, err := configuredMaskedDirectories(cmd)
	if err != nil {
		return err
	}
	if len(masked) > 0 {
		mounts, err := os.Open("/proc/self/mountinfo")
		if err != nil {
			return fmt.Errorf("reading directory masks: %w", err)
		}
		err = validateMaskedDirectories(masked, mounts)
		mounts.Close()
		if err != nil {
			return fmt.Errorf("invalid directory masks: %w", err)
		}
	}
	log.Printf("validated masked directories: %v", masked)
	journalctlPath = api.GetEnv("JOURNALCTL_BIN", "/usr/bin/journalctl")
	if st, err := os.Stat(journalctlPath); err != nil || st.IsDir() {
		return fmt.Errorf("journalctl not found at %s (mount it via nodeLogsApi.journalctl.bin)", journalctlPath)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})
	mux.HandleFunc("GET /journal", journalHandler)

	port := api.GetEnv("PORT", "9080")
	addr := fmt.Sprintf(":%s", port)
	log.Printf("node-logs-api listening on %s...\n", addr)
	return http.ListenAndServe(addr, mux)
}

// journalQuery is one parsed request for journal content.
type journalQuery struct {
	units     []string
	tailLines int
	// JSON per line (journalctl -o json) rather than the human-readable
	// syslog-ish text. The plugin's own Node Logs tab asks for this so it can
	// render the fields as columns; console core's tab, which this backend
	// also serves through the frontend's fetch patch, does not and must keep
	// getting text.
	asJSON bool
	// Walk backwards from this cursor instead of from the end of the journal,
	// which is how the tab pages back through history as the reader scrolls
	// up. Entries come back newest-first; the frontend reverses them.
	beforeCursor string
}

func parseJournalQuery(r *http.Request) (q journalQuery, err error) {
	q.tailLines = defaultTailLines
	if tail := r.URL.Query().Get("tailLines"); tail != "" {
		// 0 means unlimited (no -n flag; used by the raw journal view).
		n, parseErr := strconv.Atoi(tail)
		if parseErr != nil || n < 0 || n > maxTailLines {
			return q, fmt.Errorf("tailLines must be an integer between 0 and %d", maxTailLines)
		}
		q.tailLines = n
	}

	switch output := r.URL.Query().Get("output"); output {
	case "", "short":
		q.asJSON = false
	case "json":
		q.asJSON = true
	default:
		return q, fmt.Errorf("output must be %q or %q", "short", "json")
	}

	if cursor := r.URL.Query().Get("beforeCursor"); cursor != "" {
		if !cursorRE.MatchString(cursor) {
			return q, fmt.Errorf("invalid cursor")
		}
		q.beforeCursor = cursor
	}

	for _, unit := range r.URL.Query()["unit"] {
		if unit == "" {
			continue
		}
		if !unitRE.MatchString(unit) {
			return q, fmt.Errorf("invalid unit name %q", unit)
		}
		q.units = append(q.units, unit)
	}
	if len(q.units) > maxUnits {
		return q, fmt.Errorf("at most %d units may be requested", maxUnits)
	}
	return q, nil
}

// journalArgs builds the journalctl command line for a parsed request.
func journalArgs(query journalQuery) []string {
	// --no-hostname: omit the hostname field. Not -W: that short alias only
	// exists in recent systemd releases (journalctl 255 on Ubuntu 24.04 and
	// Azure Linux 3 rejects it), while the long form dates back to systemd 230.
	args := []string{"--no-pager", "--utc", "--no-hostname"}
	switch {
	case query.beforeCursor != "":
		// Paging back: start at the cursor and walk backwards from it. The
		// entry the cursor names comes first and the rest newest-first, which
		// the frontend (earlierJournalLines) drops and reverses. The cursor
		// is one argument, so it can never be read as a flag.
		args = append(args, "-o", "json", "-r", "--cursor="+query.beforeCursor)
	case query.asJSON:
		// Chronological, unlike the text form below: the plugin's viewer
		// reads top to bottom and pins to the newest line at the bottom, the
		// same as a container log. -r would stand that on its head.
		args = append(args, "-o", "json")
	default:
		// -r: newest entries first, which is the order console core's own
		// Node Logs tab expects.
		args = append(args, "-r")
	}
	if query.tailLines > 0 {
		args = append(args, "-n", strconv.Itoa(query.tailLines))
	}
	for _, unit := range query.units {
		args = append(args, "-u", unit)
	}
	return args
}

func journalHandler(w http.ResponseWriter, r *http.Request) {
	query, err := parseJournalQuery(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	args := journalArgs(query)

	timeout := journalTimeout
	if query.tailLines == 0 {
		timeout = journalFullTimeout
	}
	ctx, cancel := context.WithTimeout(r.Context(), timeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, journalctlPath, args...)

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	log.Printf("running %s %v", journalctlPath, args)
	if err := cmd.Start(); err != nil {
		log.Printf("journalctl failed to start: %v", err)
		http.Error(w, fmt.Sprintf("journalctl failed: %v", err), http.StatusBadGateway)
		return
	}

	// Streamed, not buffered: an unlimited read is the whole journal, which on
	// a busy node is orders of magnitude more than fits comfortably in this
	// DaemonSet's memory limit. The status line therefore has to be written
	// before the first byte of output, so a journalctl that fails partway
	// through can only be reported in the log below -- the client sees a
	// truncated body, which is the usual bargain for a streamed response.
	if query.asJSON {
		w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	} else {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if _, err := io.Copy(&flushWriter{w}, stdout); err != nil {
		log.Printf("journal: streaming output: %v", err)
	}

	if err := cmd.Wait(); err != nil {
		log.Printf("journalctl failed: %v: %s", err, stderr.String())
	}
}

// flushWriter pushes each chunk to the client as it is produced, so the tab
// fills progressively instead of waiting for journalctl to finish.
type flushWriter struct {
	w http.ResponseWriter
}

func (f *flushWriter) Write(p []byte) (int, error) {
	n, err := f.w.Write(p)
	if flusher, ok := f.w.(http.Flusher); ok {
		flusher.Flush()
	}
	return n, err
}
