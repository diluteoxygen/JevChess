# JEV · CHESS

Pure architectural monochrome chess against [TypeSafe JEV System One](https://typesafe.ai).

Play standard chess against Jev. No input bars, no stock emojis — clean centered monochrome chessboard with crisp vector piece icons, full chess rules, procedural audio, and live Jev telemetry.

## Features

- **Standard Chess Allowed Moves**: 100% compliant with FIDE chess rules via `chess.js` (castling kingside/queenside, en passant captures, pawn promotion with piece picker, check evasion, pins, checkmate, stalemate, 50-move rule, threefold repetition, and insufficient material).
- **TypeSafe JEV System One Integration**:
  - Evaluates all candidate legal moves with `choice` using contextual tactical descriptions.
  - Generates continuous positional evaluation (`score`) from -2.00 (lost) to +2.00 (winning).
  - Identifies the primary strategic theme (`choice`: king safety, center control, piece development, tactical strike, pawn structure, prophylaxis).
  - Returns confidence and move reasoning.
- **Architectural Monochrome Aesthetic**:
  - Stark white canvas (`#ffffff`), dark black accents (`#000000`), JetBrains Mono typography.
  - Beautiful vector chess icons (Lichess Cburnett vector SVGs).
  - Clean square highlights: selected square, last move markers, legal destination dots, capture rings, and check indicator.
  - Real-time captured piece strips with material differential count.
  - Live telemetry strip: EVAL, CONFIDENCE, THEME, and Jev's inner reasoning.
- **Procedural Web Audio Engine**:
  - Synthesized mechanical piece movement ticks, solid capture impacts, and check chimes with zero external audio files.
- **Game Controls**:
  - `[UNDO]` button to take back moves.
  - `[NEW GAME]` to restart immediately.
  - Interactive Pawn Promotion modal (Queen, Rook, Bishop, Knight).
  - End-game verdict modal on checkmate or draw.

## Setup & Local Development

```bash
# 1. Install dependencies
npm install

# 2. Add your TypeSafe API key to .env
# API_KEY=your_typesafe_api_key_here

# 3. Start local development server
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Deploy

```bash
vercel
```

## License

MIT
