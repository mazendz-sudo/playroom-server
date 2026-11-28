import { WebSocketServer, WebSocket } from 'ws';
import { RoomServiceClient } from 'livekit-server-sdk';
import { WerewolfEngine } from './domain/werewolf/engine';
import { RoomManager, Player } from './RoomManager';

const PORT = Number(process.env.PORT) || 8080;
const wss = new WebSocketServer({ port: PORT });
const roomManager = new RoomManager();

const livekitHostUrl = process.env.LIVEKIT_HOST_URL || 'http://localhost:7880';
const livekitWsUrl = process.env.LIVEKIT_LIVE_URL || 'ws://localhost:7880';
const apiKey = process.env.LIVEKIT_API_KEY || 'devkey';
const apiSecret = process.env.LIVEKIT_API_SECRET || 'secret';

const livekitSvc = new RoomServiceClient(livekitHostUrl, apiKey, apiSecret);
const roomName = 'AB12CD';

const engine = new WerewolfEngine();
const clients = new Map<string, WebSocket>();

function broadcast(op: string, data: unknown) {
  const payload = JSON.stringify({ v: 1, op, room: roomName, ts: Date.now(), d: data });
  for (const ws of clients.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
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

engine.on('deaths', d => broadcast('mw.deaths', d));
engine.on('vote.tally', d => broadcast('mw.vote.tally', d));
engine.on('ended', d => broadcast('mw.ended', d));
engine.on('role', ({ userId, role }) => {
  const ws = clients.get(userId);
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ v: 1, op: 'mw.your_role', d: { role } }));
  }
});

wss.on('connection', (ws) => {
  const userId = `u_${Math.floor(Math.random() * 100000)}`;
  const playerName = `Player_${userId.substring(4)}`;
  
  const currentPlayer: Player = {
    id: userId,
    name: playerName,
    socket: ws
  };

  clients.set(userId, ws);

  // Send initial connection confirmation
  ws.send(JSON.stringify({ v: 1, op: 'connection.established', d: { userId, name: playerName } }));
  
  // Send current public rooms list
  ws.send(JSON.stringify({ v: 1, op: 'room.list', d: { rooms: roomManager.getPublicRooms() } }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (!msg.op) return;

      if (msg.op === 'player.setName') {
        const name = String(msg.d?.name || '').trim();
        if (name) {
          currentPlayer.name = name;
          ws.send(JSON.stringify({ v: 1, op: 'player.nameUpdated', d: { name } }));
        }
      } 
      else if (msg.op === 'room.create') {
        const config = msg.d;
        if (!config || !config.name) {
          ws.send(JSON.stringify({ v: 1, op: 'error', d: { message: 'Invalid room configuration.' } }));
          return;
        }
        const createdRoom = roomManager.createRoom(currentPlayer, {
          name: config.name,
          hostName: currentPlayer.name,
          privacy: config.privacy || 'public',
          maxPlayers: config.maxPlayers || 8
        });
        ws.send(JSON.stringify({ v: 1, op: 'room.created', d: { room: createdRoom } }));
      }
      else if (msg.op === 'room.join') {
        const roomId = msg.d?.roomId;
        if (!roomId) return;
        const result = roomManager.joinRoom(currentPlayer, roomId);
        if (!result.success) {
          ws.send(JSON.stringify({ v: 1, op: 'error', d: { message: result.message } }));
        }
      }
      else if (msg.op === 'room.leave') {
        roomManager.leaveCurrentRoom(currentPlayer.id);
        ws.send(JSON.stringify({ v: 1, op: 'room.left' }));
      }
      else if (msg.op === 'game.action') {
        if (msg.d?.action === 'vote.state') engine.snapshot(userId);
        else if (msg.msg === 'mw.shoot') engine.shoot(userId, msg.d?.target, msg.d?.protector);
        else if (msg.msg === 'mw.night.action') engine.nightAction(userId, msg.d?.target, msg.d?.target2);
        else if (msg.msg === 'mw.vote') engine.vote(userId, msg.d?.target);
        else if (msg.msg === 'mw.startGame') engine.start(msg.d?.target);
      }
    } catch (err) {
      ws.send(JSON.stringify({ v: 1, op: 'error', d: { code: (err as any).message } }));
    }
  });

  ws.on('close', () => {
    clients.delete(userId);
    roomManager.leaveCurrentRoom(userId);
  });
});

console.log(`PlayRoom Server running on port ${PORT}`);
