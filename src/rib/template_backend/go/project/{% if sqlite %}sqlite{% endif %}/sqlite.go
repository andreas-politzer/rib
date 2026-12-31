// Package sqlite opens the SQLite database in a local file (SQLITE_PATH, see
// .env.example).
package sqlite

import (
	"database/sql"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

// Open opens the database file, or SQLITE_PATH when path is empty, and creates
// its folder. The caller closes it.
func Open(path string) (*sql.DB, error) {
	if path == "" {
		path = os.Getenv("SQLITE_PATH")
	}
	if path == "" {
		path = "data/app.sqlite"
	}
	if path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return nil, err
		}
	}
	return sql.Open("sqlite", path)
}
