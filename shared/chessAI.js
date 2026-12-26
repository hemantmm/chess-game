(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./chessEngine'));
    } else {
        root.ChessAI = factory(root.ChessEngine);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (Engine) {
    'use strict';

    const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };

    // Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
    const PST = {
        P: [
            [0, 0, 0, 0, 0, 0, 0, 0],
            [50, 50, 50, 50, 50, 50, 50, 50],
            [10, 10, 20, 30, 30, 20, 10, 10],
            [5, 5, 10, 25, 25, 10, 5, 5],
            [0, 0, 0, 20, 20, 0, 0, 0],
            [5, -5, -10, 0, 0, -10, -5, 5],
            [5, 10, 10, -20, -20, 10, 10, 5],
            [0, 0, 0, 0, 0, 0, 0, 0],
        ],
        N: [
            [-50, -40, -30, -30, -30, -30, -40, -50],
            [-40, -20, 0, 0, 0, 0, -20, -40],
            [-30, 0, 10, 15, 15, 10, 0, -30],
            [-30, 5, 15, 20, 20, 15, 5, -30],
            [-30, 0, 15, 20, 20, 15, 0, -30],
            [-30, 5, 10, 15, 15, 10, 5, -30],
            [-40, -20, 0, 5, 5, 0, -20, -40],
            [-50, -40, -30, -30, -30, -30, -40, -50],
        ],
        B: [
            [-20, -10, -10, -10, -10, -10, -10, -20],
            [-10, 0, 0, 0, 0, 0, 0, -10],
            [-10, 0, 5, 10, 10, 5, 0, -10],
            [-10, 5, 5, 10, 10, 5, 5, -10],
            [-10, 0, 10, 10, 10, 10, 0, -10],
            [-10, 10, 10, 10, 10, 10, 10, -10],
            [-10, 5, 0, 0, 0, 0, 5, -10],
            [-20, -10, -10, -10, -10, -10, -10, -20],
        ],
        R: [
            [0, 0, 0, 0, 0, 0, 0, 0],
            [5, 10, 10, 10, 10, 10, 10, 5],
            [-5, 0, 0, 0, 0, 0, 0, -5],
            [-5, 0, 0, 0, 0, 0, 0, -5],
            [-5, 0, 0, 0, 0, 0, 0, -5],
            [-5, 0, 0, 0, 0, 0, 0, -5],
            [-5, 0, 0, 0, 0, 0, 0, -5],
            [0, 0, 0, 5, 5, 0, 0, 0],
        ],
        Q: [
            [-20, -10, -10, -5, -5, -10, -10, -20],
            [-10, 0, 0, 0, 0, 0, 0, -10],
            [-10, 0, 5, 5, 5, 5, 0, -10],
            [-5, 0, 5, 5, 5, 5, 0, -5],
            [0, 0, 5, 5, 5, 5, 0, -5],
            [-10, 5, 5, 5, 5, 5, 0, -10],
            [-10, 0, 5, 0, 0, 0, 0, -10],
            [-20, -10, -10, -5, -5, -10, -10, -20],
        ],
        K: [
            [-30, -40, -40, -50, -50, -40, -40, -30],
            [-30, -40, -40, -50, -50, -40, -40, -30],
            [-30, -40, -40, -50, -50, -40, -40, -30],
            [-30, -40, -40, -50, -50, -40, -40, -30],
            [-20, -30, -30, -40, -40, -30, -30, -20],
            [-10, -20, -20, -20, -20, -20, -20, -10],
            [20, 20, 0, 0, 0, 0, 20, 20],
            [20, 30, 10, 0, 0, 10, 30, 20],
        ],
    };

    function evaluateBoard(state) {
        if (state.status === 'checkmate') {
            return state.winner === 'w' ? 100000 : -100000;
        }
        if (state.winner === 'draw') {
            return 0;
        }

        let score = 0;
        const board = state.board;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = board[r][c];
                if (!p) continue;
                const color = p[0];
                const type = p[1];
                const pstRow = color === 'w' ? r : 7 - r;
                const val = VAL[type] + PST[type][pstRow][c];
                score += color === 'w' ? val : -val;
            }
        }
        return score;
    }

    function scoreMoveForOrdering(board, move) {
        let score = 0;
        const target = board[move.to[0]][move.to[1]];
        const mover = board[move.from[0]][move.from[1]];
        if (target) {
            score += 10 * VAL[target[1]] - VAL[mover[1]];
        } else if (move.isEnPassant) {
            score += 10 * VAL.P - VAL.P;
        }
        if (move.promotion) {
            score += VAL[move.promotion];
        }
        if (move.castling) {
            score += 60;
        }
        return score;
    }

    function orderMoves(board, moves) {
        return moves.slice().sort((a, b) => scoreMoveForOrdering(board, b) - scoreMoveForOrdering(board, a));
    }

    function alphabeta(state, depth, alpha, beta, maximizing, ply) {
        if (state.status === 'checkmate') {
            return maximizing ? -100000 + ply : 100000 - ply;
        }
        if (state.winner === 'draw') {
            return 0;
        }
        if (depth === 0) {
            return evaluateBoard(state);
        }

        const moves = orderMoves(state.board, Engine.getLegalMoves(state));
        if (moves.length === 0) {
            return evaluateBoard(state);
        }

        if (maximizing) {
            let maxEval = -Infinity;
            for (const move of moves) {
                const next = Engine.makeMove(state, move, { skipSan: true });
                const ev = alphabeta(next, depth - 1, alpha, beta, false, ply + 1);
                if (ev > maxEval) maxEval = ev;
                if (ev > alpha) alpha = ev;
                if (beta <= alpha) break;
            }
            return maxEval;
        } else {
            let minEval = Infinity;
            for (const move of moves) {
                const next = Engine.makeMove(state, move, { skipSan: true });
                const ev = alphabeta(next, depth - 1, alpha, beta, true, ply + 1);
                if (ev < minEval) minEval = ev;
                if (ev < beta) beta = ev;
                if (beta <= alpha) break;
            }
            return minEval;
        }
    }

    function chooseBestMove(state, difficulty = 'medium') {
        const legalMoves = orderMoves(state.board, Engine.getLegalMoves(state));
        if (legalMoves.length === 0) return null;

        const maximizing = state.turn === 'w';
        const depth = difficulty === 'hard' ? 3 : difficulty === 'medium' ? 2 : 1;

        const scored = legalMoves.map(move => {
            const next = Engine.makeMove(state, move, { skipSan: true });
            const score = alphabeta(next, depth - 1, -Infinity, Infinity, !maximizing, 1);
            // Tiny random tie-breaker so openings stay varied
            const jitter = difficulty === 'easy' ? (Math.random() - 0.5) * 120 : (Math.random() - 0.5) * 8;
            return { move, score, sortScore: score + jitter };
        });

        scored.sort((a, b) => maximizing ? b.sortScore - a.sortScore : a.sortScore - b.sortScore);

        if (difficulty === 'easy') {
            const pool = scored.slice(0, Math.min(3, scored.length));
            return pool[Math.floor(Math.random() * pool.length)].move;
        }

        return scored[0].move;
    }

    return {
        chooseBestMove,
        evaluateBoard,
    };
}));
