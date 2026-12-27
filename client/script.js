(function () {
    'use strict';

    const Engine = window.ChessEngine;
    const AI = window.ChessAI;
    const Pieces = window.ChessPieces;

    // App State
    const app = {
        mode: 'local', // 'local' | 'ai' | 'online'
        state: Engine.createInitialState(),
        undoStack: [],
        flipped: false,
        selectedSquare: null, // [r, c]
        legalMovesForSelected: [],
        pendingPromotion: null, // { from, to }
        soundEnabled: localStorage.getItem('chess_sound') !== 'off',

        // AI settings
        aiHumanColor: 'w',
        aiDifficulty: 'medium',
        aiThinking: false,
        aiTimerId: null,

        // Online settings
        ws: null,
        roomCode: null,
        onlineColor: null, // 'w' | 'b' | 'spectator' | null
        playersConnected: { w: false, b: false },
        spectatorsCount: 0,
        drawOfferFrom: null,
        rematchVotes: { w: false, b: false },
    };

    // DOM Elements
    const el = {
        board: document.getElementById('board'),
        modeTabs: document.querySelectorAll('.mode-tab'),
        flipBoardBtn: document.getElementById('flipBoardBtn'),
        soundToggleBtn: document.getElementById('soundToggleBtn'),
        statusBanner: document.getElementById('statusBanner'),
        statusText: document.getElementById('statusText'),
        toastBanner: document.getElementById('toastBanner'),

        topPlayerBar: document.getElementById('topPlayerBar'),
        topColorPip: document.getElementById('topColorPip'),
        topPlayerName: document.getElementById('topPlayerName'),
        topTurnBadge: document.getElementById('topTurnBadge'),
        topCaptured: document.getElementById('topCaptured'),
        topMaterialDiff: document.getElementById('topMaterialDiff'),

        bottomPlayerBar: document.getElementById('bottomPlayerBar'),
        bottomColorPip: document.getElementById('bottomColorPip'),
        bottomPlayerName: document.getElementById('bottomPlayerName'),
        bottomTurnBadge: document.getElementById('bottomTurnBadge'),
        bottomCaptured: document.getElementById('bottomCaptured'),
        bottomMaterialDiff: document.getElementById('bottomMaterialDiff'),

        panelLocal: document.getElementById('panelLocal'),
        newLocalGameBtn: document.getElementById('newLocalGameBtn'),

        panelAi: document.getElementById('panelAi'),
        aiColorSelect: document.getElementById('aiColorSelect'),
        aiDifficultySelect: document.getElementById('aiDifficultySelect'),
        newAiGameBtn: document.getElementById('newAiGameBtn'),

        panelOnline: document.getElementById('panelOnline'),
        onlineLobby: document.getElementById('onlineLobby'),
        onlineColorSelect: document.getElementById('onlineColorSelect'),
        createRoomBtn: document.getElementById('createRoomBtn'),
        joinRoomForm: document.getElementById('joinRoomForm'),
        joinRoomInput: document.getElementById('joinRoomInput'),
        onlineRoomInfo: document.getElementById('onlineRoomInfo'),
        roomCodeDisplay: document.getElementById('roomCodeDisplay'),
        copyRoomBtn: document.getElementById('copyRoomBtn'),
        onlineRoleBadge: document.getElementById('onlineRoleBadge'),
        onlineOpponentBadge: document.getElementById('onlineOpponentBadge'),
        drawOfferAlert: document.getElementById('drawOfferAlert'),
        acceptDrawBtn: document.getElementById('acceptDrawBtn'),
        declineDrawBtn: document.getElementById('declineDrawBtn'),
        offerDrawBtn: document.getElementById('offerDrawBtn'),
        rematchBtn: document.getElementById('rematchBtn'),
        leaveRoomBtn: document.getElementById('leaveRoomBtn'),

        undoBtn: document.getElementById('undoBtn'),
        resignBtn: document.getElementById('resignBtn'),
        copyFenBtn: document.getElementById('copyFenBtn'),

        moveCountBadge: document.getElementById('moveCountBadge'),
        moveHistoryContainer: document.getElementById('moveHistoryContainer'),
        moveHistoryEmpty: document.getElementById('moveHistoryEmpty'),
        moveHistoryTable: document.getElementById('moveHistoryTable'),
        moveHistoryBody: document.getElementById('moveHistoryBody'),

        promotionModal: document.getElementById('promotionModal'),
        promotionChoices: document.getElementById('promotionChoices'),
        cancelPromotionBtn: document.getElementById('cancelPromotionBtn'),
    };

    // Synthesized Sound Effects (Web Audio API)
    let audioCtx = null;
    function playTone(freq, duration, type = 'triangle', gainVal = 0.08) {
        if (!app.soundEnabled) return;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        try {
            if (!audioCtx) audioCtx = new Ctx();
            if (audioCtx.state === 'suspended') audioCtx.resume();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
            gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start();
            osc.stop(audioCtx.currentTime + duration);
        } catch {
            // Ignore audio errors if blocked by browser autoplay policy
        }
    }

    function playSoundForState(prevState, nextState) {
        const lastHist = nextState.history[nextState.history.length - 1];
        if (!lastHist) return;
        if (nextState.winner) {
            playTone(523.25, 0.14, 'sine', 0.09);
            setTimeout(() => playTone(659.25, 0.22, 'sine', 0.09), 110);
        } else if (nextState.status === 'check') {
            playTone(620, 0.13, 'sawtooth', 0.06);
        } else if (lastHist.captured) {
            playTone(210, 0.09, 'square', 0.06);
        } else if (prevState.history.length !== nextState.history.length) {
            playTone(155, 0.07, 'triangle', 0.08);
        }
    }

    let toastTimeout = null;
    function showToast(msg) {
        el.toastBanner.textContent = msg;
        el.toastBanner.hidden = false;
        clearTimeout(toastTimeout);
        toastTimeout = setTimeout(() => {
            el.toastBanner.hidden = true;
        }, 4000);
    }

    function clearSelection() {
        app.selectedSquare = null;
        app.legalMovesForSelected = [];
    }

    function cancelAiTimer() {
        if (app.aiTimerId) {
            clearTimeout(app.aiTimerId);
            app.aiTimerId = null;
        }
        app.aiThinking = false;
    }

    function canHumanInteractWithColor(pieceColor) {
        if (app.state.winner) return false;
        if (pieceColor !== app.state.turn) return false;

        if (app.mode === 'local') return true;
        if (app.mode === 'ai') return !app.aiThinking && pieceColor === app.aiHumanColor;
        if (app.mode === 'online') return Boolean(app.roomCode) && pieceColor === app.onlineColor;
        return false;
    }

    function canMakeMoveNow() {
        return canHumanInteractWithColor(app.state.turn);
    }

    function resolveMove(from, to) {
        const matching = app.legalMovesForSelected.filter(
            m => m.to[0] === to[0] && m.to[1] === to[1]
        );
        if (matching.length === 0) return false;

        const isPromotion = matching.some(m => Boolean(m.promotion));
        if (isPromotion) {
            openPromotionModal(from, to);
            return true;
        }

        dispatchMove({ from, to });
        return true;
    }

    function dispatchMove(movePayload) {
        clearSelection();

        if (app.mode === 'online') {
            if (app.ws && app.ws.readyState === WebSocket.OPEN) {
                app.ws.send(JSON.stringify({ type: 'move', ...movePayload }));
            } else {
                showToast('Not connected to server.');
            }
            renderAll();
            return;
        }

        const prev = app.state;
        try {
            const next = Engine.makeMove(prev, movePayload);
            app.undoStack.push(prev);
            app.state = next;
            playSoundForState(prev, next);
            renderAll();

            if (app.mode === 'ai' && !next.winner && next.turn !== app.aiHumanColor) {
                scheduleAiMove();
            }
        } catch (err) {
            showToast(err.message || 'Invalid move.');
            renderAll();
        }
    }

    function scheduleAiMove() {
        cancelAiTimer();
        app.aiThinking = true;
        renderStatus();

        app.aiTimerId = setTimeout(() => {
            app.aiTimerId = null;
            if (app.mode !== 'ai' || app.state.winner || app.state.turn === app.aiHumanColor) {
                app.aiThinking = false;
                renderAll();
                return;
            }
            const prev = app.state;
            const move = AI.chooseBestMove(prev, app.aiDifficulty);
            app.aiThinking = false;
            if (move) {
                app.undoStack.push(prev);
                app.state = Engine.makeMove(prev, move);
                playSoundForState(prev, app.state);
            }
            renderAll();
        }, 180);
    }

    function openPromotionModal(from, to) {
        app.pendingPromotion = { from, to };
        const color = app.state.turn;
        el.promotionChoices.innerHTML = '';

        for (const type of ['Q', 'R', 'B', 'N']) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'promotion-btn';
            btn.setAttribute('aria-label', `Promote to ${type}`);
            btn.innerHTML = Pieces.renderPieceSVG(`${color}${type}`);
            btn.onclick = () => {
                const pending = app.pendingPromotion;
                closePromotionModal();
                if (pending) {
                    dispatchMove({ from: pending.from, to: pending.to, promotion: type });
                }
            };
            el.promotionChoices.appendChild(btn);
        }

        el.promotionModal.hidden = false;
        const firstBtn = el.promotionChoices.querySelector('button');
        if (firstBtn) firstBtn.focus();
    }

    function closePromotionModal() {
        app.pendingPromotion = null;
        el.promotionModal.hidden = true;
    }

    // Mode Switching & New Games
    function switchMode(newMode) {
        if (app.mode === newMode) return;
        cancelAiTimer();
        closePromotionModal();
        clearSelection();

        if (app.mode === 'online' && app.ws) {
            app.ws.close();
            app.ws = null;
            app.roomCode = null;
            app.onlineColor = null;
        }

        app.mode = newMode;
        el.modeTabs.forEach(tab => {
            const active = tab.dataset.mode === newMode;
            tab.classList.toggle('active', active);
            tab.setAttribute('aria-selected', String(active));
        });

        el.panelLocal.hidden = newMode !== 'local';
        el.panelAi.hidden = newMode !== 'ai';
        el.panelOnline.hidden = newMode !== 'online';

        if (newMode === 'local') {
            startLocalGame();
        } else if (newMode === 'ai') {
            startAiGame();
        } else {
            app.state = Engine.createInitialState();
            app.undoStack = [];
            app.flipped = false;
            renderAll();
        }
    }

    function startLocalGame() {
        cancelAiTimer();
        closePromotionModal();
        clearSelection();
        app.state = Engine.createInitialState();
        app.undoStack = [];
        renderAll();
    }

    function startAiGame() {
        cancelAiTimer();
        closePromotionModal();
        clearSelection();

        const choice = el.aiColorSelect.value;
        app.aiHumanColor = choice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : choice;
        app.aiDifficulty = el.aiDifficultySelect.value;
        app.flipped = app.aiHumanColor === 'b';
        app.state = Engine.createInitialState();
        app.undoStack = [];
        renderAll();

        if (app.aiHumanColor === 'b') {
            scheduleAiMove();
        }
    }

    // Online WebSocket Client
    function ensureWebSocketConnected(onOpenAction) {
        if (app.ws && app.ws.readyState === WebSocket.OPEN) {
            onOpenAction();
            return;
        }
        if (app.ws && app.ws.readyState === WebSocket.CONNECTING) {
            app.ws.addEventListener('open', onOpenAction, { once: true });
            return;
        }

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}`);
        app.ws = ws;

        ws.addEventListener('open', () => {
            onOpenAction();
        });

        ws.addEventListener('message', (event) => {
            const msg = JSON.parse(event.data);
            handleServerMessage(msg);
        });

        ws.addEventListener('close', () => {
            if (app.mode === 'online' && app.roomCode) {
                showToast('Disconnected from multiplayer server.');
            }
            app.ws = null;
        });

        ws.addEventListener('error', () => {
            showToast('WebSocket connection error.');
        });
    }

    function handleServerMessage(msg) {
        if (msg.type === 'error') {
            showToast(msg.message);
            return;
        }

        if (msg.type === 'roomJoined') {
            const prev = app.state;
            app.roomCode = msg.roomCode;
            app.onlineColor = msg.color;
            app.state = msg.state;
            app.playersConnected = msg.players;
            app.spectatorsCount = msg.spectators || 0;
            app.drawOfferFrom = msg.drawOfferFrom;
            app.rematchVotes = msg.rematchVotes || { w: false, b: false };
            app.flipped = msg.color === 'b';
            clearSelection();
            closePromotionModal();
            if (prev.history.length !== msg.state.history.length) {
                playSoundForState(prev, msg.state);
            }
            renderAll();
            return;
        }

        if (msg.type === 'stateUpdate') {
            const prev = app.state;
            app.state = msg.state;
            app.playersConnected = msg.players;
            app.spectatorsCount = msg.spectators || 0;
            app.drawOfferFrom = msg.drawOfferFrom;
            app.rematchVotes = msg.rematchVotes || { w: false, b: false };
            playSoundForState(prev, msg.state);
            renderAll();
            return;
        }

        if (msg.type === 'playerLeft') {
            app.playersConnected = msg.players;
            app.spectatorsCount = msg.spectators || 0;
            app.drawOfferFrom = msg.drawOfferFrom;
            app.rematchVotes = msg.rematchVotes || { w: false, b: false };
            showToast(`${msg.color === 'w' ? 'White' : 'Black'} left the room.`);
            renderAll();
        }
    }

    // Rendering
    function renderAll() {
        renderBoard();
        renderPlayerBars();
        renderStatus();
        renderMoveHistory();
        renderControls();
    }

    function renderBoard() {
        const state = app.state;
        const checkedKingPos =
            state.status === 'check' || state.status === 'checkmate'
                ? Engine.findKing(state.board, state.turn)
                : null;

        const legalTargets = new Map();
        for (const m of app.legalMovesForSelected) {
            legalTargets.set(`${m.to[0]},${m.to[1]}`, m);
        }

        el.board.innerHTML = '';

        for (let viewR = 0; viewR < 8; viewR++) {
            for (let viewC = 0; viewC < 8; viewC++) {
                const r = app.flipped ? 7 - viewR : viewR;
                const c = app.flipped ? 7 - viewC : viewC;
                const piece = state.board[r][c];
                const isLight = (r + c) % 2 === 0;

                const sqBtn = document.createElement('button');
                sqBtn.type = 'button';
                sqBtn.className = `square ${isLight ? 'light' : 'dark'}`;
                sqBtn.dataset.row = String(r);
                sqBtn.dataset.col = String(c);

                const sqName = Engine.squareName(r, c);
                const pieceLabel = piece ? Pieces.getPieceLabel(piece) : 'Empty';
                sqBtn.setAttribute('aria-label', `${sqName}, ${pieceLabel}`);

                if (
                    state.lastMove &&
                    ((state.lastMove.from[0] === r && state.lastMove.from[1] === c) ||
                        (state.lastMove.to[0] === r && state.lastMove.to[1] === c))
                ) {
                    sqBtn.classList.add('last-move');
                }

                if (
                    app.selectedSquare &&
                    app.selectedSquare[0] === r &&
                    app.selectedSquare[1] === c
                ) {
                    sqBtn.classList.add('selected');
                }

                if (checkedKingPos && checkedKingPos[0] === r && checkedKingPos[1] === c) {
                    sqBtn.classList.add('in-check');
                }

                // Coordinate labels on bottom & left edges
                if (viewC === 0) {
                    const rankSpan = document.createElement('span');
                    rankSpan.className = 'coord-rank';
                    rankSpan.textContent = Engine.RANKS[r];
                    sqBtn.appendChild(rankSpan);
                }
                if (viewR === 7) {
                    const fileSpan = document.createElement('span');
                    fileSpan.className = 'coord-file';
                    fileSpan.textContent = Engine.FILES[c];
                    sqBtn.appendChild(fileSpan);
                }

                if (piece) {
                    const wrap = document.createElement('span');
                    wrap.className = 'piece-wrapper';
                    wrap.innerHTML = Pieces.renderPieceSVG(piece);
                    sqBtn.appendChild(wrap);

                    if (canHumanInteractWithColor(piece[0])) {
                        sqBtn.classList.add('has-own-piece');
                        sqBtn.draggable = true;
                        sqBtn.addEventListener('dragstart', (e) => {
                            selectSquare(r, c);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', `${r},${c}`);
                        });
                        sqBtn.addEventListener('dragend', () => {
                            document.querySelectorAll('.square.drag-over').forEach(s => s.classList.remove('drag-over'));
                        });
                    }
                }

                const legalMove = legalTargets.get(`${r},${c}`);
                if (legalMove) {
                    const marker = document.createElement('span');
                    marker.className = legalMove.isCapture || piece ? 'capture-ring' : 'move-dot';
                    sqBtn.appendChild(marker);
                }

                sqBtn.addEventListener('click', () => handleSquareClick(r, c));
                sqBtn.addEventListener('dragover', (e) => {
                    if (app.selectedSquare && legalTargets.has(`${r},${c}`)) {
                        e.preventDefault();
                        sqBtn.classList.add('drag-over');
                    }
                });
                sqBtn.addEventListener('dragleave', () => {
                    sqBtn.classList.remove('drag-over');
                });
                sqBtn.addEventListener('drop', (e) => {
                    e.preventDefault();
                    sqBtn.classList.remove('drag-over');
                    if (app.selectedSquare) {
                        resolveMove(app.selectedSquare, [r, c]);
                    }
                });

                el.board.appendChild(sqBtn);
            }
        }
    }

    function selectSquare(r, c) {
        const piece = app.state.board[r][c];
        if (!piece || !canHumanInteractWithColor(piece[0])) return false;

        app.selectedSquare = [r, c];
        app.legalMovesForSelected = Engine.getLegalMoves(app.state, [r, c]);
        renderBoard();
        return true;
    }

    function handleSquareClick(r, c) {
        if (!canMakeMoveNow()) return;

        if (app.selectedSquare) {
            const [sr, sc] = app.selectedSquare;
            if (sr === r && sc === c) {
                clearSelection();
                renderBoard();
                return;
            }
            if (resolveMove(app.selectedSquare, [r, c])) {
                return;
            }
        }

        const piece = app.state.board[r][c];
        if (piece && canHumanInteractWithColor(piece[0])) {
            selectSquare(r, c);
        } else if (app.selectedSquare) {
            clearSelection();
            renderBoard();
        }
    }

    function labelForColor(color) {
        if (app.mode === 'local') {
            return color === 'w' ? 'White' : 'Black';
        }
        if (app.mode === 'ai') {
            if (color === app.aiHumanColor) return `You (${color === 'w' ? 'White' : 'Black'})`;
            const diff = app.aiDifficulty.charAt(0).toUpperCase() + app.aiDifficulty.slice(1);
            return `Bot · ${diff}`;
        }
        if (app.mode === 'online') {
            if (!app.roomCode) return color === 'w' ? 'White' : 'Black';
            if (color === app.onlineColor) return `You (${color === 'w' ? 'White' : 'Black'})`;
            return app.playersConnected[color]
                ? `Opponent (${color === 'w' ? 'White' : 'Black'})`
                : `Waiting (${color === 'w' ? 'White' : 'Black'})`;
        }
        return color === 'w' ? 'White' : 'Black';
    }

    function renderPlayerBar(side, color, material) {
        const isTop = side === 'top';
        const bar = isTop ? el.topPlayerBar : el.bottomPlayerBar;
        const pip = isTop ? el.topColorPip : el.bottomColorPip;
        const nameEl = isTop ? el.topPlayerName : el.bottomPlayerName;
        const turnBadge = isTop ? el.topTurnBadge : el.bottomTurnBadge;
        const capturedEl = isTop ? el.topCaptured : el.bottomCaptured;
        const diffEl = isTop ? el.topMaterialDiff : el.bottomMaterialDiff;

        pip.className = `color-pip ${color === 'w' ? 'white' : 'black'}`;
        nameEl.textContent = labelForColor(color);

        const isTurn = !app.state.winner && app.state.turn === color;
        bar.classList.toggle('active-turn', isTurn);
        turnBadge.hidden = !isTurn;

        const capturedList = color === 'w' ? app.state.capturedByWhite : app.state.capturedByBlack;
        const order = { Q: 5, R: 4, B: 3, N: 2, P: 1 };
        const sorted = capturedList.slice().sort((a, b) => (order[b[1]] || 0) - (order[a[1]] || 0));
        capturedEl.innerHTML = sorted
            .map(p => Pieces.renderPieceSVG(p, 'captured-piece-svg'))
            .join('');

        const adv = color === 'w' ? material.advantage : -material.advantage;
        diffEl.textContent = adv > 0 ? `+${adv}` : '';
    }

    function renderPlayerBars() {
        const material = Engine.getMaterialSummary(app.state);
        const topColor = app.flipped ? 'w' : 'b';
        const bottomColor = app.flipped ? 'b' : 'w';
        renderPlayerBar('top', topColor, material);
        renderPlayerBar('bottom', bottomColor, material);
    }

    function renderStatus() {
        const s = app.state;
        const turnName = s.turn === 'w' ? 'White' : 'Black';
        const winnerName = s.winner === 'w' ? 'White' : s.winner === 'b' ? 'Black' : '';

        el.statusBanner.classList.remove('check', 'ended');

        if (s.status === 'checkmate') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = `Checkmate — ${winnerName} wins!`;
        } else if (s.status === 'stalemate') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = 'Draw by stalemate';
        } else if (s.status === 'draw_repetition') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = 'Draw by threefold repetition';
        } else if (s.status === 'draw_50_move') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = 'Draw by 50-move rule';
        } else if (s.status === 'draw_insufficient') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = 'Draw by insufficient material';
        } else if (s.status === 'draw_agreement') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = 'Draw by agreement';
        } else if (s.status === 'resigned') {
            el.statusBanner.classList.add('ended');
            el.statusText.textContent = `${s.winner === 'w' ? 'Black' : 'White'} resigned — ${winnerName} wins!`;
        } else if (app.aiThinking) {
            el.statusText.textContent = 'Bot is thinking...';
        } else if (s.status === 'check') {
            el.statusBanner.classList.add('check');
            el.statusText.textContent = `${turnName} is in check!`;
        } else if (app.mode === 'online' && !app.roomCode) {
            el.statusText.textContent = 'Create or join an online room';
        } else {
            el.statusText.textContent = `${turnName} to move`;
        }
    }

    function renderMoveHistory() {
        const hist = app.state.history;
        el.moveCountBadge.textContent = `${hist.length} ${hist.length === 1 ? 'ply' : 'plies'}`;

        if (hist.length === 0) {
            el.moveHistoryEmpty.hidden = false;
            el.moveHistoryTable.hidden = true;
            el.moveHistoryBody.innerHTML = '';
            return;
        }

        el.moveHistoryEmpty.hidden = true;
        el.moveHistoryTable.hidden = false;

        const rows = [];
        for (let i = 0; i < hist.length; i += 2) {
            const moveNum = Math.floor(i / 2) + 1;
            const whiteMove = hist[i];
            const blackMove = hist[i + 1];
            const wLatest = i === hist.length - 1 ? ' class="move-latest"' : '';
            const bLatest = i + 1 === hist.length - 1 ? ' class="move-latest"' : '';
            rows.push(
                `<tr>` +
                `<td>${moveNum}.</td>` +
                `<td${wLatest}>${whiteMove ? whiteMove.san : ''}</td>` +
                `<td${bLatest}>${blackMove ? blackMove.san : ''}</td>` +
                `</tr>`
            );
        }
        el.moveHistoryBody.innerHTML = rows.join('');
        el.moveHistoryContainer.scrollTop = el.moveHistoryContainer.scrollHeight;
    }

    function renderControls() {
        const inRoom = app.mode === 'online' && Boolean(app.roomCode);
        const isOnlinePlayer = inRoom && (app.onlineColor === 'w' || app.onlineColor === 'b');

        el.onlineLobby.hidden = app.mode !== 'online' || inRoom;
        el.onlineRoomInfo.hidden = !inRoom;

        if (inRoom) {
            el.roomCodeDisplay.textContent = app.roomCode;
            el.onlineRoleBadge.textContent =
                app.onlineColor === 'w'
                    ? 'Playing White'
                    : app.onlineColor === 'b'
                        ? 'Playing Black'
                        : `Spectating (${app.spectatorsCount})`;

            const oppColor = app.onlineColor === 'w' ? 'b' : 'w';
            const oppPresent = app.onlineColor === 'spectator'
                ? app.playersConnected.w && app.playersConnected.b
                : app.playersConnected[oppColor];
            el.onlineOpponentBadge.textContent = oppPresent ? 'Opponent connected' : 'Waiting for opponent';

            const incomingDraw =
                isOnlinePlayer &&
                app.drawOfferFrom &&
                app.drawOfferFrom !== app.onlineColor &&
                !app.state.winner;
            el.drawOfferAlert.hidden = !incomingDraw;

            el.offerDrawBtn.disabled = !isOnlinePlayer || Boolean(app.state.winner) || Boolean(app.drawOfferFrom);
            el.offerDrawBtn.textContent =
                app.drawOfferFrom === app.onlineColor ? 'Draw Offered' : 'Offer Draw';

            const myRematch = isOnlinePlayer && app.rematchVotes[app.onlineColor];
            const oppRematch = isOnlinePlayer && app.rematchVotes[oppColor];
            el.rematchBtn.disabled = !isOnlinePlayer || myRematch;
            el.rematchBtn.textContent = myRematch
                ? 'Rematch Requested'
                : oppRematch
                    ? 'Accept Rematch'
                    : 'Rematch';
        }

        el.undoBtn.hidden = app.mode === 'online';
        el.undoBtn.disabled = app.mode === 'online' || app.undoStack.length === 0 || app.aiThinking;

        const canResign =
            !app.state.winner &&
            (app.mode === 'local' ||
                (app.mode === 'ai' && !app.aiThinking) ||
                isOnlinePlayer);
        el.resignBtn.disabled = !canResign;

        el.soundToggleBtn.textContent = app.soundEnabled ? '🔊' : '🔇';
        el.soundToggleBtn.setAttribute('aria-pressed', String(app.soundEnabled));
    }

    // Event Bindings
    el.modeTabs.forEach(tab => {
        tab.addEventListener('click', () => switchMode(tab.dataset.mode));
    });

    el.flipBoardBtn.addEventListener('click', () => {
        app.flipped = !app.flipped;
        renderBoard();
        renderPlayerBars();
    });

    el.soundToggleBtn.addEventListener('click', () => {
        app.soundEnabled = !app.soundEnabled;
        localStorage.setItem('chess_sound', app.soundEnabled ? 'on' : 'off');
        renderControls();
    });

    el.newLocalGameBtn.addEventListener('click', startLocalGame);
    el.newAiGameBtn.addEventListener('click', startAiGame);

    el.undoBtn.addEventListener('click', () => {
        if (app.mode === 'online' || app.undoStack.length === 0 || app.aiThinking) return;
        clearSelection();
        if (app.mode === 'ai') {
            // Undo back to the human's turn
            let restored = app.undoStack.pop();
            while (restored && restored.turn !== app.aiHumanColor && app.undoStack.length > 0) {
                restored = app.undoStack.pop();
            }
            if (restored) app.state = restored;
        } else {
            app.state = app.undoStack.pop();
        }
        renderAll();
    });

    el.resignBtn.addEventListener('click', () => {
        if (app.state.winner) return;
        if (app.mode === 'online') {
            if (app.ws && app.ws.readyState === WebSocket.OPEN) {
                app.ws.send(JSON.stringify({ type: 'resign' }));
            }
            return;
        }
        const resigningColor = app.mode === 'ai' ? app.aiHumanColor : app.state.turn;
        app.state = Engine.resignGame(app.state, resigningColor);
        app.undoStack = [];
        cancelAiTimer();
        closePromotionModal();
        clearSelection();
        renderAll();
    });

    el.copyFenBtn.addEventListener('click', async () => {
        const fen = Engine.toFEN(app.state);
        try {
            await navigator.clipboard.writeText(fen);
            showToast('Copied FEN to clipboard.');
        } catch {
            showToast(`FEN: ${fen}`);
        }
    });

    el.cancelPromotionBtn.addEventListener('click', closePromotionModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !el.promotionModal.hidden) {
            closePromotionModal();
        }
    });

    // Online buttons
    el.createRoomBtn.addEventListener('click', () => {
        const preferredColor = el.onlineColorSelect.value;
        ensureWebSocketConnected(() => {
            app.ws.send(JSON.stringify({ type: 'createRoom', preferredColor }));
        });
    });

    el.joinRoomForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = el.joinRoomInput.value.trim().toUpperCase();
        if (!code) {
            showToast('Enter a room code to join.');
            return;
        }
        ensureWebSocketConnected(() => {
            app.ws.send(JSON.stringify({ type: 'joinRoom', roomCode: code }));
        });
    });

    el.copyRoomBtn.addEventListener('click', async () => {
        if (!app.roomCode) return;
        const shareUrl = `${window.location.origin}/?room=${app.roomCode}`;
        try {
            await navigator.clipboard.writeText(shareUrl);
            showToast(`Copied invite link for room ${app.roomCode}.`);
        } catch {
            showToast(`Room code: ${app.roomCode}`);
        }
    });

    el.offerDrawBtn.addEventListener('click', () => {
        if (app.ws && app.ws.readyState === WebSocket.OPEN) {
            app.ws.send(JSON.stringify({ type: 'offerDraw' }));
        }
    });

    el.acceptDrawBtn.addEventListener('click', () => {
        if (app.ws && app.ws.readyState === WebSocket.OPEN) {
            app.ws.send(JSON.stringify({ type: 'respondDraw', accept: true }));
        }
    });

    el.declineDrawBtn.addEventListener('click', () => {
        if (app.ws && app.ws.readyState === WebSocket.OPEN) {
            app.ws.send(JSON.stringify({ type: 'respondDraw', accept: false }));
        }
    });

    el.rematchBtn.addEventListener('click', () => {
        if (app.ws && app.ws.readyState === WebSocket.OPEN) {
            app.ws.send(JSON.stringify({ type: 'requestRematch' }));
        }
    });

    el.leaveRoomBtn.addEventListener('click', () => {
        if (app.ws) app.ws.close();
        app.ws = null;
        app.roomCode = null;
        app.onlineColor = null;
        app.state = Engine.createInitialState();
        renderAll();
    });

    // Auto-join if ?room=CODE is present in URL
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
        switchMode('online');
        el.joinRoomInput.value = urlRoom.trim().toUpperCase();
        ensureWebSocketConnected(() => {
            app.ws.send(JSON.stringify({ type: 'joinRoom', roomCode: el.joinRoomInput.value }));
        });
    } else {
        renderAll();
    }
}());
