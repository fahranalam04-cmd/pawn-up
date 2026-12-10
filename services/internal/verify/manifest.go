package verify

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"
	"sync"

	"github.com/fahranalam04-cmd/pawn-up/services/internal/puzzles"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/uci"
)

// ReadManifest returns the records in a JSONL manifest. A missing file is empty. Unparseable lines (a line cut
// short by a crash) are skipped.
func ReadManifest(path string) ([]Record, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Record
	for _, line := range bytes.Split(b, []byte("\n")) {
		var r Record
		if len(bytes.TrimSpace(line)) > 0 && json.Unmarshal(line, &r) == nil && r.ID != "" {
			out = append(out, r)
		}
	}
	return out, nil
}

// OpenForAppend opens the manifest for appending. If the file does not end in a newline (the previous run died
// mid-write), the partial last line is cut off first so the next record starts on a clean line.
func OpenForAppend(path string) (*os.File, error) {
	f, err := os.OpenFile(path, os.O_RDWR|os.O_CREATE, 0o644)
	if err != nil {
		return nil, err
	}
	b, err := io.ReadAll(f)
	if err != nil {
		f.Close()
		return nil, err
	}
	if n := len(b); n > 0 && b[n-1] != '\n' {
		keep := bytes.LastIndexByte(b, '\n') + 1
		if err := f.Truncate(int64(keep)); err != nil {
			f.Close()
			return nil, err
		}
	}
	if _, err := f.Seek(0, io.SeekEnd); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}

// Progress is called after each record is written.
type Progress func(done, total int, r Record)

// Run checks every puzzle with `workers` goroutines sharing the pool and appends one JSON line per puzzle to w,
// from a single writer goroutine. Puzzles in flight when ctx ends are not written, so a later run resumes them.
// It returns the first engine error, if any; puzzles that hit an engine error are not written either.
func Run(ctx context.Context, pool *uci.Pool, ps []puzzles.Puzzle, cfg Config, workers int, w io.Writer, prog Progress) error {
	jobs := make(chan puzzles.Puzzle)
	results := make(chan Record)
	var (
		errMu    sync.Mutex
		firstErr error
	)
	setErr := func(err error) {
		errMu.Lock()
		if firstErr == nil {
			firstErr = err
		}
		errMu.Unlock()
	}
	var wg sync.WaitGroup
	for range max(workers, 1) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for p := range jobs {
				s, err := pool.Acquire(ctx)
				if err != nil {
					if ctx.Err() == nil {
						setErr(err)
					}
					continue
				}
				pctx, cancel := ctx, context.CancelFunc(func() {})
				if cfg.PuzzleTimeout > 0 {
					pctx, cancel = context.WithTimeout(ctx, cfg.PuzzleTimeout)
				}
				rec, err := Check(pctx, s, p, cfg)
				cancel()
				pool.Release(s)
				if err != nil {
					if ctx.Err() == nil {
						setErr(fmt.Errorf("%s: %w", p.ID, err))
					}
					continue
				}
				select {
				case results <- rec:
				case <-ctx.Done():
				}
			}
		}()
	}
	go func() {
		defer close(jobs)
		for _, p := range ps {
			select {
			case jobs <- p:
			case <-ctx.Done():
				return
			}
		}
	}()
	go func() { wg.Wait(); close(results) }()

	done := 0
	var werr error
	for r := range results {
		if werr != nil {
			continue
		}
		b, _ := json.Marshal(r)
		if _, err := w.Write(append(b, '\n')); err != nil {
			werr = err
			continue
		}
		done++
		if prog != nil {
			prog(done, len(ps), r)
		}
	}
	if werr != nil {
		return werr
	}
	return firstErr
}

// Band is one row of the summary.
type Band struct {
	Lo, Hi    int
	N, Pass   int
	MedianGap int
	Clear     int // passed with minGapCp >= ClearGap
	Ambiguous int // records marked ambiguous (passed or not)
}

