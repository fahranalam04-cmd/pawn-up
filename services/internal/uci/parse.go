package uci

import (
	"strconv"
	"strings"
)

// ParseInfo parses a UCI "info" line that carries a score. Lines without a score ("info string ...",
// "info currmove ...") return ok=false. A missing multipv field means line 1. The PV may be empty
// (e.g. "info depth 0 score mate 0" in a checkmated position).
func ParseInfo(s string) (Line, bool) {
	f := strings.Fields(s)
	if len(f) == 0 || f[0] != "info" {
		return Line{}, false
	}
	l := Line{MultiPV: 1}
	hasScore := false
	for i := 1; i < len(f); i++ {
		switch f[i] {
		case "string":
			return Line{}, false
		case "depth":
			if i+1 < len(f) {
				l.Depth, _ = strconv.Atoi(f[i+1])
				i++
			}
		case "multipv":
			if i+1 < len(f) {
				if n, err := strconv.Atoi(f[i+1]); err == nil && n > 0 {
					l.MultiPV = n
				}
				i++
			}
		case "nodes":
			if i+1 < len(f) {
				l.Nodes, _ = strconv.ParseInt(f[i+1], 10, 64)
				i++
			}
		case "score":
			if i+2 >= len(f) {
				return Line{}, false
			}
			n, err := strconv.Atoi(f[i+2])
			if err != nil {
				return Line{}, false
			}
			switch f[i+1] {
			case "cp":
				l.Score = Score{CP: n}
			case "mate":
				l.Score = Score{Mate: n, IsMate: true}
			default:
				return Line{}, false
			}
			hasScore = true
			i += 2
			if i+1 < len(f) && (f[i+1] == "lowerbound" || f[i+1] == "upperbound") {
				l.Bound = f[i+1]
				i++
			}
		case "wdl":
			i += 3
		case "seldepth", "time", "nps", "hashfull", "tbhits", "cpuload", "currmovenumber", "currmove", "refutation", "currline":
			i++
		case "pv":
			l.PV = append([]string(nil), f[i+1:]...)
			i = len(f)
		}
	}
	return l, hasScore
}

// ValidMove reports whether s looks like a UCI move (e2e4, e7e8q). It does not check legality.
func ValidMove(s string) bool {
	if len(s) != 4 && len(s) != 5 {
		return false
	}
	sq := func(f, r byte) bool { return f >= 'a' && f <= 'h' && r >= '1' && r <= '8' }
	if !sq(s[0], s[1]) || !sq(s[2], s[3]) {
		return false
	}
	return len(s) == 4 || strings.IndexByte("qrbn", s[4]) >= 0
}
