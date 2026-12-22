import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/live',
})
export class MatchGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('tournament:join')
  handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { tournamentId?: string },
  ) {
    if (!payload?.tournamentId) return { joined: false };
    const room = `tournament:${payload.tournamentId}`;
    void client.join(room);
    return { joined: true, room };
  }

  @SubscribeMessage('tournament:leave')
  handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { tournamentId?: string },
  ) {
    if (!payload?.tournamentId) return { left: false };
    const room = `tournament:${payload.tournamentId}`;
    void client.leave(room);
    return { left: true, room };
  }

  broadcastTournamentUpdate(
    tournamentId: string,
    event: 'match:updated' | 'standings:updated' | 'bracket:updated',
    payload: unknown,
  ) {
    if (!this.server) return;
    this.server.to(`tournament:${tournamentId}`).emit(event, payload);
  }
}
