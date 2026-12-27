package main

import "testing"

func TestGreetsByName(t *testing.T) {
	if got := greeting("you"); got != "Hello from you!" {
		t.Errorf("got %q", got)
	}
}
