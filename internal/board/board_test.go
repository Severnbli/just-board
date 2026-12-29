package board

import "testing"

func TestResize(t *testing.T) {
	figures := []Figure{{0, 0, 40}, {80, 0, 60}}
	bounds := Measure(figures)
	if got := bounds.Resize(figures[0], 0.1); got != (Figure{28, 12, 24}) {
		t.Fatal(got)
	}
}

func TestHistory(t *testing.T) {
	var h History
	h.Record("a")
	h.Record("b")
	h.Record("b")
	if h.Step(-1) != "a" || !h.CanRedo() || h.CanUndo() {
		t.Fatal("undo")
	}
	h.Record("c")
	if h.CanRedo() || h.Step(-1) != "a" || h.Step(1) != "c" {
		t.Fatal("branch")
	}
}
