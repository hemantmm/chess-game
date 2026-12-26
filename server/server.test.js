const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');

const { createChessServer } = require('./server');

function connectClient(port) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);
        const queue = [];
        const waiters = [];

        ws.on('message', (raw) => {
            const msg = JSON.parse(raw.toString());
            if (waiters.length > 0) {
                waiters.shift()(msg);
            } else {
                queue.push(msg);
            }
        });

        ws.nextMessage = (predicate) => {
            const checkNext = () => {
                if (queue.length > 0) {
                    const msg = queue.shift();
                    if (!predicate || predicate(msg)) return Promise.resolve(msg);
                    return checkNext();
                }
                return new Promise((res) => {
                    const onMsg = (msg) => {
                        if (!predicate || predicate(msg)) res(msg);
                        else waiters.push(onMsg);
                    };
                    waiters.push(onMsg);
                });
            };
            return checkNext();
        };

        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
    });
}

describe('Chess WebSocket Multiplayer Server', () => {
    let runningServer = null;
    const openClients = [];

    afterEach(async () => {
        for (const ws of openClients) {
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                ws.close();
            }
        }
        openClients.length = 0;
        if (runningServer) {
            await new Promise((resolve) => runningServer.close(resolve));
            runningServer = null;
        }
    });

    async function startServer() {
        const { server } = createChessServer();
        runningServer = server;
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        return server.address().port;
    }

    it('creates a room, lets a second player join, and plays authoritative moves', async () => {
        const port = await startServer();
        const p1 = await connectClient(port);
        const p2 = await connectClient(port);
        openClients.push(p1, p2);

        p1.send(JSON.stringify({ type: 'createRoom', preferredColor: 'w' }));
        const created = await p1.nextMessage(m => m.type === 'roomJoined');
        assert.equal(created.color, 'w');
        assert.ok(created.roomCode);
        assert.equal(created.players.w, true);
        assert.equal(created.players.b, false);

        p2.send(JSON.stringify({ type: 'joinRoom', roomCode: created.roomCode.toLowerCase() }));
        const joined2 = await p2.nextMessage(m => m.type === 'roomJoined');
        const p1Notified = await p1.nextMessage(m => m.type === 'stateUpdate');
        assert.equal(joined2.color, 'b');
        assert.equal(joined2.players.w, true);
        assert.equal(joined2.players.b, true);
        assert.equal(p1Notified.players.b, true);

        // Black tries to move on White's turn -> rejected
        p2.send(JSON.stringify({ type: 'move', from: [1, 4], to: [3, 4] }));
        const err = await p2.nextMessage(m => m.type === 'error');
        assert.match(err.message, /turn/i);

        // White plays e2 -> e4
        p1.send(JSON.stringify({ type: 'move', from: [6, 4], to: [4, 4] }));
        const u1 = await p1.nextMessage(m => m.type === 'stateUpdate');
        const u2 = await p2.nextMessage(m => m.type === 'stateUpdate');
        assert.equal(u1.state.turn, 'b');
        assert.equal(u2.state.board[4][4], 'wP');
        assert.equal(u2.state.history[0].san, 'e4');
    });

    it('handles draw offers, resignation, and rematch votes', async () => {
        const port = await startServer();
        const p1 = await connectClient(port);
        const p2 = await connectClient(port);
        openClients.push(p1, p2);

        p1.send(JSON.stringify({ type: 'createRoom', preferredColor: 'w' }));
        const { roomCode } = await p1.nextMessage(m => m.type === 'roomJoined');

        p2.send(JSON.stringify({ type: 'joinRoom', roomCode }));
        await p2.nextMessage(m => m.type === 'roomJoined');
        await p1.nextMessage(m => m.type === 'stateUpdate');

        // P1 offers draw, P2 accepts
        p1.send(JSON.stringify({ type: 'offerDraw' }));
        const offerState = await p2.nextMessage(m => m.type === 'stateUpdate' && m.drawOfferFrom === 'w');
        assert.equal(offerState.drawOfferFrom, 'w');

        p2.send(JSON.stringify({ type: 'respondDraw', accept: true }));
        const drawDone = await p1.nextMessage(m => m.type === 'stateUpdate' && m.state.status === 'draw_agreement');
        assert.equal(drawDone.state.status, 'draw_agreement');
        assert.equal(drawDone.state.winner, 'draw');

        // Both vote rematch -> resets game and swaps colors
        p1.send(JSON.stringify({ type: 'requestRematch' }));
        await p2.nextMessage(m => m.type === 'stateUpdate');
        p2.send(JSON.stringify({ type: 'requestRematch' }));
        const p1Reset = await p1.nextMessage(m => m.type === 'roomJoined');
        const p2Reset = await p2.nextMessage(m => m.type === 'roomJoined');
        assert.equal(p1Reset.color, 'b');
        assert.equal(p2Reset.color, 'w');
        assert.equal(p1Reset.state.status, 'playing');
        assert.equal(p1Reset.state.history.length, 0);
    });

    it('returns an error when joining a nonexistent room', async () => {
        const port = await startServer();
        const p1 = await connectClient(port);
        openClients.push(p1);

        p1.send(JSON.stringify({ type: 'joinRoom', roomCode: 'NOPE99' }));
        const err = await p1.nextMessage(m => m.type === 'error');
        assert.match(err.message, /not found/i);
    });
});
