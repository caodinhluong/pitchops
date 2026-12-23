import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/live',
})
export class MatchGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly socketRooms = new Map<string, Set<string>>();
  private readonly roomCounts = new Map<string, number>();

  private async emitPresence(tournamentId: string) {
    const room = `tournament:${tournamentId}`;
    let count = this.roomCounts.get(room) ?? 0;
    if (this.server) {
      try {
        const sockets = await this.server.in(room).fetchSockets();
        count = sockets.length;
        this.roomCounts.set(room, count);
      } catch {
        // Fallback to local tracked count
      }
      this.server.to(room).emit('presence:updated', {
        tournamentId,
        spectators: count,
      });
    }
  }

  getSpectatorCount(tournamentId: string): number {
    return this.roomCounts.get(`tournament:${tournamentId}`) ?? 0;
  }

  @SubscribeMessage('tournament:join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { tournamentId?: string },
  ) {
    if (!payload?.tournamentId) return { joined: false };
    const room = `tournament:${payload.tournamentId}`;
    await client.join(room);
    const set = this.socketRooms.get(client.id) ?? new Set<string>();
    set.add(payload.tournamentId);
    this.socketRooms.set(client.id, set);
    await this.emitPresence(payload.tournamentId);
    return { joined: true, room, spectators: this.getSpectatorCount(payload.tournamentId) };
  }

  @SubscribeMessage('tournament:leave')
  async handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { tournamentId?: string },
  ) {
    if (!payload?.tournamentId) return { left: false };
    const room = `tournament:${payload.tournamentId}`;
    await client.leave(room);
    this.socketRooms.get(client.id)?.delete(payload.tournamentId);
    await this.emitPresence(payload.tournamentId);
    return { left: true, room };
  }

  async handleDisconnect(client: Socket) {
    const joined = this.socketRooms.get(client.id);
    this.socketRooms.delete(client.id);
    if (!joined) return;
    for (const tid of joined) {
      await this.emitPresence(tid);
    }
  }

  broadcastTournamentUpdate(
    tournamentId: string,
    event:
      | 'match:updated'
      | 'standings:updated'
      | 'bracket:updated'
      | 'schedule:updated'
      | 'presence:updated',
    payload: unknown,
  ) {
    if (!this.server) return;
    this.server.to(`tournament:${tournamentId}`).emit(event, payload);
  }
}
