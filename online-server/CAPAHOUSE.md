# Capablanca-Crazyhouse online

The pinned engine is `ffish@0.7.10`. Its `capahouse` rules combine Capablanca on 10×8 with Crazyhouse capture and drop rules. See the [PyChess rule guide](https://www.pychess.org/variants/capahouse) and the [pinned Fairy-Stockfish source](https://github.com/fairy-stockfish/Fairy-Stockfish/blob/43b66c8abfebfcab893a3a4c349aa790d18df148/src/variant.cpp).

The server validates every move with the engine. The client must advertise both `boardFormat: "rect-v1"` and `extendedHandFormat: "hand-v1"` before creating, joining or resuming a Capahouse game. Figures in hand may include A (archbishop) and C (chancellor), never kings. A captured promoted figure reverts to a pawn. Regular Capablanca and Crazyhouse retain their previous protocol.

The WebSocket test exercises an actual archbishop capture, a reconnect and a drop from the authoritative hand. The Android touch view and PC browser replay the same sequence from the standard start.

Placement is not enabled online: its empty back ranks begin with both kings in hand, which requires a separate setup phase and correlated board/hand validation. The generic Capahouse hand must not accept kings.
