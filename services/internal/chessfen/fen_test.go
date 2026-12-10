package chessfen

import "testing"

func TestNormalize(t *testing.T) {
	cases := []struct {
		in, want string
		ok       bool
	}{
		{"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", true},
		{"6k1/5ppp/8/8/8/8/8/R5K1 w - -", "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", true},
		{"  6k1/5ppp/8/8/8/8/8/R5K1   b  -  e3 3 40 ", "6k1/5ppp/8/8/8/8/8/R5K1 b - e3 3 40", true},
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
	}
	for _, c := range cases {
		got, err := Normalize(c.in)
		if (err == nil) != c.ok || got != c.want {
			t.Errorf("Normalize(%q) = %q, %v; want %q ok=%v", c.in, got, err, c.want, c.ok)
		}
	}
}
