// ==========================================================================
// JEV · CHESS — Pure Architectural Monochrome Chess Engine & UI
// Precision Vector Chess · TypeSafe JEV System One Integration
// ==========================================================================

import { Chess } from './lib/chess.js';

// DOM Elements
const boardEl = document.getElementById('chess-board');
const statusBadge = document.getElementById('status-badge');
const btnUndo = document.getElementById('btn-undo');
const btnNew = document.getElementById('btn-new');

const capturedBlackEl = document.getElementById('captured-black');
const capturedWhiteEl = document.getElementById('captured-white');
const advWhiteEl = document.getElementById('adv-white');
const advBlackEl = document.getElementById('adv-black');

const valEval = document.getElementById('val-eval');
const valConf = document.getElementById('val-conf');
const valTheme = document.getElementById('val-theme');
const valThought = document.getElementById('val-thought');

const promotionModal = document.getElementById('promotion-modal');
const gameoverModal = document.getElementById('gameover-modal');
const gameoverTitle = document.getElementById('gameover-title');
const gameoverSubtitle = document.getElementById('gameover-subtitle');
const btnPlayAgain = document.getElementById('btn-play-again');

// Game State
let chess = new Chess();
let selectedSquare = null;
let legalMovesForSelected = [];
let lastMove = null; // { from, to }
let moveHistory = [];
let isWaitingForJev = false;
let pendingPromotion = null; // { from, to }

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const STARTING_PIECES = {
  w: { p: 8, n: 2, b: 2, r: 2, q: 1 },
  b: { p: 8, n: 2, b: 2, r: 2, q: 1 },
};

// ==========================================================================
// Procedural Web Audio Sound Engine (Zero external dependencies)
// ==========================================================================
let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playSound(type) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (type === 'move') {
      // Crisp mechanical chess piece click
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.04);
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    } else if (type === 'capture') {
      // Solid capture impact
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.06);
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (type === 'check') {
      // Harmonic alert chime
      [523.25, 659.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.04);
        gain.gain.setValueAtTime(0.2, now + i * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.04);
        osc.stop(now + i * 0.04 + 0.19);
      });
    } else if (type === 'gameover') {
      // Concluding resonant triad
      [440, 554.37, 659.25].forEach(freq => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.65);
      });
    }
  } catch (e) {
    // Ignore audio errors if audio context blocked by browser
  }
}

