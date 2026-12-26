(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ChessEngine = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
    const PROMOTION_PIECES = ['Q', 'R', 'B', 'N'];
    const PIECE_VALUES = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

    const KNIGHT_DELTAS = [
        [-2, -1], [-2, 1], [-1, -2], [-1, 2],
        [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const KING_DELTAS = [...BISHOP_DIRS, ...ROOK_DIRS];

    function opponentOf(color) {
        return color === 'w' ? 'b' : 'w';
    }

    function inBounds(r, c) {
        return r >= 0 && r < 8 && c >= 0 && c < 8;
    }

    function squareName(row, col) {
        return FILES[col] + RANKS[row];
    }

    function parseSquare(name) {
        if (!name || name.length !== 2) return null;
        const col = FILES.indexOf(name[0]);
        const row = RANKS.indexOf(name[1]);
        return col >= 0 && row >= 0 ? [row, col] : null;
    }

    function cloneBoard(board) {
        return board.map(row => row.slice());
    }

    function cloneState(state) {
        return {
            board: cloneBoard(state.board),
            turn: state.turn,
            castling: { ...state.castling },
            enPassant: state.enPassant ? { ...state.enPassant } : null,
            halfmoveClock: state.halfmoveClock,
            fullmoveNumber: state.fullmoveNumber,
            positionCounts: { ...state.positionCounts },
            history: state.history.map(h => ({ ...h })),
            capturedByWhite: state.capturedByWhite.slice(),
            capturedByBlack: state.capturedByBlack.slice(),
            status: state.status,
            winner: state.winner,
            lastMove: state.lastMove
                ? { from: state.lastMove.from.slice(), to: state.lastMove.to.slice() }
                : null,
        };
    }

    function boardToPlacement(board) {
        return board.map(row => {
            let empty = 0;
            let out = '';
            for (let c = 0; c < 8; c++) {
                const p = row[c];
                if (!p) {
                    empty++;
                } else {
                    if (empty > 0) {
                        out += empty;
                        empty = 0;
                    }
                    const letter = p[1];
                    out += p[0] === 'w' ? letter.toUpperCase() : letter.toLowerCase();
                }
            }
            if (empty > 0) out += empty;
            return out;
        }).join('/');
    }

    function castlingToString(castling) {
        let s = '';
        if (castling.wK) s += 'K';
        if (castling.wQ) s += 'Q';
        if (castling.bK) s += 'k';
        if (castling.bQ) s += 'q';
        return s || '-';
    }

    function toFEN(state) {
        const placement = boardToPlacement(state.board);
        const castling = castlingToString(state.castling);
        const ep = state.enPassant ? squareName(state.enPassant.row, state.enPassant.col) : '-';
        return `${placement} ${state.turn} ${castling} ${ep} ${state.halfmoveClock} ${state.fullmoveNumber}`;
    }

    function computePositionKey(state) {
        const placement = boardToPlacement(state.board);
        const castling = castlingToString(state.castling);
        const ep = state.enPassant ? squareName(state.enPassant.row, state.enPassant.col) : '-';
        return `${placement} ${state.turn} ${castling} ${ep}`;
    }

    function findKing(board, color) {
        const target = `${color}K`;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                if (board[r][c] === target) return [r, c];
            }
        }
        return null;
    }

    function isSquareAttacked(board, row, col, attackerColor) {
        // Pawn attacks: an attacker pawn sits opposite its movement direction
        const pawnRow = attackerColor === 'w' ? row + 1 : row - 1;
        const attackerPawn = `${attackerColor}P`;
        if (inBounds(pawnRow, col - 1) && board[pawnRow][col - 1] === attackerPawn) return true;
        if (inBounds(pawnRow, col + 1) && board[pawnRow][col + 1] === attackerPawn) return true;

        // Knight attacks
        const attackerKnight = `${attackerColor}N`;
        for (const [dr, dc] of KNIGHT_DELTAS) {
            const nr = row + dr;
            const nc = col + dc;
            if (inBounds(nr, nc) && board[nr][nc] === attackerKnight) return true;
        }

        // King attacks
        const attackerKing = `${attackerColor}K`;
        for (const [dr, dc] of KING_DELTAS) {
            const nr = row + dr;
            const nc = col + dc;
            if (inBounds(nr, nc) && board[nr][nc] === attackerKing) return true;
        }

        // Diagonal rays (Bishop / Queen)
        const attackerBishop = `${attackerColor}B`;
        const attackerQueen = `${attackerColor}Q`;
        for (const [dr, dc] of BISHOP_DIRS) {
            let nr = row + dr;
            let nc = col + dc;
            while (inBounds(nr, nc)) {
                const p = board[nr][nc];
                if (p) {
                    if (p === attackerBishop || p === attackerQueen) return true;
                    break;
                }
                nr += dr;
                nc += dc;
            }
        }

        // Orthogonal rays (Rook / Queen)
        const attackerRook = `${attackerColor}R`;
        for (const [dr, dc] of ROOK_DIRS) {
            let nr = row + dr;
            let nc = col + dc;
            while (inBounds(nr, nc)) {
                const p = board[nr][nc];
                if (p) {
                    if (p === attackerRook || p === attackerQueen) return true;
                    break;
                }
                nr += dr;
                nc += dc;
            }
        }

        return false;
    }

    function isInCheck(state, color) {
        const kingPos = findKing(state.board, color);
        if (!kingPos) return false;
        return isSquareAttacked(state.board, kingPos[0], kingPos[1], opponentOf(color));
    }

    function generatePseudoLegalMoves(state, onlySquare) {
        const board = state.board;
        const turn = state.turn;
        const opp = opponentOf(turn);
        const moves = [];

        const startR = onlySquare ? onlySquare[0] : 0;
        const endR = onlySquare ? onlySquare[0] : 7;
        const startC = onlySquare ? onlySquare[1] : 0;
        const endC = onlySquare ? onlySquare[1] : 7;

        for (let r = startR; r <= endR; r++) {
            for (let c = startC; c <= endC; c++) {
                const piece = board[r][c];
                if (!piece || piece[0] !== turn) continue;
                const type = piece[1];

                if (type === 'P') {
                    const dir = turn === 'w' ? -1 : 1;
                    const startRank = turn === 'w' ? 6 : 1;
                    const promoRank = turn === 'w' ? 0 : 7;
                    const oneR = r + dir;

                    if (inBounds(oneR, c) && !board[oneR][c]) {
                        if (oneR === promoRank) {
                            for (const promo of PROMOTION_PIECES) {
                                moves.push({ from: [r, c], to: [oneR, c], promotion: promo });
                            }
                        } else {
                            moves.push({ from: [r, c], to: [oneR, c] });
                            const twoR = r + dir * 2;
                            if (r === startRank && !board[twoR][c]) {
                                moves.push({ from: [r, c], to: [twoR, c], isDoublePush: true });
                            }
                        }
                    }

                    for (const dc of [-1, 1]) {
                        const cr = r + dir;
                        const cc = c + dc;
                        if (!inBounds(cr, cc)) continue;
                        const target = board[cr][cc];
                        if (target && target[0] === opp) {
                            if (cr === promoRank) {
                                for (const promo of PROMOTION_PIECES) {
                                    moves.push({ from: [r, c], to: [cr, cc], promotion: promo, isCapture: true });
                                }
                            } else {
                                moves.push({ from: [r, c], to: [cr, cc], isCapture: true });
                            }
                        } else if (state.enPassant && state.enPassant.row === cr && state.enPassant.col === cc) {
                            moves.push({ from: [r, c], to: [cr, cc], isCapture: true, isEnPassant: true });
                        }
                    }
                } else if (type === 'N') {
                    for (const [dr, dc] of KNIGHT_DELTAS) {
                        const nr = r + dr;
                        const nc = c + dc;
                        if (!inBounds(nr, nc)) continue;
                        const target = board[nr][nc];
                        if (!target || target[0] === opp) {
                            moves.push({ from: [r, c], to: [nr, nc], isCapture: Boolean(target) });
                        }
                    }
                } else if (type === 'B' || type === 'R' || type === 'Q') {
                    const dirs = type === 'B' ? BISHOP_DIRS : type === 'R' ? ROOK_DIRS : KING_DELTAS;
                    for (const [dr, dc] of dirs) {
                        let nr = r + dr;
                        let nc = c + dc;
                        while (inBounds(nr, nc)) {
                            const target = board[nr][nc];
                            if (!target) {
                                moves.push({ from: [r, c], to: [nr, nc] });
                            } else {
                                if (target[0] === opp) {
                                    moves.push({ from: [r, c], to: [nr, nc], isCapture: true });
                                }
                                break;
                            }
                            nr += dr;
                            nc += dc;
                        }
                    }
                } else if (type === 'K') {
                    for (const [dr, dc] of KING_DELTAS) {
                        const nr = r + dr;
                        const nc = c + dc;
                        if (!inBounds(nr, nc)) continue;
                        const target = board[nr][nc];
                        if (!target || target[0] === opp) {
                            moves.push({ from: [r, c], to: [nr, nc], isCapture: Boolean(target) });
                        }
                    }

                    // Castling
                    const homeRow = turn === 'w' ? 7 : 0;
                    if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
                        const kRight = turn === 'w' ? state.castling.wK : state.castling.bK;
                        if (
                            kRight &&
                            board[homeRow][7] === `${turn}R` &&
                            !board[homeRow][5] &&
                            !board[homeRow][6] &&
                            !isSquareAttacked(board, homeRow, 5, opp) &&
                            !isSquareAttacked(board, homeRow, 6, opp)
                        ) {
                            moves.push({ from: [homeRow, 4], to: [homeRow, 6], castling: 'K' });
                        }

                        const qRight = turn === 'w' ? state.castling.wQ : state.castling.bQ;
                        if (
                            qRight &&
                            board[homeRow][0] === `${turn}R` &&
                            !board[homeRow][1] &&
                            !board[homeRow][2] &&
                            !board[homeRow][3] &&
                            !isSquareAttacked(board, homeRow, 3, opp) &&
                            !isSquareAttacked(board, homeRow, 2, opp)
                        ) {
                            moves.push({ from: [homeRow, 4], to: [homeRow, 2], castling: 'Q' });
                        }
                    }
                }
            }
        }

        return moves;
    }

    function applyMoveToBoard(board, move) {
        const nextBoard = cloneBoard(board);
        const [fr, fc] = move.from;
        const [tr, tc] = move.to;
        const piece = nextBoard[fr][fc];
        const color = piece[0];

        nextBoard[fr][fc] = null;
        nextBoard[tr][tc] = move.promotion ? `${color}${move.promotion}` : piece;

        if (move.isEnPassant) {
            nextBoard[fr][tc] = null;
        } else if (move.castling === 'K') {
            nextBoard[fr][5] = nextBoard[fr][7];
            nextBoard[fr][7] = null;
        } else if (move.castling === 'Q') {
            nextBoard[fr][3] = nextBoard[fr][0];
            nextBoard[fr][0] = null;
        }

        return nextBoard;
    }

    function getLegalMoves(state, onlySquare) {
        if (
            state.status === 'checkmate' ||
            state.status === 'stalemate' ||
            state.status === 'draw_repetition' ||
            state.status === 'draw_50_move' ||
            state.status === 'draw_insufficient' ||
            state.status === 'resigned' ||
            state.status === 'draw_agreement'
        ) {
            return [];
        }

        const pseudo = generatePseudoLegalMoves(state, onlySquare);
        const color = state.turn;
        const opp = opponentOf(color);

        return pseudo.filter(move => {
            const nextBoard = applyMoveToBoard(state.board, move);
            const kingPos = findKing(nextBoard, color);
            return kingPos && !isSquareAttacked(nextBoard, kingPos[0], kingPos[1], opp);
        });
    }

    function isInsufficientMaterial(board) {
        const nonKingPieces = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = board[r][c];
                if (p && p[1] !== 'K') {
                    nonKingPieces.push({ piece: p, colorSquare: (r + c) % 2 });
                }
            }
        }

        if (nonKingPieces.length === 0) return true;
        if (nonKingPieces.length === 1) {
            const t = nonKingPieces[0].piece[1];
            return t === 'B' || t === 'N';
        }
        if (
            nonKingPieces.length === 2 &&
            nonKingPieces[0].piece[1] === 'B' &&
            nonKingPieces[1].piece[1] === 'B' &&
            nonKingPieces[0].colorSquare === nonKingPieces[1].colorSquare
        ) {
            return true;
        }
        return false;
    }

    function evaluateBoardStatus(state) {
        const inCheckNow = isInCheck(state, state.turn);
        // Check terminal conditions using pseudo+king-safety directly so we don't short-circuit
        const pseudo = generatePseudoLegalMoves(state);
        const opp = opponentOf(state.turn);
        const hasLegal = pseudo.some(move => {
            const nextBoard = applyMoveToBoard(state.board, move);
            const kingPos = findKing(nextBoard, state.turn);
            return kingPos && !isSquareAttacked(nextBoard, kingPos[0], kingPos[1], opp);
        });

        if (!hasLegal) {
            if (inCheckNow) {
                return { status: 'checkmate', winner: opponentOf(state.turn) };
            }
            return { status: 'stalemate', winner: 'draw' };
        }

        if (isInsufficientMaterial(state.board)) {
            return { status: 'draw_insufficient', winner: 'draw' };
        }

        if (state.halfmoveClock >= 100) {
            return { status: 'draw_50_move', winner: 'draw' };
        }

        const key = computePositionKey(state);
        if ((state.positionCounts[key] || 0) >= 3) {
            return { status: 'draw_repetition', winner: 'draw' };
        }

        return { status: inCheckNow ? 'check' : 'playing', winner: null };
    }

    function buildSAN(prevState, move, allLegalMoves, nextStatus) {
        if (move.castling === 'K') {
            return nextStatus === 'checkmate' ? 'O-O#' : nextStatus === 'check' ? 'O-O+' : 'O-O';
        }
        if (move.castling === 'Q') {
            return nextStatus === 'checkmate' ? 'O-O-O#' : nextStatus === 'check' ? 'O-O-O+' : 'O-O-O';
        }

        const [fr, fc] = move.from;
        const [tr, tc] = move.to;
        const piece = prevState.board[fr][fc];
        const type = piece[1];
        const dest = squareName(tr, tc);
        const captureMark = move.isCapture ? 'x' : '';

        let san = '';
        if (type === 'P') {
            san = move.isCapture ? `${FILES[fc]}x${dest}` : dest;
            if (move.promotion) san += `=${move.promotion}`;
        } else {
            // Disambiguate if another piece of same type can move to the same target square
            const siblings = allLegalMoves.filter(m =>
                !(m.from[0] === fr && m.from[1] === fc) &&
                m.to[0] === tr &&
                m.to[1] === tc &&
                prevState.board[m.from[0]][m.from[1]] === piece
            );
            let disambig = '';
            if (siblings.length > 0) {
                const sameFile = siblings.some(m => m.from[1] === fc);
                const sameRank = siblings.some(m => m.from[0] === fr);
                if (!sameFile) {
                    disambig = FILES[fc];
                } else if (!sameRank) {
                    disambig = RANKS[fr];
                } else {
                    disambig = FILES[fc] + RANKS[fr];
                }
            }
            san = `${type}${disambig}${captureMark}${dest}`;
        }

        if (nextStatus === 'checkmate') san += '#';
        else if (nextStatus === 'check') san += '+';

        return san;
    }

    function updateCastlingRights(castling, piece, from, to) {
        const next = { ...castling };
        const [fr, fc] = from;
        const [tr, tc] = to;

        if (piece === 'wK') {
            next.wK = false;
            next.wQ = false;
        } else if (piece === 'bK') {
            next.bK = false;
            next.bQ = false;
        } else if (piece === 'wR') {
            if (fr === 7 && fc === 0) next.wQ = false;
            if (fr === 7 && fc === 7) next.wK = false;
        } else if (piece === 'bR') {
            if (fr === 0 && fc === 0) next.bQ = false;
            if (fr === 0 && fc === 7) next.bK = false;
        }

        // Capturing an opponent's rook on its home corner revokes that castling right
        if (tr === 7 && tc === 0) next.wQ = false;
        if (tr === 7 && tc === 7) next.wK = false;
        if (tr === 0 && tc === 0) next.bQ = false;
        if (tr === 0 && tc === 7) next.bK = false;

        return next;
    }

    function makeMove(state, moveInput, options) {
        if (!moveInput || !Array.isArray(moveInput.from) || !Array.isArray(moveInput.to)) {
            throw new Error('Invalid move payload');
        }

        const legalMoves = getLegalMoves(state, moveInput.from);
        const match = legalMoves.find(m =>
            m.to[0] === moveInput.to[0] &&
            m.to[1] === moveInput.to[1] &&
            (!m.promotion || m.promotion === (moveInput.promotion || 'Q'))
        );

        if (!match) {
            throw new Error('Illegal move');
        }

        const next = cloneState(state);
        const [fr, fc] = match.from;
        const [tr, tc] = match.to;
        const piece = state.board[fr][fc];
        const color = piece[0];

        let capturedPiece = state.board[tr][tc];
        if (match.isEnPassant) {
            capturedPiece = state.board[fr][tc];
        }

        next.board = applyMoveToBoard(state.board, match);
        next.castling = updateCastlingRights(state.castling, piece, match.from, match.to);

        // Set en passant target only if double pawn push
        if (match.isDoublePush) {
            next.enPassant = { row: (fr + tr) / 2, col: fc };
        } else {
            next.enPassant = null;
        }

        if (capturedPiece) {
            if (color === 'w') next.capturedByWhite.push(capturedPiece);
            else next.capturedByBlack.push(capturedPiece);
        }

        if (piece[1] === 'P' || capturedPiece) {
            next.halfmoveClock = 0;
        } else {
            next.halfmoveClock = state.halfmoveClock + 1;
        }

        if (color === 'b') {
            next.fullmoveNumber = state.fullmoveNumber + 1;
        }

        next.turn = opponentOf(color);

        const key = computePositionKey(next);
        next.positionCounts[key] = (next.positionCounts[key] || 0) + 1;

        const evaluated = evaluateBoardStatus(next);
        next.status = evaluated.status;
        next.winner = evaluated.winner;
        next.lastMove = { from: match.from.slice(), to: match.to.slice() };

        const skipSan = options && options.skipSan;
        let san = '';
        if (!skipSan) {
            const allLegalForSan = getLegalMoves(state);
            san = buildSAN(state, match, allLegalForSan, next.status);
        }

        next.history.push({
            from: match.from.slice(),
            to: match.to.slice(),
            piece,
            captured: capturedPiece || null,
            promotion: match.promotion || null,
            castling: match.castling || null,
            isEnPassant: Boolean(match.isEnPassant),
            san,
            turn: color,
            moveNumber: state.fullmoveNumber,
        });

        return next;
    }

    function resignGame(state, color) {
        if (state.winner) return state;
        const next = cloneState(state);
        next.status = 'resigned';
        next.winner = opponentOf(color);
        return next;
    }

    function drawByAgreement(state) {
        if (state.winner) return state;
        const next = cloneState(state);
        next.status = 'draw_agreement';
        next.winner = 'draw';
        return next;
    }

    function fromFEN(fen) {
        const parts = fen.trim().split(/\s+/);
        if (parts.length < 4) throw new Error('Invalid FEN string');

        const [placement, turn, castlingStr, epStr, halfStr = '0', fullStr = '1'] = parts;
        const rows = placement.split('/');
        if (rows.length !== 8) throw new Error('Invalid FEN board rows');

        const board = rows.map(rowStr => {
            const row = [];
            for (const ch of rowStr) {
                if (/[1-8]/.test(ch)) {
                    const count = Number(ch);
                    for (let i = 0; i < count; i++) row.push(null);
                } else {
                    const color = ch === ch.toUpperCase() ? 'w' : 'b';
                    const type = ch.toUpperCase();
                    if (!'PNBRQK'.includes(type)) throw new Error(`Invalid FEN piece: ${ch}`);
                    row.push(`${color}${type}`);
                }
            }
            if (row.length !== 8) throw new Error('Invalid FEN row width');
            return row;
        });

        const epCoords = epStr !== '-' ? parseSquare(epStr) : null;
        const state = {
            board,
            turn: turn === 'b' ? 'b' : 'w',
            castling: {
                wK: castlingStr.includes('K'),
                wQ: castlingStr.includes('Q'),
                bK: castlingStr.includes('k'),
                bQ: castlingStr.includes('q'),
            },
            enPassant: epCoords ? { row: epCoords[0], col: epCoords[1] } : null,
            halfmoveClock: Number(halfStr) || 0,
            fullmoveNumber: Number(fullStr) || 1,
            positionCounts: {},
            history: [],
            capturedByWhite: [],
            capturedByBlack: [],
            status: 'playing',
            winner: null,
            lastMove: null,
        };

        const key = computePositionKey(state);
        state.positionCounts[key] = 1;
        const evaluated = evaluateBoardStatus(state);
        state.status = evaluated.status;
        state.winner = evaluated.winner;
        return state;
    }

    function createInitialState() {
        return fromFEN(INITIAL_FEN);
    }

    function perft(state, depth) {
        if (depth === 0) return 1;
        const moves = getLegalMoves(state);
        if (depth === 1) return moves.length;
        let nodes = 0;
        for (const move of moves) {
            const next = makeMove(state, move, { skipSan: true });
            nodes += perft(next, depth - 1);
        }
        return nodes;
    }

    function getMaterialSummary(state) {
        let whiteScore = 0;
        let blackScore = 0;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = state.board[r][c];
                if (!p) continue;
                const val = PIECE_VALUES[p[1]] || 0;
                if (p[0] === 'w') whiteScore += val;
                else blackScore += val;
            }
        }
        return {
            white: whiteScore,
            black: blackScore,
            advantage: whiteScore - blackScore,
        };
    }

    return {
        INITIAL_FEN,
        FILES,
        RANKS,
        PIECE_VALUES,
        createInitialState,
        fromFEN,
        toFEN,
        cloneState,
        findKing,
        isSquareAttacked,
        isInCheck,
        getLegalMoves,
        makeMove,
        resignGame,
        drawByAgreement,
        perft,
        squareName,
        parseSquare,
        getMaterialSummary,
    };
}));
