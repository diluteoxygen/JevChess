// ==========================================================================
// JEV · CHESS — Pure Architectural Monochrome Chess Engine & UI
// Precision Vector Chess · FLIP Animations · Drag & Drop · Annotations
// ==========================================================================

import { Chess } from './lib/chess.js';

// DOM Elements
const boardEl = document.getElementById('chess-board');
const boardWrapper = document.querySelector('.board-wrapper');
const annotSvg = document.getElementById('board-annotations');
const annotSquaresG = document.getElementById('annot-squares');
const annotArrowsG = document.getElementById('annot-arrows');
const statusBadge = document.getElementById('status-badge');
const btnNew = document.getElementById('btn-new');

const startModal = document.getElementById('start-modal');
const btnChooseWhite = document.getElementById('btn-choose-white');
const btnChooseBlack = document.getElementById('btn-choose-black');

const capturedTopPiecesEl = document.getElementById('captured-top-pieces');
const capturedBottomPiecesEl = document.getElementById('captured-bottom-pieces');
const advTopEl = document.getElementById('adv-top');
const advBottomEl = document.getElementById('adv-bottom');

const valEval = document.getElementById('val-eval');
const valConf = document.getElementById('val-conf');
const valTheme = document.getElementById('val-theme');
const valThought = document.getElementById('val-thought');

const dragGhost = document.getElementById('drag-ghost');
const dragGhostImg = document.getElementById('drag-ghost-img');

const promotionModal = document.getElementById('promotion-modal');
const gameoverModal = document.getElementById('gameover-modal');
const gameoverTitle = document.getElementById('gameover-title');
const gameoverSubtitle = document.getElementById('gameover-subtitle');
const btnPlayAgain = document.getElementById('btn-play-again');

// Game State
let chess = new Chess();
let playerColor = 'w'; // 'w' = White, 'b' = Black
let selectedSquare = null;
let legalMovesForSelected = [];
let lastMove = null; // { from, to }
let moveHistory = [];
let isWaitingForJev = false;
let pendingPromotion = null; // { from, to }

// Drag & Drop State
let isDragging = false;
let dragStartSquare = null;
let dragStartPosition = { x: 0, y: 0 };
let hasMovedPointer = false;

// Right-Click Annotation State
let isDrawingArrow = false;
let arrowStartSquare = null;
const activeArrows = new Set(); // Set of "from-to" strings
const activeSquareHighlights = new Set(); // Set of square names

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
// Board Geometry & Orientation
// ==========================================================================

function getFiles() {
  return playerColor === 'w'
    ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'];
}

function getRanks() {
  return playerColor === 'w'
    ? ['8', '7', '6', '5', '4', '3', '2', '1']
    : ['1', '2', '3', '4', '5', '6', '7', '8'];
}

/**
 * Get square name from client coordinates (x, y)
 */
function getSquareFromPoint(clientX, clientY) {
  const rect = boardEl.getBoundingClientRect();
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return null;
  }
  const files = getFiles();
  const ranks = getRanks();
  const fileIdx = Math.floor(((clientX - rect.left) / rect.width) * 8);
  const rankIdx = Math.floor(((clientY - rect.top) / rect.height) * 8);
  if (fileIdx >= 0 && fileIdx < 8 && rankIdx >= 0 && rankIdx < 8) {
    return files[fileIdx] + ranks[rankIdx];
  }
  return null;
}

/**
 * Get center coordinates of a square relative to the board
 */
function getSquareCenter(square) {
  const rect = boardEl.getBoundingClientRect();
  const files = getFiles();
  const ranks = getRanks();
  const f = files.indexOf(square[0]);
  const r = ranks.indexOf(square[1]);
  if (f === -1 || r === -1) return null;
  const sqW = rect.width / 8;
  const sqH = rect.height / 8;
  return {
    x: f * sqW + sqW / 2,
    y: r * sqH + sqH / 2,
    width: sqW,
    height: sqH,
  };
}

// ==========================================================================
// Board Rendering
// ==========================================================================

