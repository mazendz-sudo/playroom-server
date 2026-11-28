import { WebSocket } from 'ws';

export interface Player {
  id: string;
  name: string;
  socket: WebSocket;
}

export type RoomPrivacy = 'public' | 'friends' | 'private';

export interface RoomConfig {
  name: string;
  hostName: string;
  privacy: RoomPrivacy;
  maxPlayers?: number;
}

export interface Room {
  id: string;
  name: string;
  hostId: string;
  hostName: string;
  privacy: RoomPrivacy;
  maxPlayers: number;
  players: Player[];
  status: 'waiting' | 'in-game';
}

export class RoomManager {
  private rooms: Map<string, Room> = new Map();
  private playerRoomMap: Map<string, string> = new Map();

  private generateRoomId(): string {
    return Math.random().toString(36).substring(2, 9).toUpperCase();
  }

  public createRoom(host: Player, config: RoomConfig): Room {
    // Prevent a player from hosting multiple rooms
    this.leaveCurrentRoom(host.id);

    const roomId = config.privacy === 'private' ? this.generateRoomId() : config.name.toLowerCase().replace(/\s+/g, '-');
    
    // Ensure unique ID for public/custom named rooms
    let finalRoomId = roomId;
    let counter = 1;
    while (this.rooms.has(finalRoomId)) {
        finalRoomId = `${roomId}-${counter}`;
        counter++;
    }

    const newRoom: Room = {
      id: finalRoomId,
      name: config.name,
      hostId: host.id,
      hostName: config.hostName,
      privacy: config.privacy,
      maxPlayers: config.maxPlayers || 8,
      players: [host],
      status: 'waiting',
    };

    this.rooms.set(finalRoomId, newRoom);
    this.playerRoomMap.set(host.id, finalRoomId);
    
    this.broadcastRoomList();
    return newRoom;
  }

  public joinRoom(player: Player, roomId: string): { success: boolean; message?: string; room?: Room } {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { success: false, message: 'Room not found.' };
    }

    if (room.status !== 'waiting') {
      return { success: false, message: 'Game already in progress.' };
    }

    if (room.players.length >= room.maxPlayers) {
      return { success: false, message: 'Room is full.' };
    }

    this.leaveCurrentRoom(player.id);

    room.players.push(player);
    this.playerRoomMap.set(player.id, roomId);

    this.notifyRoomMembers(room, {
      op: 'player.joined',
      player: { id: player.id, name: player.name }
    });

    this.broadcastRoomList();
    return { success: true, room };
  }

  public leaveCurrentRoom(playerId: string): void {
    const roomId = this.playerRoomMap.get(playerId);
    if (!roomId) return;

    const room = this.rooms.get(roomId);
    if (!room) {
      this.playerRoomMap.delete(playerId);
      return;
    }

    room.players = room.players.filter(p => p.id !== playerId);
    this.playerRoomMap.delete(playerId);

    if (room.players.length === 0) {
      this.rooms.delete(roomId);
    } else if (room.hostId === playerId) {
      // Transfer host to the next player
      room.hostId = room.players[0].id;
      room.hostName = room.players[0].name;
    }

    this.notifyRoomMembers(room, {
      op: 'player.left',
      playerId: playerId
    });

    this.broadcastRoomList();
  }

  public getPublicRooms(): Omit<Room, 'players'>[] {
    const publicList: Omit<Room, 'players'>[] = [];
    this.rooms.forEach(room => {
      if (room.privacy === 'public') {
        const { players, ...roomData } = room;
        publicList.push(roomData);
      }
    });
    return publicList;
  }

  public broadcastRoomList(): void {
    const publicRooms = this.getPublicRooms();
    const payload = JSON.stringify({
      op: 'room.list',
      rooms: publicRooms
    });

    this.rooms.forEach(room => {
        room.players.forEach(player => {
            if (player.socket.readyState === WebSocket.OPEN) {
                player.socket.send(payload);
            }
        });
    });
  }

  private notifyRoomMembers(room: Room, data: any): void {
    const message = JSON.stringify(data);
    room.players.forEach(player => {
      if (player.socket.readyState === WebSocket.OPEN) {
        player.socket.send(message);
      }
    });
  }
}
