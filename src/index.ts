import { WebSocketServer, WebSocket } from 'ws';
import { RoomServiceClient } from 'livekit-server-sdk';
import { WerewolfEngine } from './domain/werewolf/engine';

const PORT = Number(process.env.PORT) || 8080;
const wss = new WebSocketServer({ port: PORT });

const livekitHttpUrl = process.env.LIVEKIT_HTTP_URL || 'http://localhost:7880';
const livekitWsUrl = process.env.LIVEKIT_WS_URL || 'ws://localhost:7880';
const apiKey = process.env.LIVEKIT_API_KEY || 'devkey';
const apiSecret = process.env.LIVEKIT_API_SECRET || 'secret';

const livekitSvc = new RoomServiceClient(livekitHttpUrl, apiKey, apiSecret);
const roomName = 'AB12CD';

const engine = new WerewolfEngine();
const clients = new Map<string, WebSocket>();

function broadcast(op: string, d: unknown) {
  const payload = JSON.stringify({ v: 1, op, room: roomName, ts: Date.now(), d });
  for (const ws of clients.values()) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

engine.on('phase', ({ phase, endsAt, round }) => {
  if (phase === 'NIGHT') {
    broadcast('mw.phase', { phase, endsAt, round });
  }
  if (phase === 'DISCUSSION') {
    broadcast('mw.phase', { phase, endsAt, round });
  }
});

engine.on('deaths', d => broadcast('ww.deaths', d));
engine.on('vote.tally', d => broadcast('ww.vote.tally', d));
engine.on('ended', d => broadcast('mw.ended', d));
engine.on('role', ({ userId, role }) => {
  const ws = clients.get(userId);
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ v: 1, op: 'mw.your_role', d: { role } }));
  }
});

wss.on('connection', (ws) => {
  const userId = 'u_' + Math.floor(Math.random() * 10000);
  clients.set(userId, ws);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.op === 'room.join') {
        engine.addPlayer(userId);
        ws.send(JSON.stringify({ op: 'room.state', d: engine.snapshotFor(userId) }));
      } else if (msg.op === 'room.start') {
        engine.start({ WEREWOLF: 1, SEER: 1, PROTECTOR: 1 });
      } else if (msg.op === 'mw.night.action') {
        engine.nightAction(userId, msg.d7.target);
      } else if (msg.op === 'mw.vote') {
        engine.vote(userId, msg.d7.target);
      }
    } catch (err: any) {
      ws.send(JSON.stringify({ op: 'error', d: { code: err.message } }));
    }
  });

  ws.on('close', () => clients.delete(userId));
});

console.log(`PlayRoom Server running on port ${PORT}`);
