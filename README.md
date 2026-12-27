# Chess Arena

Play chess in your browser. Share a board with someone next to you, challenge the built-in bot, or invite a friend to an online room. Friends can also watch a game in progress.

## Run locally

You’ll need Git and Node.js with npm. These commands were tested with Node.js 24.

```sh
git clone https://github.com/hemantmm/chess-game.git
cd chess-game
npm ci
npm start
```

Open [localhost:3000](http://localhost:3000). The board and multiplayer connections use the same port. No build step or database is required.

If port 3000 is busy, run `PORT=4000 npm start` on macOS or Linux and open [localhost:4000](http://localhost:4000).

## Play a game

| Mode | How to start |
| --- | --- |
| **Local 2P** | Take turns on the same device. White moves first. Use **New Game** to reset the board. |
| **vs Bot** | Choose White, Black, or Random and a difficulty (Easy, Medium, or Hard). Select **Start Bot Match**. |
| **Online** | Choose a color and select **Create Room**, or enter a room code and select **Join**. |

Select a piece to see its legal moves, then select a destination. You can also drag and drop. You can track captured pieces, material advantage, and move history alongside the board.

- **Undo** is available in local and bot games only.
- **Copy FEN** copies the current position in Forsyth–Edwards Notation for use in another chess tool.
- Use the controls above the board to flip the board or mute sound.

The engine handles castling, en passant, and pawn promotion. It detects checkmate, stalemate, insufficient material, threefold repetition, and the 50-move rule.

## Invite a friend

1. In **Online**, select **Create Room**. Keep the room open.
2. Select **Copy** to share an invite link, or send the six-character room code. Your friend can open the link to join automatically or enter the code on the same server under **Online**.
3. Once both seats are taken, anyone else who joins can watch as a spectator. Players can offer a draw or resign. When both players select **Rematch**, they swap colors.

To try multiplayer on one computer, open the invite link in a second tab.

**Playing across devices on the same Wi-Fi?** Before creating the room, open the game using the host computer’s local IP address on both devices (for example, `http://192.168.1.20:3000`). Replace the example IP with the host’s address. A `localhost` link on a phone points to the phone itself.

Rooms live in server memory. A room disappears when the last player or spectator leaves, and restarting the server clears all rooms.

## Development

Run the tests from the repository root. The multiplayer tests start their own server.

```sh
npm test
```

| Location | What it covers |
| --- | --- |
| [client/](client/) | Board rendering, controls, bot turns, and the WebSocket client |
| [shared/chessEngine.js](shared/chessEngine.js) | Legal moves, game outcomes, move notation, and FEN conversion |
| [shared/chessAI.js](shared/chessAI.js) | Position evaluation and move search with alpha-beta pruning |
| [server/server.js](server/server.js) | Express routes, WebSocket rooms, server-side move validation, and game updates |
| [server/gameLogic.test.js](server/gameLogic.test.js) | Chess rules, move generation counts, and bot decisions |
| [server/server.test.js](server/server.test.js) | Room creation, joining, moves, draw offers, resignation, and rematches |

With the server running, open [`/health`](http://localhost:3000/health) to check the active room count. An idle server returns `{"ok":true,"rooms":0}`.
