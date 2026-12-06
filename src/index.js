import { DurableObject } from "cloudflare:workers";

const ADJECTIVES = ["Fit", "Strong", "Turbo", "Flex", "Iron", "Aero", "Power", "Swift", "Zen", "Prime"];
const ANIMALS = ["Tiger", "Wolf", "Bear", "Hawk", "Fox", "Panda", "Lion", "Eagle", "Puma", "Rhino"];
const COLORS = [0x38bdf8, 0xf97316, 0x10b981, 0xa855f7, 0xf43f5e, 0xeab308, 0x06b6d4, 0xec4899];

function randomAvatarName() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const ani = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
  const num = Math.floor(10 + Math.random() * 90);
  return `${adj}${ani}-${num}`;
}

export class GymRoom extends DurableObject {
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const player = {
      id: crypto.randomUUID().slice(0, 8),
      name: randomAvatarName(),
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      pos: [0, 1.68, 12.2],
      yaw: 0,
      pitch: 0,
      floor: 1
    };

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(player);

    const others = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === server) continue;
      const att = ws.deserializeAttachment();
      if (att) others.push(att);
    }

    server.send(JSON.stringify({ type: "welcome", self: player, players: others }));
    this.broadcast(JSON.stringify({ type: "join", player }), server);

    return new Response(null, { status: 101, webSocket: client });
  }

  broadcast(payload, excludeWs = null) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(payload);
      } catch {}
    }
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string") return;
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    if (data.type === "state" && Array.isArray(data.pos) && data.pos.length === 3) {
      const player = ws.deserializeAttachment();
      if (!player) return;

      player.pos = [
        Number(data.pos[0]) || 0,
        Number(data.pos[1]) || 1.68,
        Number(data.pos[2]) || 0
      ];
      player.yaw = Number(data.yaw) || 0;
      player.pitch = Number(data.pitch) || 0;
      player.floor = data.floor === 2 ? 2 : 1;
      ws.serializeAttachment(player);

      this.broadcast(
        JSON.stringify({
          type: "state",
          id: player.id,
          pos: player.pos,
          yaw: player.yaw,
          pitch: player.pitch,
          floor: player.floor
        }),
        ws
      );
    }
  }

  async webSocketClose(ws) {
    const player = ws.deserializeAttachment();
    if (player) {
      this.broadcast(JSON.stringify({ type: "leave", id: player.id }), ws);
    }
  }

  async webSocketError(ws) {
    const player = ws.deserializeAttachment();
    if (player) {
      this.broadcast(JSON.stringify({ type: "leave", id: player.id }), ws);
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      const roomName = (url.searchParams.get("room") || "main").slice(0, 32);
      const stub = env.GYM_ROOM.getByName(roomName);
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
