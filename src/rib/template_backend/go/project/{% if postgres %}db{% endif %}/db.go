// Package db connects to the Postgres database (DATABASE_URL, see .env.example).
package db

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// Connect opens one connection. The caller closes it.
func Connect(ctx context.Context, url string) (*pgx.Conn, error) {
	return pgx.Connect(ctx, url)
}
