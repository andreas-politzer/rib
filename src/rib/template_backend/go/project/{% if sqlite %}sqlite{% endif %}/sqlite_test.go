package sqlite

import (
	"path/filepath"
	"testing"
)

func TestTheDatabaseFileAnswers(t *testing.T) {
	database, err := Open(filepath.Join(t.TempDir(), "data", "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	var one int
	if err := database.QueryRow("select 1").Scan(&one); err != nil || one != 1 {
		t.Fatalf("got %d, %v", one, err)
	}
}
