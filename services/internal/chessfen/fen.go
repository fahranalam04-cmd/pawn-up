// Package chessfen checks the shape of a FEN string before it is handed to an engine. It does not
// generate moves, so it cannot prove a position is legal; it rejects what would confuse or crash a
// UCI engine (bad board shape, wrong king count, pawns on the back rank, malformed fields, control characters).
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
	if err := board(f[0]); err != nil {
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
	return strings.Join(f, " "), nil
}

func board(b string) error {
	ranks := strings.Split(b, "/")
	if len(ranks) != 8 {
		return fmt.Errorf("board needs 8 ranks, has %d", len(ranks))
	}
	count := map[rune]int{}
	for i, r := range ranks {
		n := 0
		for _, c := range r {
			switch {
			case c >= '1' && c <= '8':
				n += int(c - '0')
			case strings.ContainsRune("pnbrqkPNBRQK", c):
				n++
				count[c]++
				if (c == 'p' || c == 'P') && (i == 0 || i == 7) {
					return errors.New("pawn on the first or last rank")
				}
			default:
				return fmt.Errorf("bad board character %q", c)
			}
		}
		if n != 8 {
			return fmt.Errorf("rank %d has %d squares", 8-i, n)
		}
	}
	if count['K'] != 1 || count['k'] != 1 {
		return errors.New("each side needs exactly one king")
	}
	if count['P'] > 8 || count['p'] > 8 {
		return errors.New("more than 8 pawns")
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
		return errors.New("more than 16 pieces for one side")
	}
	return nil
}
