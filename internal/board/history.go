package board

type History struct {
	snapshots []string
	revision  int
}

func (h *History) Record(snapshot string) {
	if len(h.snapshots) > 0 && h.snapshots[h.revision] == snapshot {
		return
	}
	h.snapshots = append(h.snapshots[:min(len(h.snapshots), h.revision+1)], snapshot)
	if len(h.snapshots) > 101 {
		h.snapshots = h.snapshots[1:]
	}
	h.revision = len(h.snapshots) - 1
}

func (h *History) CanUndo() bool { return h.revision > 0 }
func (h *History) CanRedo() bool { return h.revision+1 < len(h.snapshots) }

func (h *History) Step(direction int) string {
	h.revision = max(0, min(h.revision+direction, len(h.snapshots)-1))
	return h.snapshots[h.revision]
}
