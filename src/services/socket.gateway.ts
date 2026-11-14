import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { Logger } from "@nestjs/common";
import { Server, Socket } from "socket.io";

import { SocketService } from "./socket.service";
import { RedisService } from "./redis.service";
import { GameService } from "./game.service";
import { SocialService } from "./social.service";
import { GameError, TeamColor } from "./game.types";

type Ack = { ok: true; [key: string]: unknown } | { ok: false; error: string };

@WebSocketGateway({
  cors: {
    origin: (process.env.CLIENT_URL || "http://localhost:3000,http://localhost:3001,http://localhost:5173")
      .split(",")
      .map((o) => o.trim()),
    credentials: true,
  },
})
export class SocketGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  private server: Server;

  private logger = new Logger("SocketGateway");

  constructor(
    private readonly socketService: SocketService,
    private readonly gameService: GameService,
    private readonly social: SocialService,
    private readonly redis: RedisService,
  ) {}

  async afterInit(server: Server) {
    this.gameService.bindServer(server);
    this.social.bindServer(server);
    // sessions of a previous run are gone with their sockets
    await this.redis.deleteByPattern("client:*");
    server.use(async (socket, next) => {
      try {
        socket.data.user = await this.socketService.authenticate(socket);
        next();
      } catch (e) {
        next(new Error("unauthorized"));
      }
    });
    this.logger.log("Server socket started");
  }

  async handleConnection(client: Socket): Promise<void> {
    this.logger.log(`Connected ${client.id} (user ${client.data.user?.id})`);
    const userId: number = client.data.user.id;
    try {
      await this.socketService.registerSession(client, this.server);
      await client.join(SocialService.userRoom(userId));
      client.emit("friends:online", {
        ids: await this.social.onlineFriendIds(userId),
      });
      await this.social.announcePresence(userId, true);
    } catch (e) {
      this.logger.error(`Connection setup failed: ${e?.message}`, e?.stack);
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    this.logger.log(`Disconnected: ${client.id}`);
    const wasCurrent = await this.socketService.unregisterSession(client);
    if (wasCurrent) {
      await this.social.announcePresence(client.data.user.id, false);
      if (client.data.code) {
        await this.gameService.markOffline(
          client.data.code,
          client.data.user.id,
        );
      }
    }
  }

  // ----------------------------------------------------------------- helpers

  private async run(fn: () => Promise<object | void>): Promise<Ack> {
    try {
      const data = (await fn()) ?? {};
      return { ok: true, ...data };
    } catch (e) {
      if (e instanceof GameError) {
        return { ok: false, error: e.code };
      }
      this.logger.error(`Handler failed: ${e?.message}`, e?.stack);
      return { ok: false, error: "SERVER_ERROR" };
    }
  }

  /** Room the socket is currently in; throws when it has not joined one. */
  private current(client: Socket) {
    const code: string | undefined = client.data.code;
    if (!code) {
      throw new GameError("NOT_IN_ROOM");
    }
    return { code, userId: client.data.user.id as number };
  }

  private async leaveCurrent(client: Socket) {
    const code: string | undefined = client.data.code;
    if (!code) {
      return;
    }
    client.data.code = undefined;
    await client.leave(GameService.socketRoom(code));
    await this.gameService.leave(code, client.data.user.id);
  }

  // ------------------------------------------------------------------ rooms

  @SubscribeMessage("room:join")
  handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code?: string; password?: string },
  ) {
    return this.run(async () => {
      const code = String(body?.code ?? "").trim().toUpperCase();
      if (!code) {
        throw new GameError("INVALID");
      }
      const user = client.data.user;
      if (client.data.code && client.data.code !== code) {
        await this.leaveCurrent(client);
      }
      const { isNew } = await this.gameService.join(
        user,
        code,
        body?.password,
      );
      client.data.code = code;
      await client.join(GameService.socketRoom(code));
      await this.gameService.announce(code, user.id, isNew);
      return { room: await this.gameService.getView(code, user.id) };
    });
  }

  @SubscribeMessage("rooms:watch")
  async handleRoomsWatch(@ConnectedSocket() client: Socket) {
    await client.join(GameService.ROOMS_WATCHERS);
    return { ok: true };
  }

  @SubscribeMessage("rooms:unwatch")
  async handleRoomsUnwatch(@ConnectedSocket() client: Socket) {
    await client.leave(GameService.ROOMS_WATCHERS);
    return { ok: true };
  }

  @SubscribeMessage("room:leave")
  handleLeave(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      await this.leaveCurrent(client);
    });
  }

  @SubscribeMessage("room:update-settings")
  handleUpdateSettings(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: Record<string, unknown>,
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.updateSettings(userId, code, body);
    });
  }

  @SubscribeMessage("room:cancel-pending-settings")
  handleCancelPendingSettings(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.cancelPendingSettings(userId, code);
    });
  }

  // ------------------------------------------------------------------ teams

  @SubscribeMessage("team:join")
  handleTeamJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { team: TeamColor; role: "leader" | "player" },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.joinTeam(userId, code, body?.team, body?.role);
    });
  }

  @SubscribeMessage("team:leave")
  handleTeamLeave(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.leaveTeam(userId, code);
    });
  }

  // ------------------------------------------------------------------- game

  @SubscribeMessage("game:start")
  handleStart(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.start(userId, code);
    });
  }

  @SubscribeMessage("game:restart")
  handleRestart(
    @ConnectedSocket() client: Socket,
    @MessageBody() body?: { start?: boolean },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.restart(userId, code, !!body?.start);
    });
  }

  @SubscribeMessage("clue:send")
  handleClue(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { text: string; count: number; type?: string; bet?: boolean },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.sendClue(
        userId,
        code,
        body?.text,
        body?.count,
        body?.type,
        body?.bet,
      );
    });
  }

  @SubscribeMessage("card:open")
  handleCardOpen(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { id: number },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.openCard(userId, code, Number(body?.id));
    });
  }

  @SubscribeMessage("intercept:try")
  handleIntercept(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { cardId: number },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.tryIntercept(userId, code, Number(body?.cardId));
    });
  }

  @SubscribeMessage("emote:send")
  handleEmote(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { emote: string },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.sendEmote(userId, code, body?.emote);
    });
  }

  @SubscribeMessage("turn:end")
  handleTurnEnd(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.endTurn(userId, code);
    });
  }

  // ----------------------------------------------------------------- invites

  @SubscribeMessage("invite:send")
  handleInvite(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: number },
  ) {
    return this.run(async () => {
      if (client.data.user.guest) {
        throw new GameError("GUEST_FORBIDDEN");
      }
      const { code, userId } = this.current(client);
      const targetId = Number(body?.userId);
      const closeRoom = await this.gameService.assertCanInvite(
        code,
        userId,
        targetId,
      );
      await this.social.invite(client.data.user, code, targetId, closeRoom);
    });
  }

  @SubscribeMessage("invite:decline")
  handleInviteDecline(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code: string },
  ) {
    return this.run(async () => {
      await this.social.declineInvite(
        client.data.user.id,
        String(body?.code ?? "").toUpperCase(),
      );
    });
  }

  // ------------------------------------------------------ pause, ready, seats

  @SubscribeMessage("game:pause")
  handlePause(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.pause(userId, code);
    });
  }

  @SubscribeMessage("game:resume")
  handleResume(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.resume(userId, code);
    });
  }

  @SubscribeMessage("player:ready")
  handleReady(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { ready: boolean },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.setReady(userId, code, !!body?.ready);
    });
  }

  @SubscribeMessage("seat:request")
  handleSeatRequest(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { team?: TeamColor | null },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.requestSeat(userId, code, body?.team);
    });
  }

  @SubscribeMessage("seat:cancel")
  handleSeatCancel(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.cancelSeatRequest(userId, code);
    });
  }

  @SubscribeMessage("seat:resolve")
  handleSeatResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: number; accept: boolean },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.resolveSeatRequest(
        userId,
        code,
        Number(body?.userId),
        !!body?.accept,
      );
    });
  }

  @SubscribeMessage("seat:assign")
  handleSeatAssign(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      userId: number;
      team: TeamColor | null;
      role: "leader" | "player" | null;
    },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.assignSeat(
        userId,
        code,
        Number(body?.userId),
        body?.team ?? null,
        body?.role ?? null,
      );
    });
  }

  @SubscribeMessage("player:kick")
  handleKick(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: number; ban?: boolean },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.kick(
        userId,
        code,
        Number(body?.userId),
        !!body?.ban,
      );
    });
  }

  @SubscribeMessage("teams:swap")
  handleTeamsSwap(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.swapTeams(userId, code);
    });
  }

  @SubscribeMessage("host:transfer")
  handleHostTransfer(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: number },
  ) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.transferHost(userId, code, Number(body?.userId));
    });
  }

  @SubscribeMessage("game:end")
  handleGameEnd(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.forceEnd(userId, code);
    });
  }

  @SubscribeMessage("teams:shuffle")
  handleTeamsShuffle(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const { code, userId } = this.current(client);
      await this.gameService.shuffleTeams(userId, code);
    });
  }

  // ------------------------------------------------------- friends and rooms

  /** Where each friend is (room code, phase) and the room I sit in myself. */
  @SubscribeMessage("friends:activity")
  handleFriendsActivity(@ConnectedSocket() client: Socket) {
    return this.run(async () => {
      const me = client.data.user.id as number;
      const friendIds = await this.social.friendIds(me);
      return {
        activity: await this.gameService.friendsActivity(friendIds),
        myRoom: client.data.code ?? (await this.gameService.currentRoomOf(me)),
      };
    });
  }

  /** Invites a friend into the room I am in, from anywhere (e.g. the profile). */
  @SubscribeMessage("friend:invite")
  handleFriendInvite(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: number },
  ) {
    return this.run(async () => {
      if (client.data.user.guest) {
        throw new GameError("GUEST_FORBIDDEN");
      }
      const me = client.data.user.id as number;
      const code =
        client.data.code ?? (await this.gameService.currentRoomOf(me));
      if (!code) {
        throw new GameError("NOT_IN_ROOM");
      }
      const targetId = Number(body?.userId);
      const closeRoom = await this.gameService.assertCanInvite(
        code,
        me,
        targetId,
      );
      await this.social.invite(client.data.user, code, targetId, closeRoom);
    });
  }
}
