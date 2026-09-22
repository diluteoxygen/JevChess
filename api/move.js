const https = require('https');
const fs = require('fs');
const path = require('path');
const { Chess } = require('chess.js');

const API_KEY = process.env.API_KEY;

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  keepAliveMsecs: 60000,
});

// Load Opening Book
let openingBook = {};
try {
  const bookPath = path.join(__dirname, 'opening_book.json');
  if (fs.existsSync(bookPath)) {
    openingBook = JSON.parse(fs.readFileSync(bookPath, 'utf8'));
  }
} catch (e) {
  console.error('Failed to load opening book:', e);
}

const PIECE_NAMES = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

const PIECE_VALUES = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const CENTER_SQUARES = new Set(['e4', 'd4', 'e5', 'd5', 'c4', 'c5', 'f4', 'f5']);

/**
 * Normalize FEN for opening book lookup:
 * Keeps piece placement, active turn, castling rights, and en passant target square.
 */
function getNormalizedFen(fen) {
  const parts = fen.trim().split(' ');
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

/**
 * Tactical Pre-Filter & Blunder Guard:
 * Performs a shallow 1-ply tactical analysis of candidate moves to:
 * 1. Detect immediate Mate in 1
 * 2. Flag fatal blunders (opponent mate in 1)
 * 3. Flag hanging pieces or net material losses
 * 4. Highlight tactical wins (free captures, forks, pins)
 */
function evaluateTactics(m, currentChess) {
  const sim = new Chess(currentChess.fen());
  let moveResult;
  try {
    moveResult = sim.move(m);
  } catch (e) {
    return { isIllegal: true };
  }

  // 1. Does this move deliver immediate checkmate?
  if (sim.isCheckmate()) {
    return {
      isImmediateMate: true,
      tag: '[TACTICAL WIN: Delivers checkmate!]',
    };
  }

  // 2. Can opponent deliver immediate checkmate in response?
  const opponentReplies = sim.moves({ verbose: true });
  const allowsOpponentMate = opponentReplies.some(r => r.san.includes('#'));
  if (allowsOpponentMate) {
    return {
      isFatalBlunder: true,
      tag: '[FATAL BLUNDER: Allows opponent checkmate in 1! DO NOT PLAY]',
    };
  }

  // 3. Static Exchange / Hanging Piece Check
  // Check if the moved piece is immediately capturable by opponent
  const toSquare = m.to;
  const movedPieceVal = PIECE_VALUES[m.piece];
  const capturedVal = m.captured ? PIECE_VALUES[m.captured] : 0;

  // Find opponent moves that capture on the destination square
  const directCaptures = opponentReplies.filter(r => r.to === toSquare && r.captured);
  let hangingPenalty = '';

  if (directCaptures.length > 0) {
    // Check lowest value attacker
    let minAttackerVal = Infinity;
    directCaptures.forEach(c => {
      const v = PIECE_VALUES[c.piece];
      if (v < minAttackerVal) minAttackerVal = v;
    });

    // If attacked by a piece of lower value, it's a severe blunder
    if (minAttackerVal < movedPieceVal) {
      hangingPenalty = `[BLUNDER: Hangs ${PIECE_NAMES[m.piece]} to lower-value piece on ${toSquare}]`;
    } else {
      // Check if square is defended by friendly pieces
      // Count friendly pieces attacking toSquare on simulated board
      // If undefended, it's a blunder
      const isDefended = isSquareDefended(sim, toSquare, m.color);
      if (!isDefended && movedPieceVal > capturedVal) {
        hangingPenalty = `[TACTICAL LOSS: Leaves ${PIECE_NAMES[m.piece]} undefended on ${toSquare}]`;
      }
    }
  }

  // 4. Tactical Wins (capturing higher-value piece or winning undefended material)
  let tacticalGain = '';
  if (m.captured) {
    const isTargetDefended = isSquareDefended(currentChess, toSquare, m.color === 'w' ? 'b' : 'w');
    if (!isTargetDefended) {
      tacticalGain = `[TACTICAL WIN: Wins undefended ${PIECE_NAMES[m.captured]} on ${toSquare}]`;
    } else if (capturedVal > movedPieceVal) {
      tacticalGain = `[FAVORABLE TRADE: Wins ${PIECE_NAMES[m.captured]} for ${PIECE_NAMES[m.piece]}]`;
    }
  }

  // 5. Fork Detection (attacks two or more valuable pieces)
  let forkTag = '';
  if (!hangingPenalty && (m.piece === 'n' || m.piece === 'p' || m.piece === 'b')) {
    const attacks = getAttackedValuablePieces(sim, toSquare, m.color);
    if (attacks.length >= 2) {
      forkTag = `[FORK: Simultaneously attacks ${attacks.join(' and ')}]`;
    }
  }

  const combinedTag = hangingPenalty || tacticalGain || forkTag || '';
  return {
    isImmediateMate: false,
    isFatalBlunder: allowsOpponentMate,
    tag: combinedTag,
  };
}

/**
 * Check if a square is defended by a specific color
 */
function isSquareDefended(chessInstance, square, defendingColor) {
  // To check if defendingColor attacks `square`, we simulate whose turn it is
  const fenParts = chessInstance.fen().split(' ');
  fenParts[1] = defendingColor; // set turn to defending color
  let testChess;
  try {
    testChess = new Chess(fenParts.join(' '));
    const moves = testChess.moves({ verbose: true });
    return moves.some(m => m.to === square);
  } catch (e) {
    return false;
  }
}

/**
 * Detect valuable pieces attacked from a square
 */
function getAttackedValuablePieces(chessInstance, fromSquare, attackingColor) {
  const moves = chessInstance.moves({ verbose: true });
  const attacked = [];
  moves.filter(m => m.from === fromSquare && m.captured).forEach(m => {
    if (m.captured !== 'p') {
      attacked.push(PIECE_NAMES[m.captured]);
    }
  });
  return attacked;
}

/**
 * Generate a clear tactical/positional description for candidate moves.
 */
function describeMove(m, chess, tacticalInfo) {
  if (m.flags.includes('k')) {
    return `${tacticalInfo.tag} ${m.san}: Kingside castling — secures the king and activates kingside rook`.trim();
  }
  if (m.flags.includes('q')) {
    return `${tacticalInfo.tag} ${m.san}: Queenside castling — secures the king and brings rook to d-file`.trim();
  }
  if (m.flags.includes('e')) {
    return `${tacticalInfo.tag} ${m.san}: En passant capture of pawn on ${m.to[0] + (m.color === 'w' ? '5' : '4')}`.trim();
  }
  if (m.promotion) {
    return `${tacticalInfo.tag} ${m.san}: Promotes pawn to ${PIECE_NAMES[m.promotion]} on ${m.to}`.trim();
  }

  const parts = [];
  if (tacticalInfo.tag) parts.push(tacticalInfo.tag);
  parts.push(`${m.san}:`);

  if (m.captured) {
    parts.push(`Captures ${PIECE_NAMES[m.captured]} on ${m.to}`);
  } else if (CENTER_SQUARES.has(m.to)) {
    parts.push(`Advances ${PIECE_NAMES[m.piece].toLowerCase()} to central square ${m.to}`);
  } else if (m.piece === 'n' || m.piece === 'b') {
    const isBackRank = m.color === 'b' ? m.from[1] === '8' : m.from[1] === '1';
    if (isBackRank) {
      parts.push(`Develops ${PIECE_NAMES[m.piece].toLowerCase()} to ${m.to}`);
    } else {
      parts.push(`Repositions ${PIECE_NAMES[m.piece].toLowerCase()} to ${m.to}`);
    }
  } else if (m.piece === 'p') {
    parts.push(`Pawn push to ${m.to}`);
  } else if (m.piece === 'r') {
    parts.push(`Mobilizes rook to ${m.to}`);
  } else if (m.piece === 'q') {
    parts.push(`Deploys queen to ${m.to}`);
  } else if (m.piece === 'k') {
    parts.push(`Steps king to ${m.to}`);
  }

  if (m.san.includes('#')) {
    parts.push('delivering checkmate!');
  } else if (m.san.includes('+')) {
    parts.push('delivering check');
  }

  return parts.join(' ');
}

function postToTypeSafe(payload) {
  return new Promise((resolve, reject) => {
    const dataString = JSON.stringify(payload);
    const options = {
      hostname: 'api.typesafe.ai',
      port: 443,
      path: '/v1/systemone',
      method: 'POST',
      agent: httpsAgent,
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(dataString),
      },
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', chunk => (body += chunk));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(new Error(`Failed to parse JSON: ${body}`));
          }
        } else {
          reject(new Error(`TypeSafe API error (${res.statusCode}): ${body}`));
        }
      });
    });

    req.on('error', reject);
    req.write(dataString);
    req.end();
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const body = typeof req.body === 'string'
    ? JSON.parse(req.body || '{}')
    : (req.body || {});

  const fen = (body.fen || '').trim();
  const history = Array.isArray(body.history) ? body.history : [];

  if (!fen) {
    res.status(400).json({ error: 'FEN string is required.' });
    return;
  }

  let chess;
  try {
    chess = new Chess(fen);
  } catch (err) {
    res.status(400).json({ error: `Invalid FEN: ${err.message}` });
    return;
  }

  // Check if game is already over
  if (chess.isGameOver()) {
    res.status(200).json({
      isGameOver: true,
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      isStalemate: chess.isStalemate(),
      isThreefoldRepetition: chess.isThreefoldRepetition(),
      isInsufficientMaterial: chess.isInsufficientMaterial(),
      fen: chess.fen(),
    });
    return;
  }

  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    res.status(200).json({
      isGameOver: true,
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      fen: chess.fen(),
    });
    return;
  }

  // =========================================================================
  // 1. OPENING BOOK FAST-PATH (0ms latency for canonical openings)
  // =========================================================================
  const normFen = getNormalizedFen(chess.fen());
  if (openingBook[normFen] && openingBook[normFen].length > 0) {
    const bookOptions = openingBook[normFen];
    const totalWeight = bookOptions.reduce((acc, opt) => acc + opt.weight, 0);
    let rand = Math.random() * totalWeight;
    let chosenBookMove = bookOptions[0];

    for (const opt of bookOptions) {
      if (rand < opt.weight) {
        chosenBookMove = opt;
        break;
      }
      rand -= opt.weight;
    }

    const matchedMove = legalMoves.find(m => m.lan === chosenBookMove.lan);
    if (matchedMove) {
      chess.move(matchedMove);
      res.status(200).json({
        move: matchedMove.lan,
        san: matchedMove.san,
        from: matchedMove.from,
        to: matchedMove.to,
        promotion: matchedMove.promotion,
        fen: chess.fen(),
        eval: {
          score: '0.00',
          confidence: 1.0,
          theme: 'opening_theory',
          description: `${chosenBookMove.name} — Canonical opening book move`,
          isBookMove: true,
        },
        isGameOver: chess.isGameOver(),
        isCheckmate: chess.isCheckmate(),
        isDraw: chess.isDraw(),
        isCheck: chess.inCheck(),
      });
      return;
    }
  }

  // =========================================================================
  // 2. TACTICAL PRE-FILTER & BLUNDER GUARD
  // =========================================================================
  const tacticalReports = new Map();
  let immediateMateMove = null;

  for (const m of legalMoves) {
    const report = evaluateTactics(m, chess);
    tacticalReports.set(m.lan, report);
    if (report.isImmediateMate) {
      immediateMateMove = m;
      break;
    }
  }

  // Instant Checkmate Shortcut (0ms)
  if (immediateMateMove) {
    chess.move(immediateMateMove);
    res.status(200).json({
      move: immediateMateMove.lan,
      san: immediateMateMove.san,
      from: immediateMateMove.from,
      to: immediateMateMove.to,
      promotion: immediateMateMove.promotion,
      fen: chess.fen(),
      eval: {
        score: '+2.00',
        confidence: 1.0,
        theme: 'tactical_strike',
        description: `${immediateMateMove.san}: Delivers checkmate immediately!`,
      },
      isGameOver: true,
      isCheckmate: true,
      isDraw: false,
      isCheck: true,
    });
    return;
  }

  // Forced Move Shortcut (1 legal move available)
  if (legalMoves.length === 1) {
    const forced = legalMoves[0];
    chess.move(forced);
    res.status(200).json({
      move: forced.lan,
      san: forced.san,
      from: forced.from,
      to: forced.to,
      promotion: forced.promotion,
      fen: chess.fen(),
      eval: {
        score: '0.00',
        confidence: 1.0,
        theme: 'forced_move',
        description: `${forced.san}: Only legal move available`,
      },
      isGameOver: chess.isGameOver(),
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      isCheck: chess.inCheck(),
    });
    return;
  }

  // Build criteria map with tactical pre-filter annotations
  const criteria = {};
  legalMoves.forEach(m => {
    const report = tacticalReports.get(m.lan) || { tag: '' };
    criteria[m.lan] = describeMove(m, chess, report);
  });

  const moveNum = Math.floor(history.length / 2) + 1;
  const turnColor = chess.turn() === 'b' ? 'Black' : 'White';
  const moveHistoryStr = history.length > 0 ? history.join(' ') : 'Opening position';
  const checkStatus = chess.inCheck() ? `(${turnColor} is currently in CHECK!)` : '';

  const state = `Move ${moveNum}: ${turnColor} to move ${checkStatus}.\nMove History: ${moveHistoryStr}\nFEN: ${chess.fen()}\nBoard:\n${chess.ascii()}`;

  try {
    const payload = {
      model: 'jev-latest',
      state,
      questions: {
        best_move: {
          type: 'choice',
          instructions: `You are playing chess as ${turnColor}. Given the current board position and tactical annotations, select the single strongest legal move for ${turnColor}. Strictly avoid any moves tagged with [BLUNDER] or [FATAL BLUNDER]. Prioritize moves tagged with [TACTICAL WIN] or principled center control and king safety.`,
          criteria,
        },
        position_eval: {
          type: 'score',
          instructions: `How would you evaluate ${turnColor}'s overall position on the board right now?`,
          criteria: [
            `Decisively lost for ${turnColor} (severe material loss or unstoppable checkmate threat)`,
            `Disadvantageous for ${turnColor} (under pressure, passive, or down material)`,
            `Balanced / equal position with dynamic counterplay for both sides`,
            `Advantageous for ${turnColor} (superior piece activity, pawn structure, or material lead)`,
            `Decisively winning for ${turnColor} (clear winning advantage or dominant material lead)`,
          ],
        },
        strategic_theme: {
          type: 'choice',
          instructions: `What is the primary strategic or tactical theme guiding ${turnColor}'s choice in this position?`,
          criteria: {
            king_safety: 'Prioritizing king defense, castling, or escaping tactical threats',
            center_control: 'Contesting, anchoring, or claiming central squares (e4, d4, e5, d5)',
            piece_development: 'Developing minor pieces to active, coordinated outposts',
            tactical_strike: 'Tactical capture, fork, pin, skewer, or check',
            pawn_structure: 'Solidifying or breaking pawn chains to open favorable lines',
            prophylaxis: 'Preventing the opponent upcoming tactical ideas and counterplay',
          },
        },
      },
    };

    const data = await postToTypeSafe(payload);
    const answers = data.answers || {};

    const bestMoveAns = answers.best_move || {};
    const evalAns = answers.position_eval || {};
    const themeAns = answers.strategic_theme || {};

    let chosenLan = bestMoveAns.choice;
    let chosenMove = legalMoves.find(m => m.lan === chosenLan);

    // Blunder Guard verification: If JEV picked a fatal blunder, choose the highest-rated safe alternative
    const chosenReport = chosenMove ? tacticalReports.get(chosenMove.lan) : null;
    if (!chosenMove || (chosenReport && chosenReport.isFatalBlunder)) {
      const nonBlunderMoves = legalMoves.filter(m => {
        const r = tacticalReports.get(m.lan);
        return !r || !r.isFatalBlunder;
      });
      const pool = nonBlunderMoves.length > 0 ? nonBlunderMoves : legalMoves;
      const probs = bestMoveAns.probabilities || {};
      let maxP = -1;
      let maxMove = pool[0];
      pool.forEach(m => {
        const p = probs[m.lan] || 0;
        if (p > maxP) {
          maxP = p;
          maxMove = m;
        }
      });
      chosenMove = maxMove;
      chosenLan = chosenMove.lan;
    }

    // Execute the chosen move
    chess.move(chosenMove);

    // Normalize eval score: 0..4 where 2.0 is equal (0.00). Ranges from -2.00 to +2.00
    const rawScore = typeof evalAns.score === 'number' ? evalAns.score : 2.0;
    const normalizedEval = (rawScore - 2.0).toFixed(2);

    const result = {
      move: chosenMove.lan,
      san: chosenMove.san,
      from: chosenMove.from,
      to: chosenMove.to,
      promotion: chosenMove.promotion,
      fen: chess.fen(),
      eval: {
        score: normalizedEval,
        rawScore,
        confidence: bestMoveAns.confidence || 0,
        probabilities: bestMoveAns.probabilities || {},
        theme: themeAns.choice || 'piece_development',
        description: criteria[chosenMove.lan] || chosenMove.san,
      },
      isGameOver: chess.isGameOver(),
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      isStalemate: chess.isStalemate(),
      isThreefoldRepetition: chess.isThreefoldRepetition(),
      isInsufficientMaterial: chess.isInsufficientMaterial(),
      isCheck: chess.inCheck(),
    };

    res.status(200).json(result);
  } catch (err) {
    console.error('Error in /api/move:', err);

    // Fallback: Pick highest quality non-blunder move
    const safeMoves = legalMoves.filter(m => {
      const r = tacticalReports.get(m.lan);
      return !r || !r.isFatalBlunder;
    });
    const pool = safeMoves.length > 0 ? safeMoves : legalMoves;

    let fallback = pool.find(m => m.san.includes('#')) ||
                   pool.find(m => m.captured) ||
                   pool.find(m => CENTER_SQUARES.has(m.to)) ||
                   pool[0];

    chess.move(fallback);

    res.status(200).json({
      move: fallback.lan,
      san: fallback.san,
      from: fallback.from,
      to: fallback.to,
      promotion: fallback.promotion,
      fen: chess.fen(),
      eval: {
        score: '0.00',
        confidence: 0.5,
        theme: 'piece_development',
        description: describeMove(fallback, chess, tacticalReports.get(fallback.lan) || { tag: '' }),
        note: 'Fallback move applied due to temporary API timeout',
      },
      isGameOver: chess.isGameOver(),
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      isCheck: chess.inCheck(),
    });
  }
};
