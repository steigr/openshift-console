package main

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestConfiguredMaskedDirectories(t *testing.T) {
	for _, tc := range []struct {
		name      string
		env       string
		flag      string
		want      []string
		wantError bool
	}{
		{"environment", "/usr/local,/usr/share", "", []string{"/usr/local", "/usr/share"}, false},
		{"explicit empty", "", "", nil, false},
		{"flag wins", "/usr/games", "/usr/local", []string{"/usr/local"}, false},
		{"relative", "usr/share", "", nil, true},
		{"root", "/", "", nil, true},
		{"unclean", "/usr/../etc", "", nil, true},
		{"duplicate", "/usr/share,/usr/share", "", nil, true},
		{"empty member", "/usr/local,,/usr/share", "", nil, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("NODE_LOGS_MASKED_DIRECTORIES", tc.env)
			cmd := newNodeLogsAPICommand()
			if tc.flag != "" {
				if err := cmd.Flags().Set("masked-directories", tc.flag); err != nil {
					t.Fatal(err)
				}
			}
			got, err := configuredMaskedDirectories(cmd)
			if (err != nil) != tc.wantError {
				t.Fatalf("error = %v, wantError %v", err, tc.wantError)
			}
			if !tc.wantError && !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("directories = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestValidateMaskedDirectories(t *testing.T) {
	for _, mode := range []string{"valid", "writable", "unmounted", "nonempty", "missing", "symlink", "malformed"} {
		t.Run(mode, func(t *testing.T) {
			directory := filepath.Join(t.TempDir(), "masked directory")
			if err := os.Mkdir(directory, 0755); err != nil {
				t.Fatal(err)
			}
			options := "ro,relatime"
			if mode == "writable" {
				options = "rw,relatime"
			}
			if mode == "nonempty" {
				if err := os.WriteFile(filepath.Join(directory, "content"), []byte("content"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if mode == "missing" {
				if err := os.Remove(directory); err != nil {
					t.Fatal(err)
				}
			}
			if mode == "symlink" {
				target := directory
				directory += "-link"
				if err := os.Symlink(target, directory); err != nil {
					t.Fatal(err)
				}
			}
			mount := fmt.Sprintf("42 1 0:1 / %s %s - tmpfs tmpfs rw\n", strings.ReplaceAll(directory, " ", `\040`), options)
			if mode == "unmounted" {
				mount = ""
			}
			if mode == "malformed" {
				mount = "invalid"
			}
			err := validateMaskedDirectories([]string{directory}, strings.NewReader(mount))
			if (err != nil) != (mode != "valid") {
				t.Fatalf("validation error = %v for %s", err, mode)
			}
		})
	}
}
