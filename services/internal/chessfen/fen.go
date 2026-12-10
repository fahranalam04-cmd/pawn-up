// Package chessfen checks a FEN string before it is handed to an engine. It does not generate moves, so it
// cannot prove a position is reachable; it rejects what would confuse or crash a UCI engine: bad board shape,
// wrong king count, pawns on the back rank, malformed fields, control characters, adjacent kings, the side not
// to move being in check, castling rights without king and rook on their home squares, and an en-passant
// square that does not match the side to move or the pawn that just double-pushed.
package chessfen

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

var (
	castleRe = regexp.MustCompile(`^(-|K?Q?k?q?)$`)
	epRe     = regexp.MustCompile(`^(-|[a-h][36])$`)
)

// Normalize validates fen and returns it with all six fields (a 4-field FEN gets "0 1").
func Normalize(fen string) (string, error) {
	if len(fen) > 100 {
		return "", errors.New("fen too long")
	}
	f := strings.Fields(fen)
	if len(f) == 4 {
		f = append(f, "0", "1")
	}
	if len(f) != 6 {
		return "", fmt.Errorf("fen needs 6 fields, has %d", len(f))
	}
	g, err := board(f[0])
	if err != nil {
		return "", err
	}
	if f[1] != "w" && f[1] != "b" {
		return "", errors.New("side to move must be w or b")
	}
	if f[2] == "" || !castleRe.MatchString(f[2]) {
		return "", errors.New("bad castling field")
	}
	if !epRe.MatchString(f[3]) {
		return "", errors.New("bad en-passant field")
	}
	if n, err := strconv.Atoi(f[4]); err != nil || n < 0 || n > 1000 {
		return "", errors.New("bad halfmove clock")
	}
	if n, err := strconv.Atoi(f[5]); err != nil || n < 1 || n > 10000 {
		return "", errors.New("bad fullmove number")
	}
	if err := g.legal(f[1] == "w", f[2], f[3]); err != nil {
		return "", err
	}
	return strings.Join(f, " "), nil
}

// grid is the board, row 0 = rank 8, column 0 = file a. Empty squares are 0.
type grid [8][8]byte

func board(b string) (*grid, error) {
	ranks := strings.Split(b, "/")
	if len(ranks) != 8 {
		return nil, fmt.Errorf("board needs 8 ranks, has %d", len(ranks))
	}
	var g grid
	count := map[rune]int{}
	for i, r := range ranks {
		n := 0
		for _, c := range r {
			switch {
			case c >= '1' && c <= '8':
				n += int(c - '0')
			case strings.ContainsRune("pnbrqkPNBRQK", c):
				if n < 8 {
					g[i][n] = byte(c)
				}
				n++
				count[c]++
				if (c == 'p' || c == 'P') && (i == 0 || i == 7) {
					return nil, errors.New("pawn on the first or last rank")
				}
			default:
				return nil, fmt.Errorf("bad board character %q", c)
			}
		}
		if n != 8 {
			return nil, fmt.Errorf("rank %d has %d squares", 8-i, n)
		}
	}
	if count['K'] != 1 || count['k'] != 1 {
		return nil, errors.New("each side needs exactly one king")
	}
	if count['P'] > 8 || count['p'] > 8 {
		return nil, errors.New("more than 8 pawns")
	}
	white, black := 0, 0
	for c, n := range count {
		if c >= 'A' && c <= 'Z' {
			white += n
		} else {
			black += n
		}
	}
	if white > 16 || black > 16 {
		return nil, errors.New("more than 16 pieces for one side")
	}
	return &g, nil
}

func (g *grid) at(r, c int) byte {
	if r < 0 || r > 7 || c < 0 || c > 7 {
		return 0
	}
	return g[r][c]
}

func (g *grid) find(p byte) (int, int) {
	for r := range g {
		for c := range g[r] {
			if g[r][c] == p {
				return r, c
			}
		}
	}
	return -1, -1
}

// attacked reports whether square (r, c) is attacked by a piece of the given colour.
func (g *grid) attacked(r, c int, byWhite bool) bool {
	pc := func(p byte) byte { // the piece letter in the attacker's colour
		if byWhite {
			return p - 'a' + 'A'
		}
		return p
	}
	// A white pawn attacks up the board (towards row 0), so it sits one row below the target; black the reverse.
	pr := r + 1
	if !byWhite {
		pr = r - 1
	}
	if g.at(pr, c-1) == pc('p') || g.at(pr, c+1) == pc('p') {
		return true
	}
	for _, d := range [][2]int{{1, 2}, {2, 1}, {-1, 2}, {-2, 1}, {1, -2}, {2, -1}, {-1, -2}, {-2, -1}} {
		if g.at(r+d[0], c+d[1]) == pc('n') {
			return true
		}
	}
	for dr := -1; dr <= 1; dr++ {
		for dc := -1; dc <= 1; dc++ {
			if (dr != 0 || dc != 0) && g.at(r+dr, c+dc) == pc('k') {
				return true
			}
		}
	}
	for dr := -1; dr <= 1; dr++ {
		for dc := -1; dc <= 1; dc++ {
			if dr == 0 && dc == 0 {
				continue
			}
			diag := dr != 0 && dc != 0
			for rr, cc := r+dr, c+dc; rr >= 0 && rr < 8 && cc >= 0 && cc < 8; rr, cc = rr+dr, cc+dc {
				p := g[rr][cc]
				if p == 0 {
					continue
				}
				if p == pc('q') || (diag && p == pc('b')) || (!diag && p == pc('r')) {
					return true
				}
				break
			}
		}
	}
	return false
}

// legal applies the position checks that a UCI engine will not survive (Stockfish exits on some of them).
func (g *grid) legal(whiteToMove bool, castling, ep string) error {
	wr, wc := g.find('K')
	br, bc := g.find('k')
	if abs(wr-br) <= 1 && abs(wc-bc) <= 1 {
		return errors.New("kings are adjacent")
	}
	// The side that just moved cannot have left its own king attacked.
	if whiteToMove && g.attacked(br, bc, true) {
		return errors.New("black king is in check but white is to move")
	}
	if !whiteToMove && g.attacked(wr, wc, false) {
		return errors.New("white king is in check but black is to move")
	}
	for _, r := range castling {
		if r == '-' {
			continue
		}
		kr, kc, rr, rc, king, rook := 7, 4, 7, 7, byte('K'), byte('R')
		switch r {
		case 'Q':
			rc = 0
		case 'k':
			kr, rr, king, rook = 0, 0, 'k', 'r'
		case 'q':
			kr, rr, rc, king, rook = 0, 0, 0, 'k', 'r'
		}
		if g[kr][kc] != king || g[rr][rc] != rook {
			return fmt.Errorf("castling right %c without king and rook on their home squares", r)
		}
	}
	if ep != "-" {
		c := int(ep[0] - 'a')
		// White to move: black just pushed, so the pawn is on rank 5 (row 3) and rank 7 (row 1) is empty.
		// Black to move: white just pushed, so the pawn is on rank 4 (row 4) and rank 2 (row 6) is empty.
		if whiteToMove && (ep[1] != '6' || g[2][c] != 0 || g[3][c] != 'p' || g[1][c] != 0) ||
			!whiteToMove && (ep[1] != '3' || g[5][c] != 0 || g[4][c] != 'P' || g[6][c] != 0) {
			return errors.New("en-passant square does not match the position")
		}
	}
	return nil
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
