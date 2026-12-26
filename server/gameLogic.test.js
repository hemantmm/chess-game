const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    createInitialState,
    fromFEN,
    toFEN,
    getLegalMoves,
    makeMove,
    isInCheck,
    perft,
} = require('../shared/chessEngine');

describe('Chess Engine - Initialization and FEN', () => {
    it('creates standard initial board position and turn state', () => {
        const state = createInitialState();
        assert.equal(state.turn, 'w');
        assert.equal(state.status, 'playing');
        assert.equal(toFEN(state), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    });

    it('round-trips complex FEN positions accurately', () => {
        const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
        const state = fromFEN(fen);
        assert.equal(toFEN(state), fen);
    });
});

describe('Chess Engine - Basic Moves and Captures', () => {
    it('generates 20 legal opening moves from starting position', () => {
        const state = createInitialState();
        const moves = getLegalMoves(state);
        assert.equal(moves.length, 20);
    });

    it('executes pawn double push, sets en passant square, and updates SAN', () => {
        const state = createInitialState();
        const next = makeMove(state, { from: [6, 4], to: [4, 4] }); // e2 -> e4
        assert.equal(next.turn, 'b');
        assert.deepEqual(next.enPassant, { row: 5, col: 4 });
        assert.equal(next.history[0].san, 'e4');
        assert.equal(next.board[4][4], 'wP');
        assert.equal(next.board[6][4], null);
    });

    it('tracks captured pieces when a capture occurs', () => {
        const state = fromFEN('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2');
        const next = makeMove(state, { from: [4, 4], to: [3, 3] }); // exd5
        assert.equal(next.history[0].san, 'exd5');
        assert.deepEqual(next.capturedByWhite, ['bP']);
        assert.equal(next.board[3][3], 'wP');
    });
});

describe('Chess Engine - Special Rules', () => {
    it('supports en passant capture and removes the captured pawn', () => {
        const state = fromFEN('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
        const moves = getLegalMoves(state, [3, 4]); // e5 pawn
        const epMove = moves.find(m => m.to[0] === 2 && m.to[1] === 3);
        assert.ok(epMove, 'En passant move e5xd6 should be legal');
        assert.equal(epMove.isEnPassant, true);

        const next = makeMove(state, { from: [3, 4], to: [2, 3] });
        assert.equal(next.board[2][3], 'wP');
        assert.equal(next.board[3][3], null);
        assert.deepEqual(next.capturedByWhite, ['bP']);
        assert.equal(next.history[0].san, 'exd6');
    });

    it('supports kingside and queenside castling when path is clear and safe', () => {
        const state = fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
        const kingMoves = getLegalMoves(state, [7, 4]);
        const oo = kingMoves.find(m => m.to[0] === 7 && m.to[1] === 6);
        const ooo = kingMoves.find(m => m.to[0] === 7 && m.to[1] === 2);
        assert.ok(oo, 'Kingside castling should be legal');
        assert.ok(ooo, 'Queenside castling should be legal');

        const afterOO = makeMove(state, { from: [7, 4], to: [7, 6] });
        assert.equal(afterOO.board[7][6], 'wK');
        assert.equal(afterOO.board[7][5], 'wR');
        assert.equal(afterOO.board[7][7], null);
        assert.equal(afterOO.history[0].san, 'O-O');
        assert.equal(afterOO.castling.wK, false);
        assert.equal(afterOO.castling.wQ, false);

        const afterOOO = makeMove(state, { from: [7, 4], to: [7, 2] });
        assert.equal(afterOOO.board[7][2], 'wK');
        assert.equal(afterOOO.board[7][3], 'wR');
        assert.equal(afterOOO.board[7][0], null);
        assert.equal(afterOOO.history[0].san, 'O-O-O');
    });

    it('prevents castling out of check, through check, or into check', () => {
        // Black rook on f8 attacks f1 (through check for O-O)
        const throughCheck = fromFEN('5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
        const moves1 = getLegalMoves(throughCheck, [7, 4]);
        assert.equal(moves1.some(m => m.to[1] === 6), false);
        assert.equal(moves1.some(m => m.to[1] === 2), true);

        // Black rook on e8 puts white king in check
        const inCheck = fromFEN('4r3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
        const moves2 = getLegalMoves(inCheck, [7, 4]);
        assert.equal(moves2.some(m => m.to[1] === 6), false);
        assert.equal(moves2.some(m => m.to[1] === 2), false);
    });

    it('supports pawn promotion to Queen, Rook, Bishop, or Knight', () => {
        const state = fromFEN('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
        const pawnMoves = getLegalMoves(state, [1, 0]);
        assert.equal(pawnMoves.length, 4);
        const queenPromo = makeMove(state, { from: [1, 0], to: [0, 0], promotion: 'Q' });
        assert.equal(queenPromo.board[0][0], 'wQ');
        assert.equal(queenPromo.history[0].san, 'a8=Q+');

        const knightState = fromFEN('8/P7/1k5p/8/8/8/8/4K3 w - - 0 1');
        const knightPromo = makeMove(knightState, { from: [1, 0], to: [0, 0], promotion: 'N' });
        assert.equal(knightPromo.board[0][0], 'wN');
        assert.equal(knightPromo.history[0].san, 'a8=N+');
    });

    it('rejects moves that leave own king in check (pins)', () => {
        // White rook on e2 is pinned by Black rook on e8 against White king on e1
        const state = fromFEN('4r3/8/8/8/8/8/4R3/4K3 w - - 0 1');
        const rookMoves = getLegalMoves(state, [6, 4]);
        // Can only move along the e-file, not sideways
        assert.equal(rookMoves.some(m => m.to[1] !== 4), false);
        assert.equal(rookMoves.some(m => m.to[0] === 0 && m.to[1] === 4), true);
    });
});

describe('Chess Engine - Endgames and Draw Conditions', () => {
    it('detects Fool\'s Mate checkmate correctly', () => {
        let state = createInitialState();
        state = makeMove(state, { from: [6, 5], to: [5, 5] }); // f3
        state = makeMove(state, { from: [1, 4], to: [3, 4] }); // e5
        state = makeMove(state, { from: [6, 6], to: [4, 6] }); // g4
        state = makeMove(state, { from: [0, 3], to: [4, 7] }); // Qh4#

        assert.equal(state.status, 'checkmate');
        assert.equal(state.winner, 'b');
        assert.equal(isInCheck(state, 'w'), true);
        assert.equal(state.history[3].san, 'Qh4#');
    });

    it('detects stalemate correctly', () => {
        const state = fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
        assert.equal(state.status, 'stalemate');
        assert.equal(state.winner, 'draw');
        assert.equal(getLegalMoves(state).length, 0);
    });

    it('detects insufficient material draws', () => {
        assert.equal(fromFEN('4k3/8/8/8/8/8/8/4K3 w - - 0 1').status, 'draw_insufficient');
        assert.equal(fromFEN('4k3/8/8/8/8/8/4B3/4K3 w - - 0 1').status, 'draw_insufficient');
        assert.equal(fromFEN('4k3/8/8/8/8/8/4N3/4K3 w - - 0 1').status, 'draw_insufficient');
        assert.equal(fromFEN('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1').status, 'playing');
    });

    it('detects 50-move rule draw', () => {
        const state = fromFEN('4k3/8/8/8/8/8/4R3/4K3 w - - 99 60');
        const next = makeMove(state, { from: [6, 4], to: [6, 3] });
        assert.equal(next.status, 'draw_50_move');
        assert.equal(next.winner, 'draw');
    });

    it('detects threefold repetition draw', () => {
        let state = createInitialState();
        // Repeat Nf3 Nf6 Ng1 Ng8 twice to reach start position 3 times
        const seq = [
            { from: [7, 6], to: [5, 5] }, // Nf3
            { from: [0, 6], to: [2, 5] }, // Nf6
            { from: [5, 5], to: [7, 6] }, // Ng1
            { from: [2, 5], to: [0, 6] }, // Ng8
            { from: [7, 6], to: [5, 5] }, // Nf3
            { from: [0, 6], to: [2, 5] }, // Nf6
            { from: [5, 5], to: [7, 6] }, // Ng1
            { from: [2, 5], to: [0, 6] }, // Ng8
        ];
        for (const m of seq) {
            state = makeMove(state, m);
        }
        assert.equal(state.status, 'draw_repetition');
        assert.equal(state.winner, 'draw');
    });
});

describe('Chess Engine - Perft Move Generation Accuracy', () => {
    it('matches standard perft counts from initial position (depth 1..3)', () => {
        const state = createInitialState();
        assert.equal(perft(state, 1), 20);
        assert.equal(perft(state, 2), 400);
        assert.equal(perft(state, 3), 8902);
    });

    it('matches Kiwipete perft counts (depth 1..2) covering promotions, castling, pins, ep', () => {
        const state = fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
        assert.equal(perft(state, 1), 48);
        assert.equal(perft(state, 2), 2039);
    });
});

const { chooseBestMove } = require('../shared/chessAI');

describe('Chess AI - Move Selection', () => {
    it('returns a legal move from starting position for all difficulties', () => {
        const state = createInitialState();
        const legal = getLegalMoves(state);
        for (const diff of ['easy', 'medium', 'hard']) {
            const move = chooseBestMove(state, diff);
            assert.ok(move, `AI (${diff}) should return a move`);
            const matches = legal.some(m =>
                m.from[0] === move.from[0] &&
                m.from[1] === move.from[1] &&
                m.to[0] === move.to[0] &&
                m.to[1] === move.to[1]
            );
            assert.equal(matches, true, `AI (${diff}) move must be legal`);
        }
    });

    it('finds immediate checkmate-in-1 on medium and hard', () => {
        // White Queen on f7 or g4? Wait: Qh7# with Rook on h1 and Queen on f5 -> Qf5 to h7 is mate if King on g8?
        // Simple mate-in-1: Black King on h8, Black pawns on g7, h7? No, back rank mate:
        // White Rook on a1, Black King on g8, Black pawns on f7, g7, h7 -> Ra1-a8#
        const state = fromFEN('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
        for (const diff of ['medium', 'hard']) {
            const move = chooseBestMove(state, diff);
            const after = makeMove(state, move);
            assert.equal(after.status, 'checkmate', `AI (${diff}) should play Ra8#`);
        }
    });

    it('captures an undefended free Queen', () => {
        const state = fromFEN('4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1');
        const move = chooseBestMove(state, 'hard');
        assert.deepEqual(move.from, [6, 3]); // Rd2
        assert.deepEqual(move.to, [3, 3]);   // Qxd5 -> Rxd5
    });

    it('returns null when game is already over', () => {
        const mate = fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
        assert.equal(chooseBestMove(mate, 'hard'), null);
    });
});