// ==========================================================================
// Board Rendering
// ==========================================================================

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function renderBoard() {
  boardEl.innerHTML = '';

  const inCheck = chess.inCheck();
  const turn = chess.turn();

  // Find King square if in check
  let checkedKingSquare = null;
  if (inCheck) {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = FILES[f] + RANKS[r];
        const piece = chess.get(sq);
        if (piece && piece.type === 'k' && piece.color === turn) {
          checkedKingSquare = sq;
          break;
        }
      }
      if (checkedKingSquare) break;
    }
  }

  // Legal destinations set for fast lookup
  const legalTargets = new Map();
  legalMovesForSelected.forEach(m => {
    legalTargets.set(m.to, m);
  });

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const file = FILES[f];
      const rank = RANKS[r];
      const square = file + rank;
      const isLight = (f + r) % 2 === 0;

      const sqEl = document.createElement('div');
      sqEl.className = `square ${isLight ? 'light' : 'dark'}`;
      sqEl.dataset.square = square;

      // Coordinate indicators
      if (f === 0) {
        const rankLabel = document.createElement('span');
        rankLabel.className = 'coord-rank';
        rankLabel.textContent = rank;
        sqEl.appendChild(rankLabel);
      }
      if (r === 7) {
        const fileLabel = document.createElement('span');
        fileLabel.className = 'coord-file';
        fileLabel.textContent = file;
        sqEl.appendChild(fileLabel);
      }

      // Highlights
      if (selectedSquare === square) {
        sqEl.classList.add('selected');
      }
      if (lastMove && (lastMove.from === square || lastMove.to === square)) {
        sqEl.classList.add('last-move');
      }
      if (checkedKingSquare === square) {
        sqEl.classList.add('in-check');
      }

      // Legal move target dots / capture rings
      if (legalTargets.has(square)) {
        const targetMove = legalTargets.get(square);
        if (targetMove.captured || (targetMove.flags && targetMove.flags.includes('e'))) {
          sqEl.classList.add('legal-capture');
        } else {
          sqEl.classList.add('legal-target');
        }
      }

      // Piece rendering
      const piece = chess.get(square);
      if (piece) {
        const img = document.createElement('img');
        img.className = `piece ${piece.color === 'w' ? 'white' : 'black'}`;
        img.src = `pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
        img.alt = `${piece.color}${piece.type}`;
        sqEl.appendChild(img);
      }

      // Click listener
      sqEl.addEventListener('click', () => onSquareClicked(square));

      boardEl.appendChild(sqEl);
    }
  }

  updateCapturedAndMaterial();
  updateStatusDisplay();
}

// ==========================================================================
// Interaction: Click to Move / Select
// ==========================================================================

function onSquareClicked(square) {
  if (isWaitingForJev || chess.isGameOver()) return;

  const piece = chess.get(square);

  // 1. If nothing is selected yet
  if (!selectedSquare) {
    if (piece && piece.color === 'w') {
      selectedSquare = square;
      legalMovesForSelected = chess.moves({ square, verbose: true });
      renderBoard();
    }
    return;
  }

  // 2. If a piece is already selected
  // Check if clicked square is a legal destination
  const matchedMove = legalMovesForSelected.find(m => m.to === square);

  if (matchedMove) {
    // Check if this move is a pawn promotion
    const isPawn = matchedMove.piece === 'p';
    const isPromotionRank = square[1] === '8';
    if (isPawn && isPromotionRank) {
      pendingPromotion = { from: selectedSquare, to: square };
      promotionModal.classList.remove('hidden');
      return;
    }

    // Execute standard move
    executeUserMove({
      from: selectedSquare,
      to: square,
    });
    return;
  }

  // If clicked another white piece, switch selection
  if (piece && piece.color === 'w') {
    selectedSquare = square;
    legalMovesForSelected = chess.moves({ square, verbose: true });
    renderBoard();
    return;
  }

  // Deselect on empty square or invalid move
  selectedSquare = null;
  legalMovesForSelected = [];
  renderBoard();
}

// ==========================================================================
// Execute User Move & Call JEV
// ==========================================================================

async function executeUserMove(moveObj) {
  let moveResult;
  try {
    moveResult = chess.move(moveObj);
  } catch (err) {
    console.error('Invalid move:', err);
    selectedSquare = null;
    legalMovesForSelected = [];
    renderBoard();
    return;
  }

  if (!moveResult) return;

  // Sound effect
  if (moveResult.captured) {
    playSound('capture');
  } else {
    playSound('move');
  }

  lastMove = { from: moveResult.from, to: moveResult.to };
  moveHistory.push(moveResult.san);
  selectedSquare = null;
  legalMovesForSelected = [];
  renderBoard();

  // Check if game over after White's move
  if (checkAndHandleGameOver()) {
    return;
  }

  if (chess.inCheck()) {
    playSound('check');
  }

  // JEV's turn
  isWaitingForJev = true;
  updateStatusDisplay();

  try {
    const res = await fetch('/api/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: chess.fen(),
        history: moveHistory,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();

    if (data.isGameOver && !data.move) {
      isWaitingForJev = false;
      checkAndHandleGameOver();
      renderBoard();
      return;
    }

    // Apply Jev's move
    let jevMoveResult;
    try {
      jevMoveResult = chess.move(data.move);
    } catch (e) {
      jevMoveResult = chess.move({
        from: data.from,
        to: data.to,
        promotion: data.promotion,
      });
    }

    if (jevMoveResult) {
      if (jevMoveResult.captured) {
        playSound('capture');
      } else {
        playSound('move');
      }

      lastMove = { from: jevMoveResult.from, to: jevMoveResult.to };
      moveHistory.push(jevMoveResult.san);
    }

    // Update JEV Telemetry
    if (data.eval) {
      valEval.textContent = data.eval.score > 0 ? `+${data.eval.score}` : `${data.eval.score}`;
      valConf.textContent = `${Math.round((data.eval.confidence || 0) * 100)}%`;
      valTheme.textContent = (data.eval.theme || 'STRATEGY').replace('_', ' ').toUpperCase();
      valThought.textContent = data.eval.description || jevMoveResult.san;
    }

    if (chess.inCheck()) {
      playSound('check');
    }

    isWaitingForJev = false;
    checkAndHandleGameOver();
    renderBoard();
  } catch (err) {
    console.error('Error getting JEV move:', err);
    isWaitingForJev = false;
    valThought.textContent = 'Connection interrupted. Please try another move.';
    updateStatusDisplay();
    renderBoard();
  }
}

// ==========================================================================
// Pawn Promotion Handler
// ==========================================================================

document.querySelectorAll('.promo-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const piece = btn.dataset.piece;
    promotionModal.classList.add('hidden');
    if (pendingPromotion) {
      const move = {
        from: pendingPromotion.from,
        to: pendingPromotion.to,
        promotion: piece,
      };
      pendingPromotion = null;
      executeUserMove(move);
    }
  });
});

// ==========================================================================
// Status & Material Calculation
// ==========================================================================

function updateCapturedAndMaterial() {
  const currentCounts = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };

  let whiteScore = 0;
  let blackScore = 0;

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = FILES[f] + RANKS[r];
      const p = chess.get(sq);
      if (p && p.type !== 'k') {
        currentCounts[p.color][p.type]++;
        if (p.color === 'w') whiteScore += PIECE_VALUES[p.type];
        if (p.color === 'b') blackScore += PIECE_VALUES[p.type];
      }
    }
  }

  // Pieces captured by White (missing Black pieces)
  capturedBlackEl.innerHTML = '';
  ['q', 'r', 'b', 'n', 'p'].forEach(type => {
    const missing = STARTING_PIECES.b[type] - currentCounts.b[type];
    for (let i = 0; i < missing; i++) {
      const img = document.createElement('img');
      img.className = 'captured-icon';
      img.src = `pieces/b${type.toUpperCase()}.svg`;
      capturedBlackEl.appendChild(img);
    }
  });

  // Pieces captured by Black (missing White pieces)
  capturedWhiteEl.innerHTML = '';
  ['q', 'r', 'b', 'n', 'p'].forEach(type => {
    const missing = STARTING_PIECES.w[type] - currentCounts.w[type];
    for (let i = 0; i < missing; i++) {
      const img = document.createElement('img');
      img.className = 'captured-icon';
      img.src = `pieces/w${type.toUpperCase()}.svg`;
      capturedWhiteEl.appendChild(img);
    }
  });

  // Material differential
  const diff = whiteScore - blackScore;
  if (diff > 0) {
    advWhiteEl.textContent = `+${diff}`;
    advBlackEl.textContent = '';
  } else if (diff < 0) {
    advWhiteEl.textContent = '';
    advBlackEl.textContent = `+${Math.abs(diff)}`;
  } else {
    advWhiteEl.textContent = '';
    advBlackEl.textContent = '';
  }
}

function updateStatusDisplay() {
  statusBadge.className = 'status-badge';

  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'JEV WINS' : 'YOU WIN';
    statusBadge.textContent = `CHECKMATE — ${winner}`;
    statusBadge.classList.add('check');
    return;
  }

  if (chess.isDraw()) {
    if (chess.isStalemate()) {
      statusBadge.textContent = 'DRAW — STALEMATE';
    } else if (chess.isThreefoldRepetition()) {
      statusBadge.textContent = 'DRAW — THREEFOLD REPETITION';
    } else if (chess.isInsufficientMaterial()) {
      statusBadge.textContent = 'DRAW — INSUFFICIENT MATERIAL';
    } else {
      statusBadge.textContent = 'DRAW';
    }
    return;
  }

  if (isWaitingForJev) {
    statusBadge.textContent = 'JEV THINKING...';
    statusBadge.classList.add('thinking');
    return;
  }

  if (chess.inCheck()) {
    statusBadge.textContent = 'CHECK';
    statusBadge.classList.add('check');
    return;
  }

  statusBadge.textContent = chess.turn() === 'w' ? 'WHITE TO MOVE' : 'BLACK TO MOVE';
}

function checkAndHandleGameOver() {
  if (!chess.isGameOver()) return false;

  playSound('gameover');

  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'JEV' : 'YOU';
    gameoverTitle.textContent = 'CHECKMATE';
    gameoverSubtitle.textContent = `${winner} won by checkmate in ${Math.ceil(moveHistory.length / 2)} moves.`;
  } else if (chess.isStalemate()) {
    gameoverTitle.textContent = 'STALEMATE';
    gameoverSubtitle.textContent = 'The game is a draw by stalemate.';
  } else if (chess.isThreefoldRepetition()) {
    gameoverTitle.textContent = 'DRAW';
    gameoverSubtitle.textContent = 'Draw by threefold repetition.';
  } else if (chess.isInsufficientMaterial()) {
    gameoverTitle.textContent = 'DRAW';
    gameoverSubtitle.textContent = 'Draw by insufficient material to checkmate.';
  } else {
    gameoverTitle.textContent = 'DRAW';
    gameoverSubtitle.textContent = 'The game ended in a draw.';
  }

  gameoverModal.classList.remove('hidden');
  return true;
}

// ==========================================================================
// Control Buttons: Undo & New Game
// ==========================================================================

btnUndo.addEventListener('click', () => {
  if (isWaitingForJev || moveHistory.length === 0) return;

  // Undo Jev's move + User's move so it returns to User's turn
  if (moveHistory.length >= 2) {
    chess.undo();
    chess.undo();
    moveHistory.pop();
    moveHistory.pop();
  } else if (moveHistory.length === 1) {
    chess.undo();
    moveHistory.pop();
  }

  lastMove = null;
  selectedSquare = null;
  legalMovesForSelected = [];
  gameoverModal.classList.add('hidden');
  valThought.textContent = 'Move undone. Your turn.';
  renderBoard();
});

btnNew.addEventListener('click', () => {
  startNewGame();
});

btnPlayAgain.addEventListener('click', () => {
  gameoverModal.classList.add('hidden');
  startNewGame();
});

function startNewGame() {
  chess = new Chess();
  selectedSquare = null;
  legalMovesForSelected = [];
  lastMove = null;
  moveHistory = [];
  isWaitingForJev = false;
  pendingPromotion = null;

  valEval.textContent = '0.00';
  valConf.textContent = '--';
  valTheme.textContent = '--';
  valThought.textContent = "Waiting for White's opening move...";

  gameoverModal.classList.add('hidden');
  promotionModal.classList.add('hidden');
  renderBoard();
}

// Initial Board Render
renderBoard();
