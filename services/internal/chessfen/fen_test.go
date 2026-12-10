package chessfen

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestNormalize(t *testing.T) {
	cases := []struct {
		in, want string
		ok       bool
	}{
		{"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", true},
		{"6k1/5ppp/8/8/8/8/8/R5K1 w - -", "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", true},
		{"  6k1/5ppp/8/8/4P3/8/8/R5K1   b  -  e3 3 40 ", "6k1/5ppp/8/8/4P3/8/8/R5K1 b - e3 3 40", true},
		{"", "", false},
		{"6k1/5ppp/8/8/8/8/R5K1 w - - 0 1", "", false},            // 7 ranks
		{"6k1/5ppp/8/8/8/8/8/R5K2 w - - 0 1", "", false},          // 9 squares
		{"7k/8/8/8/8/8/8/R7 w - - 0 1", "", false},                // no white king
		{"6kk/8/8/8/8/8/8/K7 w - - 0 1", "", false},               // two black kings
		{"p5k1/8/8/8/8/8/8/6K1 w - - 0 1", "", false},             // pawn on 8th
		{"6k1/8/8/8/8/8/8/6KX w - - 0 1", "", false},              // bad piece (and 9 squares)
		{"6k1/8/8/8/8/8/8/6K1 x - - 0 1", "", false},              // side
		{"6k1/8/8/8/8/8/8/6K1 w KX - 0 1", "", false},             // castling
		{"6k1/8/8/8/8/8/8/6K1 w - e4 0 1", "", false},             // ep rank
		{"6k1/8/8/8/8/8/8/6K1 w - - -1 1", "", false},             // clock
		{"6k1/8/8/8/8/8/8/6K1 w - - 0 0", "", false},              // move number
		{"6k1/8/8/8/8/8/8/6K1 w - - 0 1 extra", "", false},        // 7 fields
		{"6k1/8/8/8/8/8/8/6K1 w - - 0 1\ngo infinite", "", false}, // newline smuggling: 8 fields
		// positions that crash Stockfish
		{"4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1", "", false},                               // black (not to move... white to move) king in check
		{"8/8/8/8/8/8/8/Kk6 w - - 0 1", "", false},                                   // adjacent kings
		{"4k3/8/8/8/8/8/4Q3/4K3 b - - 0 1", "4k3/8/8/8/8/8/4Q3/4K3 b - - 0 1", true}, // black to move, in check: fine
		{"4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", true},
		{"4k3/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "", false}, // black rights, no black rooks
		{"4k3/8/8/8/8/8/8/R3K3 w K - 0 1", "", false},     // no h1 rook
		{"4k3/8/8/8/8/8/8/R2K3R w Q - 0 1", "", false},    // king not on e1
		{"4k3/8/8/8/4P3/8/8/4K3 w - e3 0 1", "", false},   // ep rank wrong for white to move
		{"4k3/8/8/8/8/8/8/4K3 b - e3 0 1", "", false},     // no pawn on e4
		{"4k3/8/8/8/4P3/4P3/8/4K3 b - e3 0 1", "", false}, // e3 occupied
		{"4k3/8/8/4p3/8/8/8/4K3 w - e6 0 1", "4k3/8/8/4p3/8/8/8/4K3 w - e6 0 1", true},
		{"4k3/8/8/8/8/8/8/4K3 w - e6 0 1", "", false},     // no pawn on e5
		{"4k3/8/4p3/4p3/8/8/8/4K3 w - e6 0 1", "", false}, // e6 occupied
		{"4k3/4p3/8/4p3/8/8/8/4K3 w - e6 0 1", "", false}, // e7 occupied
	}
	for _, c := range cases {
		got, err := Normalize(c.in)
		if (err == nil) != c.ok || got != c.want {
			t.Errorf("Normalize(%q) = %q, %v; want %q ok=%v", c.in, got, err, c.want, c.ok)
		}
	}
}

func TestAttackedBy(t *testing.T) {
	// white king h1 is the target square (row 7, col 7); the black piece is placed as noted.
	cases := []struct {
		fen  string // black to move; white king is the one under test
		want bool
	}{
		{"4k3/8/8/8/8/8/6p1/7K b - - 0 1", true},    // black pawn g2 attacks h1
		{"4k3/8/8/8/8/8/7p/7K b - - 0 1", false},    // pawn h2 does not
		{"4k3/8/8/8/8/6n1/8/7K b - - 0 1", true},    // knight g3
		{"4k3/8/8/8/8/5n2/8/7K b - - 0 1", false},   // knight f3 does not attack h1
		{"4k3/8/8/8/8/8/8/r6K b - - 0 1", true},     // rook a1 along the rank
		{"4k3/8/8/8/8/8/8/rN5K b - - 0 1", false},   // blocked
		{"4k3/8/8/8/8/8/b7/7K b - - 0 1", false},    // bishop a2 not on diagonal
		{"4k3/8/8/8/4b3/8/8/7K b - - 0 1", true},    // bishop e5 on the long diagonal
		{"4k3/8/8/8/4b3/5P2/8/7K b - - 0 1", false}, // blocked
		{"4k3/8/8/8/4q3/8/8/7K b - - 0 1", true},    // queen diagonal
		{"4k3/8/8/7q/8/8/8/7K b - - 0 1", true},     // queen file
		{"4k3/8/8/8/8/8/8/7K b - - 0 1", false},
	}
	for _, c := range cases {
		g, err := board(c.fen[:strings.Index(c.fen, " ")])
		if err != nil {
			t.Fatal(err)
		}
		if got := g.attacked(7, 7, false); got != c.want {
			t.Errorf("%s: attacked = %v, want %v", c.fen, got, c.want)
		}
	}
	// white pawn attacks upward: pawn g1... target black king on h8 attacked by white pawn g7
	g, _ := board("7k/6P1/8/8/8/8/8/4K3")
	if !g.attacked(0, 7, true) {
		t.Error("white pawn g7 should attack h8")
	}
	g, _ = board("7k/7P/8/8/8/8/8/4K3")
	if g.attacked(0, 7, true) {
		t.Error("white pawn h7 should not attack h8")
	}
}

func TestPuzzleFENsStillPass(t *testing.T) {
	b, err := os.ReadFile("../../testdata/puzzles.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		P [][]json.RawMessage `json:"p"`
	}
	if err := json.Unmarshal(b, &f); err != nil || len(f.P) == 0 {
		t.Fatalf("fixture: %v", err)
	}
	for _, row := range f.P {
		var fen string
		json.Unmarshal(row[1], &fen)
		if _, err := Normalize(fen); err != nil {
			t.Errorf("fixture FEN %q rejected: %v", fen, err)
		}
	}
}
