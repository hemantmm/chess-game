const http = require('node:http');
const path = require('node:path');
const express = require('express');
const WebSocket = require('ws');
const {
    createInitialState,
    makeMove,
    resignGame,
    drawByAgreement,
} = require('./gameLogic');

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(rooms) {
    for (let attempt = 0; attempt < 20; attempt++) {
        let code = '';
        for (let i = 0; i < 6; i++) {
            code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
        }
        if (!rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

function sendJSON(ws, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
    }
}

function roomSummary(room) {
    return {
        roomCode: room.code,
        state: room.state,
        players: {
            w: Boolean(room.players.w),
            b: Boolean(room.players.b),
        },
        spectators: room.spectators.size,
        drawOfferFrom: room.drawOfferFrom,
        rematchVotes: { ...room.rematchVotes },
    };
}

function broadcastRoom(room, type = 'stateUpdate') {
    const payload = { type, ...roomSummary(room) };
    if (room.players.w) sendJSON(room.players.w, payload);
    if (room.players.b) sendJSON(room.players.b, payload);
    for (const spec of room.spectators) {
        sendJSON(spec, payload);
    }
}

function detachClientFromRoom(ws, rooms) {
    const roomCode = ws.roomCode;
    if (!roomCode) return;

    const room = rooms.get(roomCode);
    ws.roomCode = null;
    if (!room) return;

    let leftColor = null;
    if (room.players.w === ws) {
        room.players.w = null;
        leftColor = 'w';
    } else if (room.players.b === ws) {
        room.players.b = null;
        leftColor = 'b';
    } else {
        room.spectators.delete(ws);
    }

    if (leftColor) {
        room.rematchVotes[leftColor] = false;
        if (room.drawOfferFrom === leftColor) {
            room.drawOfferFrom = null;
        }
    }

    const isEmpty = !room.players.w && !room.players.b && room.spectators.size === 0;
    if (isEmpty) {
        rooms.delete(roomCode);
        return;
    }

    if (leftColor) {
        const notice = {
            type: 'playerLeft',
            color: leftColor,
            ...roomSummary(room),
        };
        if (room.players.w) sendJSON(room.players.w, notice);
        if (room.players.b) sendJSON(room.players.b, notice);
        for (const spec of room.spectators) sendJSON(spec, notice);
    } else {
        broadcastRoom(room, 'stateUpdate');
    }
}

function createChessServer() {
    const app = express();
    const server = http.createServer(app);
    const wss = new WebSocket.Server({ server });
    const rooms = new Map();

    app.use('/shared', express.static(path.join(__dirname, '../shared')));
    app.use(express.static(path.join(__dirname, '../client')));

    app.get('/health', (_req, res) => {
        res.json({ ok: true, rooms: rooms.size });
    });

    wss.on('connection', (ws) => {
        ws.roomCode = null;

        ws.on('message', (raw) => {
            let data;
            try {
                data = JSON.parse(raw.toString());
            } catch {
                sendJSON(ws, { type: 'error', message: 'Invalid JSON payload' });
                return;
            }

            if (data.type === 'createRoom') {
                detachClientFromRoom(ws, rooms);
                const code = generateRoomCode(rooms);
                let color = data.preferredColor;
                if (color !== 'w' && color !== 'b') {
                    color = Math.random() < 0.5 ? 'w' : 'b';
                }

                const room = {
                    code,
                    state: createInitialState(),
                    players: { w: null, b: null },
                    spectators: new Set(),
                    drawOfferFrom: null,
                    rematchVotes: { w: false, b: false },
                };
                room.players[color] = ws;
                rooms.set(code, room);
                ws.roomCode = code;

                sendJSON(ws, {
                    type: 'roomJoined',
                    color,
                    ...roomSummary(room),
                });
                return;
            }

            if (data.type === 'joinRoom') {
                const code = String(data.roomCode || '').trim().toUpperCase();
                const room = rooms.get(code);
                if (!room) {
                    sendJSON(ws, { type: 'error', message: 'Room not found. Check the room code and try again.' });
                    return;
                }

                detachClientFromRoom(ws, rooms);

                let assigned = 'spectator';
                if (!room.players.w) {
                    room.players.w = ws;
                    assigned = 'w';
                } else if (!room.players.b) {
                    room.players.b = ws;
                    assigned = 'b';
                } else {
                    room.spectators.add(ws);
                }
                ws.roomCode = code;

                sendJSON(ws, {
                    type: 'roomJoined',
                    color: assigned,
                    ...roomSummary(room),
                });
                const updatePayload = { type: 'stateUpdate', ...roomSummary(room) };
                if (room.players.w && room.players.w !== ws) sendJSON(room.players.w, updatePayload);
                if (room.players.b && room.players.b !== ws) sendJSON(room.players.b, updatePayload);
                for (const spec of room.spectators) {
                    if (spec !== ws) sendJSON(spec, updatePayload);
                }
                return;
            }

            const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
            if (!room) {
                sendJSON(ws, { type: 'error', message: 'You are not connected to a room.' });
                return;
            }

            const playerColor = room.players.w === ws ? 'w' : room.players.b === ws ? 'b' : null;
            if (!playerColor) {
                sendJSON(ws, { type: 'error', message: 'Spectators cannot perform game actions.' });
                return;
            }

            if (data.type === 'move') {
                if (room.state.winner) {
                    sendJSON(ws, { type: 'error', message: 'Game is already over.' });
                    return;
                }
                if (room.state.turn !== playerColor) {
                    sendJSON(ws, { type: 'error', message: 'Wait for your turn.' });
                    return;
                }
                try {
                    room.state = makeMove(room.state, {
                        from: data.from,
                        to: data.to,
                        promotion: data.promotion,
                    });
                    room.drawOfferFrom = null;
                    broadcastRoom(room, 'stateUpdate');
                } catch (err) {
                    sendJSON(ws, { type: 'error', message: err.message || 'Illegal move.' });
                }
                return;
            }

            if (data.type === 'resign') {
                if (room.state.winner) return;
                room.state = resignGame(room.state, playerColor);
                room.drawOfferFrom = null;
                broadcastRoom(room, 'stateUpdate');
                return;
            }

            if (data.type === 'offerDraw') {
                if (room.state.winner) return;
                room.drawOfferFrom = playerColor;
                broadcastRoom(room, 'stateUpdate');
                return;
            }

            if (data.type === 'respondDraw') {
                if (room.state.winner || !room.drawOfferFrom || room.drawOfferFrom === playerColor) {
                    return;
                }
                if (data.accept) {
                    room.state = drawByAgreement(room.state);
                }
                room.drawOfferFrom = null;
                broadcastRoom(room, 'stateUpdate');
                return;
            }

            if (data.type === 'requestRematch') {
                room.rematchVotes[playerColor] = true;
                const oppColor = playerColor === 'w' ? 'b' : 'w';
                const bothReady = room.rematchVotes.w && room.rematchVotes.b;
                const singlePlayerReset = !room.players[oppColor];

                if (bothReady || singlePlayerReset) {
                    // Swap sides so players alternate White and Black
                    const prevW = room.players.w;
                    const prevB = room.players.b;
                    room.players.w = prevB;
                    room.players.b = prevW;
                    room.state = createInitialState();
                    room.drawOfferFrom = null;
                    room.rematchVotes = { w: false, b: false };

                    const summary = roomSummary(room);
                    if (room.players.w) sendJSON(room.players.w, { type: 'roomJoined', color: 'w', ...summary });
                    if (room.players.b) sendJSON(room.players.b, { type: 'roomJoined', color: 'b', ...summary });
                    for (const spec of room.spectators) {
                        sendJSON(spec, { type: 'roomJoined', color: 'spectator', ...summary });
                    }
                } else {
                    broadcastRoom(room, 'stateUpdate');
                }
                return;
            }

            sendJSON(ws, { type: 'error', message: `Unknown message type: ${data.type}` });
        });

        ws.on('close', () => {
            detachClientFromRoom(ws, rooms);
        });
    });

    return { app, server, wss, rooms };
}

if (require.main === module) {
    const port = Number(process.env.PORT) || 3000;
    const { server } = createChessServer();
    server.listen(port, () => {
        console.log(`Chess server listening on http://localhost:${port}`);
    });
}

module.exports = { createChessServer };