function renderBoard() {
  boardEl.innerHTML = '';

  const inCheck = chess.inCheck();
  const turn = chess.turn();
  const files = getFiles();
  const ranks = getRanks();

  // Find King square if in check
  let checkedKingSquare = null;
  if (inCheck) {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = files[f] + ranks[r];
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
      const file = files[f];
      const rank = ranks[r];
      const square = file + rank;
      // Algebraic light/dark parity is absolute (based on file/rank index)
      const absFileIdx = 'abcdefgh'.indexOf(file);
      const absRankIdx = parseInt(rank, 10) - 1;
      const isLight = (absFileIdx + absRankIdx) % 2 !== 0;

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
        img.draggable = false;
        sqEl.appendChild(img);

        // Make user's pieces draggable
        if (piece.color === playerColor && !isWaitingForJev && !chess.isGameOver()) {
          sqEl.classList.add('draggable-piece');
        }
      }

      boardEl.appendChild(sqEl);
    }
  }

  updateCapturedAndMaterial();
  updateStatusDisplay();
  renderAnnotations();
}

// ==========================================================================
// FLIP Animated Piece Movement
// ==========================================================================

/**
 * Executes a move with smooth FLIP animation
 */
function animateAndExecuteMove(moveObj, onComplete) {
  const fromEl = boardEl.querySelector(`[data-square="${moveObj.from}"]`);
  const toEl = boardEl.querySelector(`[data-square="${moveObj.to}"]`);

  if (!fromEl || !toEl) {
    onComplete();
    return;
  }

  const pieceImg = fromEl.querySelector('.piece');
  const targetImg = toEl.querySelector('.piece');

  if (!pieceImg) {
    onComplete();
    return;
  }

  // 1. FIRST: Get starting position
  const fromRect = pieceImg.getBoundingClientRect();
  const toRect = toEl.getBoundingClientRect();

  // If capture, fade out defending piece
  if (targetImg) {
    targetImg.classList.add('captured-fade');
  }

  // 2. LAST: Compute inverted deltas
  const dx = fromRect.left - toRect.left;
  const dy = fromRect.top - toRect.top;

  // 3. INVERT: Set transform to initial position
  pieceImg.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

  // Move DOM node to target square so it renders at target in next frame
  toEl.appendChild(pieceImg);

  // 4. PLAY: Transition to (0, 0, 0) in next frame
  requestAnimationFrame(() => {
    pieceImg.classList.add('sliding');
    pieceImg.style.transform = 'translate3d(0, 0, 0)';

    pieceImg.addEventListener(
      'transitionend',
      () => {
        pieceImg.classList.remove('sliding');
        pieceImg.style.transform = '';
        onComplete();
      },
      { once: true }
    );
  });
}

// ==========================================================================
// Fluid Drag-and-Drop & Click-to-Move (Pointer Events)
// ==========================================================================

