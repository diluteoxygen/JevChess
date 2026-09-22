const https = require('https');
const { Chess } = require('chess.js');

const API_KEY = process.env.API_KEY;

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  keepAliveMsecs: 60000,
});

const PIECE_NAMES = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

const CENTER_SQUARES = new Set(['e4', 'd4', 'e5', 'd5', 'c4', 'c5', 'f4', 'f5']);

/**
 * Generate a clear, informative tactical/positional description for a candidate legal move.
 */
function describeMove(m, chess) {
  if (m.flags.includes('k')) {
    return `${m.san}: Kingside castling — secures the king and activates kingside rook`;
  }
  if (m.flags.includes('q')) {
    return `${m.san}: Queenside castling — secures the king and brings rook to d-file`;
  }
  if (m.flags.includes('e')) {
    return `${m.san}: En passant capture of pawn on ${m.to[0] + (m.color === 'w' ? '5' : '4')}`;
  }
  if (m.promotion) {
    return `${m.san}: Promotes pawn to ${PIECE_NAMES[m.promotion]} on ${m.to}`;
  }

  const parts = [`${m.san}:`];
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

  // Edge case: Exactly 1 legal move (forced move) -> play instantly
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

  // Build criteria map for candidate moves
  const criteria = {};
  legalMoves.forEach(m => {
    criteria[m.lan] = describeMove(m, chess);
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
          instructions: `You are playing chess as ${turnColor}. Given the current board position, piece placements, and game history, select the single strongest and most principled legal move for ${turnColor}. Evaluate king safety, center control, piece coordination, tactical threats, and long-term structure.`,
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

    // Fallback if JEV returned an unlisted choice or probability fallback
    if (!chosenMove) {
      const probs = bestMoveAns.probabilities || {};
      let maxP = -1;
      let maxMove = legalMoves[0];
      legalMoves.forEach(m => {
        const p = probs[m.lan] || 0;
        if (p > maxP) {
          maxP = p;
          maxMove = m;
        }
      });
      chosenMove = maxMove;
      chosenLan = chosenMove.lan;
    }

    // Execute the chosen move on the chess instance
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

    // If API call fails, fallback to best heuristic legal move so game continues smoothly
    // Priority: Checkmate > Capture > Center move > First legal move
    let fallback = legalMoves.find(m => m.san.includes('#')) ||
                   legalMoves.find(m => m.captured) ||
                   legalMoves.find(m => CENTER_SQUARES.has(m.to)) ||
                   legalMoves[0];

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
        description: describeMove(fallback, chess),
        note: 'Fallback move applied due to temporary API timeout',
      },
      isGameOver: chess.isGameOver(),
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      isCheck: chess.inCheck(),
    });
  }
};