// ClearGap is the PV1-PV2 gap (cp) above which a summary counts the solution as a clear "only move" at every ply.
const ClearGap = 100

// Summarize joins records with puzzle ratings and groups them into bands of `width` rating points.
func Summarize(recs []Record, ps []puzzles.Puzzle, width int) (bands []Band, total Band, reasons map[string]int) {
	rating := make(map[string]int, len(ps))
	for _, p := range ps {
		rating[p.ID] = p.Rating
	}
	byLo := map[int]*Band{}
	gaps := map[int][]int{}
	var allGaps []int
	reasons = map[string]int{}
	for _, r := range recs {
		rt, ok := rating[r.ID]
		if !ok {
			continue
		}
		lo := rt / width * width
		b := byLo[lo]
		if b == nil {
			b = &Band{Lo: lo, Hi: lo + width - 1}
			byLo[lo] = b
		}
		b.N++
		total.N++
		if r.Ambiguous {
			b.Ambiguous++
			total.Ambiguous++
		}
		gaps[lo] = append(gaps[lo], r.MinGapCp)
		allGaps = append(allGaps, r.MinGapCp)
		if r.OK {
			b.Pass++
			total.Pass++
			if r.MinGapCp >= ClearGap {
				b.Clear++
				total.Clear++
			}
		}
		reasons[reasonKind(r)]++
	}
	for lo, b := range byLo {
		b.MedianGap = median(gaps[lo])
		bands = append(bands, *b)
	}
	sort.Slice(bands, func(i, j int) bool { return bands[i].Lo < bands[j].Lo })
	total.MedianGap = median(allGaps)
	return bands, total, reasons
}

func reasonKind(r Record) string {
	if !r.OK {
		switch {
		case strings.Contains(r.Reason, "not a legal move"):
			return "fail: illegal move"
		case strings.Contains(r.Reason, "no legal move"):
			return "fail: no legal move"
		case strings.Contains(r.Reason, "not winning"):
			return "fail: not winning"
		case strings.Contains(r.Reason, "slow mate"), strings.Contains(r.Reason, "only a checkmate"):
			return "fail: slow or missing mate"
		default:
			return "fail: not best and outside tolerance"
		}
	}
	if r.Reason == "best" {
		return "pass: best at every ply"
	}
	switch {
	case strings.Contains(r.Reason, "tolerance"):
		return "pass: within tolerance"
	default:
		return "pass: alternative mate"
	}
}

func median(xs []int) int {
	if len(xs) == 0 {
		return 0
	}
	s := append([]int(nil), xs...)
	sort.Ints(s)
	return s[len(s)/2]
}

// WriteSummary prints the summary table.
func WriteSummary(w io.Writer, bands []Band, total Band, reasons map[string]int) {
	bw := bufio.NewWriter(w)
	defer bw.Flush()
	fmt.Fprintf(bw, "%-11s %6s %6s %7s %10s %13s %10s\n", "rating", "n", "pass", "pass%", "medianGap", "clear(>=100)", "ambiguous")
	row := func(label string, b Band) {
		fmt.Fprintf(bw, "%-11s %6d %6d %6.1f%% %10d %12.1f%% %10d\n", label, b.N, b.Pass, pct(b.Pass, b.N), b.MedianGap, pct(b.Clear, b.N), b.Ambiguous)
	}
	for _, b := range bands {
		row(fmt.Sprintf("%d-%d", b.Lo, b.Hi), b)
	}
	row("all", total)
	keys := make([]string, 0, len(reasons))
	for k := range reasons {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	fmt.Fprintln(bw)
	for _, k := range keys {
		fmt.Fprintf(bw, "%-40s %6d\n", k, reasons[k])
	}
}

func pct(a, b int) float64 {
	if b == 0 {
		return 0
	}
	return 100 * float64(a) / float64(b)
}