boardEl.addEventListener('pointerdown', (e) => {
  // Left button only for moving
  if (e.button !== 0) return;

  // Clear annotations on any left click
  clearAnnotations();

  if (isWaitingForJev || chess.isGameOver()) return;

  const square = getSquareFromPoint(e.clientX, e.clientY);
  if (!square) return;

  const piece = chess.get(square);

  // If user clicks a legal target for currently selected piece
  if (selectedSquare && legalMovesForSelected.some(m => m.to === square)) {
    handleMoveSelection(selectedSquare, square);
    return;
  }

  // Start drag if clicking player's piece
  if (piece && piece.color === playerColor && chess.turn() === playerColor) {
    isDragging = true;
    dragStartSquare = square;
    dragStartPosition = { x: e.clientX, y: e.clientY };
    hasMovedPointer = false;

    // Highlight selected piece & legal destinations
    selectedSquare = square;
    legalMovesForSelected = chess.moves({ square, verbose: true });
    renderBoard();

    // Setup floating drag ghost
    const sqEl = boardEl.querySelector(`[data-square="${square}"]`);
    if (sqEl) {
      sqEl.classList.add('is-dragging');
      const sqRect = sqEl.getBoundingClientRect();
      dragGhost.style.width = `${sqRect.width * 0.85}px`;
      dragGhost.style.height = `${sqRect.height * 0.85}px`;
      dragGhostImg.src = `pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
      dragGhost.style.transform = `translate3d(${e.clientX - sqRect.width * 0.42}px, ${e.clientY - sqRect.height * 0.42}px, 0)`;
      dragGhost.classList.remove('hidden');
    }
  } else {
    // Deselect
    selectedSquare = null;
    legalMovesForSelected = [];
    renderBoard();
  }
});

window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;

  const dx = e.clientX - dragStartPosition.x;
  const dy = e.clientY - dragStartPosition.y;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
    hasMovedPointer = true;
  }

  const ghostW = parseFloat(dragGhost.style.width) || 50;
  const ghostH = parseFloat(dragGhost.style.height) || 50;
  dragGhost.style.transform = `translate3d(${e.clientX - ghostW / 2}px, ${e.clientY - ghostH / 2}px, 0)`;
});

window.addEventListener('pointerup', (e) => {
  if (!isDragging) return;

  isDragging = false;
  dragGhost.classList.add('hidden');

  const startSqEl = boardEl.querySelector(`[data-square="${dragStartSquare}"]`);
  if (startSqEl) {
    startSqEl.classList.remove('is-dragging');
  }

  const destSquare = getSquareFromPoint(e.clientX, e.clientY);

  // If dragged to a different square
  if (hasMovedPointer && destSquare && destSquare !== dragStartSquare) {
    if (legalMovesForSelected.some(m => m.to === destSquare)) {
      handleMoveSelection(dragStartSquare, destSquare);
      return;
    }
  }

  // If clicked without dragging, keep selection active for click-to-move
  if (!hasMovedPointer) {
    return;
  }

  // Dropped on invalid square
  renderBoard();
});

function handleMoveSelection(fromSquare, toSquare) {
  const matchedMove = legalMovesForSelected.find(m => m.to === toSquare);
  if (!matchedMove) return;

  // Pawn promotion check
  const isPawn = matchedMove.piece === 'p';
  const isPromotionRank = (playerColor === 'w' && toSquare[1] === '8') ||
                          (playerColor === 'b' && toSquare[1] === '1');

  if (isPawn && isPromotionRank) {
    pendingPromotion = { from: fromSquare, to: toSquare };
    updatePromotionModalPieces();
    promotionModal.classList.remove('hidden');
    return;
  }

  executeUserMove({
    from: fromSquare,
    to: toSquare,
  });
}

function updatePromotionModalPieces() {
  const color = playerColor;
  ['q', 'r', 'b', 'n'].forEach(type => {
    const img = document.getElementById(`promo-img-${type}`);
    if (img) {
      img.src = `pieces/${color}${type.toUpperCase()}.svg`;
    }
  });
}

// ==========================================================================
// Right-Click Vector Arrow & Square Annotations
// ==========================================================================

boardWrapper.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

boardWrapper.addEventListener('mousedown', (e) => {
  if (e.button === 2) {
    // Right click start
    const sq = getSquareFromPoint(e.clientX, e.clientY);
    if (sq) {
      isDrawingArrow = true;
      arrowStartSquare = sq;
    }
  }
});

boardWrapper.addEventListener('mousemove', (e) => {
  if (!isDrawingArrow || !arrowStartSquare) return;

  const currentSq = getSquareFromPoint(e.clientX, e.clientY);
  renderPreviewArrow(arrowStartSquare, currentSq, e.clientX, e.clientY);
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 2 && isDrawingArrow) {
    isDrawingArrow = false;
    const endSquare = getSquareFromPoint(e.clientX, e.clientY);

    if (arrowStartSquare && endSquare) {
      if (arrowStartSquare === endSquare) {
        // Toggle square highlight
        if (activeSquareHighlights.has(endSquare)) {
          activeSquareHighlights.delete(endSquare);
        } else {
          activeSquareHighlights.add(endSquare);
        }
      } else {
        // Toggle arrow
        const key = `${arrowStartSquare}-${endSquare}`;
        if (activeArrows.has(key)) {
          activeArrows.delete(key);
        } else {
          activeArrows.add(key);
        }
      }
    }

    arrowStartSquare = null;
    clearPreviewArrow();
    renderAnnotations();
  }
});

function clearAnnotations() {
  if (activeArrows.size > 0 || activeSquareHighlights.size > 0) {
    activeArrows.clear();
    activeSquareHighlights.clear();
    renderAnnotations();
  }
}

function renderAnnotations() {
  annotSquaresG.innerHTML = '';
  annotArrowsG.innerHTML = '';

  // Render square highlights
  activeSquareHighlights.forEach(sq => {
    const pt = getSquareCenter(sq);
    if (pt) {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', pt.x - pt.width / 2);
      rect.setAttribute('y', pt.y - pt.height / 2);
      rect.setAttribute('width', pt.width);
      rect.setAttribute('height', pt.height);
      rect.setAttribute('class', 'annot-square');
      annotSquaresG.appendChild(rect);
    }
  });

  // Render arrows
  activeArrows.forEach(arrowKey => {
    const [from, to] = arrowKey.split('-');
    const p1 = getSquareCenter(from);
    const p2 = getSquareCenter(to);
    if (p1 && p2) {
      drawArrowPath(annotArrowsG, p1, p2, false);
    }
  });
}

function renderPreviewArrow(fromSq, toSq, clientX, clientY) {
  clearPreviewArrow();
  const p1 = getSquareCenter(fromSq);
  if (!p1) return;

  let p2 = toSq ? getSquareCenter(toSq) : null;
  if (!p2) {
    const boardRect = boardEl.getBoundingClientRect();
    p2 = {
      x: clientX - boardRect.left,
      y: clientY - boardRect.top,
    };
  }

  drawArrowPath(annotArrowsG, p1, p2, true);
}

function clearPreviewArrow() {
  const existing = annotArrowsG.querySelector('.annot-arrow.preview');
  if (existing) existing.remove();
}

function drawArrowPath(container, p1, p2, isPreview) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) return;

  // Shorten endpoint slightly so arrowhead aligns cleanly with square center
  const shorten = isPreview ? 8 : 14;
  const endX = p2.x - (dx / dist) * shorten;
  const endY = p2.y - (dy / dist) * shorten;

  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', p1.x);
  line.setAttribute('y1', p1.y);
  line.setAttribute('x2', endX);
  line.setAttribute('y2', endY);
  line.setAttribute('class', `annot-arrow ${isPreview ? 'preview' : ''}`);
  line.setAttribute('marker-end', 'url(#arrowhead)');
  container.appendChild(line);
}

// ==========================================================================
// Execute User Move & Call JEV
// ==========================================================================

function executeUserMove(moveObj) {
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

  // Animate White's piece move
  animateAndExecuteMove(moveResult, () => {
    renderBoard();

    if (checkAndHandleGameOver()) {
      return;
    }

    if (chess.inCheck()) {
      playSound('check');
    }

    // Trigger JEV's response
    triggerJevMove();
  });
}

async function triggerJevMove() {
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

      // Animate JEV's piece sliding into place
      animateAndExecuteMove(jevMoveResult, () => {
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
      });
    } else {
      isWaitingForJev = false;
      renderBoard();
    }
  } catch (err) {
    console.error('Error getting JEV move:', err);
    isWaitingForJev = false;
    valThought.textContent = 'Connection interrupted. Please try again.';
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

  for (let r = 1; r <= 8; r++) {
    for (const f of 'abcdefgh') {
      const p = chess.get(f + r);
      if (p && p.type !== 'k') {
        currentCounts[p.color][p.type]++;
        if (p.color === 'w') whiteScore += PIECE_VALUES[p.type];
        if (p.color === 'b') blackScore += PIECE_VALUES[p.type];
      }
    }
  }

  // Top strip shows opponent's lost pieces; Bottom shows player's lost pieces
  const opponentColor = playerColor === 'w' ? 'b' : 'w';

  // Opponent's pieces lost (captured by player) -> Rendered at top
  capturedTopPiecesEl.innerHTML = '';
  ['q', 'r', 'b', 'n', 'p'].forEach(type => {
    const missing = STARTING_PIECES[opponentColor][type] - currentCounts[opponentColor][type];
    for (let i = 0; i < missing; i++) {
      const img = document.createElement('img');
      img.className = 'captured-icon';
      img.src = `pieces/${opponentColor}${type.toUpperCase()}.svg`;
      capturedTopPiecesEl.appendChild(img);
    }
  });

  // Player's pieces lost (captured by opponent) -> Rendered at bottom
  capturedBottomPiecesEl.innerHTML = '';
  ['q', 'r', 'b', 'n', 'p'].forEach(type => {
    const missing = STARTING_PIECES[playerColor][type] - currentCounts[playerColor][type];
    for (let i = 0; i < missing; i++) {
      const img = document.createElement('img');
      img.className = 'captured-icon';
      img.src = `pieces/${playerColor}${type.toUpperCase()}.svg`;
      capturedBottomPiecesEl.appendChild(img);
    }
  });

  // Material differential relative to player
  const playerVal = playerColor === 'w' ? whiteScore : blackScore;
  const opponentVal = playerColor === 'w' ? blackScore : whiteScore;
  const diff = playerVal - opponentVal;

  if (diff > 0) {
    advBottomEl.textContent = `+${diff}`;
    advTopEl.textContent = '';
  } else if (diff < 0) {
    advBottomEl.textContent = '';
    advTopEl.textContent = `+${Math.abs(diff)}`;
  } else {
    advBottomEl.textContent = '';
    advTopEl.textContent = '';
  }
}

function updateStatusDisplay() {
  statusBadge.className = 'status-badge';

  if (chess.isCheckmate()) {
    const winningColor = chess.turn() === 'w' ? 'b' : 'w';
    const winner = winningColor === playerColor ? 'YOU WIN' : 'JEV WINS';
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

  const isPlayerTurn = chess.turn() === playerColor;
  statusBadge.textContent = isPlayerTurn ? 'YOUR TURN' : 'JEV TO MOVE';
}

function checkAndHandleGameOver() {
  if (!chess.isGameOver()) return false;

  playSound('gameover');

  if (chess.isCheckmate()) {
    const winningColor = chess.turn() === 'w' ? 'b' : 'w';
    const winner = winningColor === playerColor ? 'YOU' : 'JEV';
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
// Start Modal Color Selection (White / Black) & New Game
// ==========================================================================

btnChooseWhite.addEventListener('click', () => {
  startModal.classList.add('hidden');
  startNewGame('w');
});

btnChooseBlack.addEventListener('click', () => {
  startModal.classList.add('hidden');
  startNewGame('b');
});

btnNew.addEventListener('click', () => {
  startModal.classList.remove('hidden');
});

btnPlayAgain.addEventListener('click', () => {
  gameoverModal.classList.add('hidden');
  startModal.classList.remove('hidden');
});

function startNewGame(chosenColor = 'w') {
  playerColor = chosenColor;
  chess = new Chess();
  selectedSquare = null;
  legalMovesForSelected = [];
  lastMove = null;
  moveHistory = [];
  isWaitingForJev = false;
  pendingPromotion = null;
  clearAnnotations();

  valEval.textContent = '0.00';
  valConf.textContent = '--';
  valTheme.textContent = '--';
  valThought.textContent = playerColor === 'w' ? "Waiting for White's opening move..." : 'JEV is opening the game...';

  gameoverModal.classList.add('hidden');
  promotionModal.classList.add('hidden');
  renderBoard();

  // If player chose Black, Jev plays the first move as White immediately!
  if (playerColor === 'b') {
    triggerJevMove();
  }
}

// Initial Board Render (Start Modal is shown by default on page load)
renderBoard();
