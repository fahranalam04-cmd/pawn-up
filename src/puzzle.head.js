(function () {
  // Tactic types, most specific first. A puzzle's type is the first one its Lichess themes match.
  const CATS = [
    ['mate1', 'Mate in 1', ['mateIn1'], 'Check every check. In a mate in one, one of your checks leaves the king with no escape square, no block and no capture.'],
    ['mate2', 'Mate in 2', ['mateIn2'], 'Use forcing moves. A check limits your opponent’s replies, so you can work out exactly what happens next.'],
    ['mate3', 'Mate in 3+', ['mateIn3', 'mateIn4', 'mateIn5'], 'Long mates are a chain of forcing moves. After each check, ask which squares the king still has, then take them away.'],
    ['doubleCheck', 'Double check', ['doubleCheck'], 'In a double check, two pieces give check at once. Blocking or capturing can’t stop both, so the king has to move.'],
    ['discovered', 'Discovered attack', ['discoveredAttack', 'discoveredCheck'], 'Moving one piece uncovers an attack from the piece behind it, so two things are attacked at once.'],
    ['fork', 'Fork', ['fork'], 'One piece attacks two targets at once, and your opponent can only save one. Knights and queens are the best forkers.'],
    ['pin', 'Pin', ['pin'], 'A pinned piece can’t move without exposing something more valuable behind it. Pile up on the pinned piece to win it.'],
    ['skewer', 'Skewer', ['skewer'], 'Attack a valuable piece along a line. When it steps away, you win the piece behind it.'],
    ['xray', 'X-ray attack', ['xRayAttack'], 'A piece can attack or defend through another piece on the same line. Count every attacker on a square, even hidden ones.'],
    ['trapped', 'Trapped piece', ['trappedPiece'], 'A piece with no safe squares is a target. Attack it and it has nowhere to run.'],
    ['removeDefender', 'Remove the defender', ['capturingDefender'], 'If a piece has only one guard, capture or chase away the guard first. Then the piece falls.'],
    ['deflection', 'Deflection', ['deflection'], 'Force a defender away from its job, like guarding a square or another piece, then exploit what it left behind.'],
    ['attraction', 'Attraction', ['attraction'], 'Lure an enemy piece, often the king, onto a bad square, usually with a sacrifice, so your next tactic works.'],
    ['interference', 'Clearance & interference', ['interference', 'clearance'], 'Open or block a line: move your own piece out of the way, or drop one between an enemy piece and what it defends.'],
    ['intermezzo', 'In-between move', ['intermezzo'], 'Before making the obvious recapture, look for an in-between move, like a check or a bigger threat, first.'],
    ['quiet', 'Quiet move', ['quietMove'], 'Not every winning move is a check or a capture. A calm move can set up a threat your opponent can’t meet.'],
    ['promotion', 'Pawn promotion', ['promotion', 'advancedPawn'], 'A pawn near the end is worth almost a queen. Clear its path, or use the threat of promotion to win material.'],
    ['defence', 'Defence', ['defensiveMove', 'equality'], 'Sometimes the best move saves you. Find your opponent’s threat first, then the only move that stops it.'],
    ['zugzwang', 'Zugzwang', ['zugzwang'], 'Every move your opponent has makes things worse for them. Sometimes the strongest move is the one that waits.'],
    ['hanging', 'Hanging piece', ['hangingPiece'], 'A piece that is undefended, or not defended enough, is free. Before every move, check what’s unprotected.'],
    ['sacrifice', 'Sacrifice', ['sacrifice'], 'Giving up material is fine when you get more back: checkmate, or bigger material a few moves later.'],
    ['endgame', 'Endgame', ['endgame'], 'With few pieces left, the king becomes a fighter and passed pawns are gold. Count moves carefully.'],
    ['other', 'Best move', [], 'Look at checks, captures and threats for both sides, then pick the most forcing move.']
  ];
  const CAT = Object.fromEntries(CATS.map(([k, label, themes, tip]) => [k, { label, themes, tip }]));
  const catOf = (themes) => (CATS.find(([, , keys]) => keys.some((t) => themes.includes(t))) || CATS[CATS.length - 1])[0];
  const PATTERNS = {
    backRankMate: 'Back-rank mate: the king is stuck on its home row behind its own pawns.',
    smotheredMate: 'Smothered mate: a knight mates a king boxed in by its own pieces.',
    anastasiaMate: 'Anastasia’s mate: a knight and a rook or queen trap the king on the edge.',
    arabianMate: 'Arabian mate: a rook and knight trap the king in the corner.',
    hookMate: 'Hook mate: rook, knight and pawn work together.',
    bodenMate: 'Boden’s mate: two bishops on crossing diagonals.',
    doubleBishopMate: 'Double-bishop mate: two bishops on neighbouring diagonals.',
    dovetailMate: 'Dovetail mate: the queen mates next to a king blocked by its own pieces.',
    epauletteMate: 'Epaulette mate: the king’s own pieces sit on both sides of it.',
    cornerMate: 'Corner mate: the king is stuck in the corner and a knight finishes it.',
    operaMate: 'Opera mate: a rook gives mate, protected by a bishop.',
    pillsburysMate: 'Pillsbury’s mate: a rook mates while a bishop cuts off the king.',
    morphysMate: 'Morphy’s mate: a bishop mates while a rook cuts off the king.',
    triangleMate: 'Triangle mate: queen and rook form a triangle around the king.',
    vukovicMate: 'Vuković mate: rook and knight, with the knight covering the escape squares.',
    killBoxMate: 'Kill-box mate: rook and queen trap the king in a 3×3 box.',
    swallowstailMate: 'Swallow’s-tail mate: a V-shaped pattern of escape squares, all covered.'
  };
  const NAMES = {
    mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mateIn5: 'Mate in 5+', fork: 'Fork', pin: 'Pin', skewer: 'Skewer',
    discoveredAttack: 'Discovered attack', discoveredCheck: 'Discovered check', doubleCheck: 'Double check', xRayAttack: 'X-ray', trappedPiece: 'Trapped piece',
    capturingDefender: 'Remove the defender', deflection: 'Deflection', attraction: 'Attraction', interference: 'Interference', clearance: 'Clearance',
    intermezzo: 'In-between move', quietMove: 'Quiet move', promotion: 'Promotion', advancedPawn: 'Advanced pawn', defensiveMove: 'Defensive move',
    equality: 'Save the game', zugzwang: 'Zugzwang', hangingPiece: 'Hanging piece', sacrifice: 'Sacrifice', kingsideAttack: 'Kingside attack',
    queensideAttack: 'Queenside attack', exposedKing: 'Exposed king', attackingF2F7: 'Attacking f2/f7', endgame: 'Endgame', rookEndgame: 'Rook endgame',
    pawnEndgame: 'Pawn endgame', bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame', queenEndgame: 'Queen endgame',
    queenRookEndgame: 'Queen & rook endgame', castling: 'Castling', enPassant: 'En passant'
  };
  for (const k in PATTERNS) NAMES[k] = PATTERNS[k].split(':')[0];

