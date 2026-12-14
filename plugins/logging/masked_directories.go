package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"
)

var defaultMaskedDirectories = []string{
	"/usr/local", "/usr/share", "/usr/src", "/usr/include",
	"/usr/games", "/usr/sbin", "/usr/libexec",
}

func configuredMaskedDirectories(cmd *cobra.Command) ([]string, error) {
	directories, err := cmd.Flags().GetStringSlice("masked-directories")
	if err != nil {
		return nil, err
	}
	if raw, set := os.LookupEnv("NODE_LOGS_MASKED_DIRECTORIES"); set && !cmd.Flags().Changed("masked-directories") {
		directories = nil
		if strings.TrimSpace(raw) != "" {
			directories = strings.Split(raw, ",")
		}
	}
	seen := make(map[string]bool)
	for i, directory := range directories {
		directory = strings.TrimSpace(directory)
		if !filepath.IsAbs(directory) || directory == "/" || filepath.Clean(directory) != directory {
			return nil, fmt.Errorf("invalid masked directory %q: require a clean absolute path other than /", directory)
		}
		if seen[directory] {
			return nil, fmt.Errorf("duplicate masked directory %q", directory)
		}
		seen[directory] = true
		directories[i] = directory
	}
	return directories, nil
}

func validateMaskedDirectories(directories []string, mountInfo io.Reader) error {
	readOnlyMounts := make(map[string]bool)
	unescape := strings.NewReplacer(`\040`, " ", `\011`, "\t", `\012`, "\n", `\134`, `\`)
	scanner := bufio.NewScanner(mountInfo)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 10 {
			return fmt.Errorf("malformed mountinfo record")
		}
		readOnly := false
		for _, option := range strings.Split(fields[5], ",") {
			if option == "ro" {
				readOnly = true
			}
		}
		readOnlyMounts[unescape.Replace(fields[4])] = readOnly
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("reading mountinfo: %w", err)
	}
	for _, directory := range directories {
		info, err := os.Lstat(directory)
		if err != nil {
			return fmt.Errorf("masked directory %q: %w", directory, err)
		}
		if !info.IsDir() {
			return fmt.Errorf("masked path %q is not a directory", directory)
		}
		if !readOnlyMounts[directory] {
			return fmt.Errorf("masked directory %q is not a read-only mountpoint", directory)
		}
		entries, err := os.ReadDir(directory)
		if err != nil {
			return fmt.Errorf("reading masked directory %q: %w", directory, err)
		}
		if len(entries) != 0 {
			return fmt.Errorf("masked directory %q is not empty", directory)
		}
	}
	return nil
}
