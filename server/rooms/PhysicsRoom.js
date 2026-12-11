import { Room } from "colyseus";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateCode() {
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export class PhysicsRoom extends Room {
  static codeToRoomId = new Map();

  static lookupRoomId(code) {
    return PhysicsRoom.codeToRoomId.get(code) ?? null;
  }

  onCreate(options = {}) {
    this.maxClients = 4;
    let code = generateCode();
    while (PhysicsRoom.codeToRoomId.has(code)) {
      code = generateCode();
    }
    this.roomCode = code;
    PhysicsRoom.codeToRoomId.set(code, this.roomId);

    this.tetherSeq = 1;
    this.matchStartCount = 0;
    this.setState({
      roomCode: code,
      mode: options.mode === "TETHER_WARS" ? "TETHER_WARS" : "COOP_CHAOS",
      arenaId: typeof options.arenaId === "string" ? options.arenaId : "scrapyard",
      status: "lobby",
      hostId: "",
      maxPlayers: 4,
      seed: Math.floor(Math.random() * 1_000_000),
      players: {},
      tethers: [],
    });

    this.setMetadata({ roomCode: code, mode: this.state.mode, arenaId: this.state.arenaId });

    this.onMessage("room:sync", () => {
      this.broadcastState();
    });

    this.onMessage("lobby:config", (client, data) => {
      if (client.sessionId !== this.state.hostId || this.state.status !== "lobby") return;
      if (data?.mode === "COOP_CHAOS" || data?.mode === "TETHER_WARS") {
        this.state.mode = data.mode;
      }
      if (typeof data?.arenaId === "string" && data.arenaId.length > 0) {
        this.state.arenaId = data.arenaId;
      }
      this.setMetadata({ roomCode: this.roomCode, mode: this.state.mode, arenaId: this.state.arenaId });
      this.broadcastState();
    });

    this.onMessage("player:ready", (client, data) => {
      const p = this.state.players[client.sessionId];
      if (!p) return;
      p.ready = typeof data?.ready === "boolean" ? data.ready : !p.ready;
      this.broadcastState();
    });

    this.onMessage("player:profile", (client, data) => {
      const p = this.state.players[client.sessionId];
      if (!p) return;
      if (typeof data?.name === "string" && data.name.trim()) {
        p.name = data.name.trim().slice(0, 18);
      }
      if (typeof data?.skinId === "string") {
        p.skinId = data.skinId;
      }
      this.broadcastState();
    });

    this.onMessage("match:start", (client) => {
      if (client.sessionId !== this.state.hostId) return;
      this.state.status = "playing";
      this.state.seed = Math.floor(Math.random() * 1_000_000);
      this.state.tethers = [];
      const allPlayers = Object.values(this.state.players);
      this.matchStartCount = allPlayers.length;
      for (const p of allPlayers) {
        p.hp = 100;
        p.alive = true;
        p.spectator = false;
        p.score = 0;
        p.eliminations = 0;
        p.placement = 0;
      }
      this.broadcast("match:started", {
        mode: this.state.mode,
        arenaId: this.state.arenaId,
        seed: this.state.seed,
        players: this.state.players,
      });
      this.broadcastState();
    });

    this.onMessage("match:rematch", (client) => {
      if (client.sessionId !== this.state.hostId) return;
      this.state.status = "lobby";
      this.state.tethers = [];
      for (const p of Object.values(this.state.players)) {
        p.ready = false;
        p.hp = 100;
        p.alive = true;
        p.spectator = false;
        p.placement = 0;
      }
      this.broadcast("match:lobby", {});
      this.broadcastState();
    });

    this.onMessage("player:state", (client, data) => {
      const p = this.state.players[client.sessionId];
      if (!p || !data || p.spectator) return;
      if (!p.alive) return;
      p.x = Number(data.x) || 0;
      p.y = Number(data.y) || 0;
      p.z = Number(data.z) || 0;
      p.vx = Number(data.vx) || 0;
      p.vz = Number(data.vz) || 0;
      p.facingAngle = Number(data.facingAngle) || 0;
      if (typeof data.hp === "number") p.hp = Math.max(0, data.hp);
      if (typeof data.score === "number") p.score = data.score;
      const becameDead = data.alive === false || p.hp <= 0;
      if (becameDead && p.alive) {
        const aliveBefore = Object.values(this.state.players).filter((x) => x.alive && !x.spectator).length;
        p.alive = false;
        p.hp = 0;
        p.placement = aliveBefore;
        this.state.tethers = this.state.tethers.filter((t) => t.ownerId !== client.sessionId);
        this.broadcastState();
        this.checkTetherWarsWinner();
        return;
      }
      this.broadcast("player:sync", { sessionId: client.sessionId, ...p }, { except: client });
    });

    this.onMessage("tether:request", (client, data) => {
      if (this.state.status !== "playing" || !data) return;
      const ownerTethers = this.state.tethers.filter((t) => t.ownerId === client.sessionId);
      const limit = this.state.mode === "TETHER_WARS" ? 3 : 6;
      if (ownerTethers.length >= limit) return;
      const tether = {
        id: this.tetherSeq++,
        ownerId: client.sessionId,
        sourceKey: String(data.sourceKey || ""),
        targetKey: String(data.targetKey || ""),
        typeId: String(data.typeId || "standard"),
        restLength: Number(data.restLength) || 4,
      };
      this.state.tethers.push(tether);
      this.broadcast("tether:created", tether);
    });

    this.onMessage("tether:remove", (client, data) => {
      if (!data) return;
      const idx = this.state.tethers.findIndex(
        (t) => t.id === data.id && (t.ownerId === client.sessionId || client.sessionId === this.state.hostId)
      );
      if (idx !== -1) {
        const [removed] = this.state.tethers.splice(idx, 1);
        this.broadcast("tether:broken", { id: removed.id });
      }
    });

    this.onMessage("world:snapshot", (client, data) => {
      if (client.sessionId !== this.state.hostId || this.state.status !== "playing") return;
      this.broadcast("world:snapshot", data, { except: client });
    });

    this.onMessage("fx:event", (client, data) => {
      if (this.state.status !== "playing") return;
      this.broadcast("fx:event", { from: client.sessionId, ...data }, { except: client });
    });

    this.onMessage("voice:signal", (client, data) => {
      if (!data || typeof data.to !== "string") return;
      const target = this.clients.find((c) => c.sessionId === data.to);
      if (!target) return;
      target.send("voice:signal", {
        from: client.sessionId,
        type: data.type,
        sdp: data.sdp,
        candidate: data.candidate,
      });
    });

    this.onMessage("voice:state", (client, data) => {
      const p = this.state.players[client.sessionId];
      if (!p) return;
      p.micEnabled = Boolean(data?.micEnabled);
      this.broadcastState();
    });
  }

  checkTetherWarsWinner() {
    if (this.state.mode !== "TETHER_WARS" || this.state.status !== "playing") return;
    const allPlayers = Object.values(this.state.players);
    const alivePlayers = allPlayers.filter((p) => p.alive && !p.spectator);
    if (this.matchStartCount >= 2 && alivePlayers.length <= 1) {
      this.state.status = "ended";
      const winner = alivePlayers[0] ?? null;
      if (winner) winner.placement = 1;
      const scorecard = [...allPlayers]
        .filter((p) => !p.spectator || p.placement > 0)
        .sort((a, b) => {
          if (a.sessionId === winner?.sessionId) return -1;
          if (b.sessionId === winner?.sessionId) return 1;
          const pa = a.placement || 99;
          const pb = b.placement || 99;
          if (pa !== pb) return pa - pb;
          return b.score - a.score;
        })
        .map((p) => ({
          sessionId: p.sessionId,
          name: p.name,
          skinId: p.skinId,
          slot: p.slot,
          alive: p.alive,
          hp: p.hp,
          score: p.score,
          eliminations: p.eliminations,
          isWinner: p.sessionId === winner?.sessionId,
        }));
      this.broadcast("match:ended", {
        mode: this.state.mode,
        winnerId: winner?.sessionId ?? null,
        scorecard,
      });
      this.broadcastState();
    }
  }

  broadcastState() {
    this.broadcast("room:state", {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
      mode: this.state.mode,
      arenaId: this.state.arenaId,
      status: this.state.status,
      hostId: this.state.hostId,
      maxPlayers: this.state.maxPlayers,
      players: this.state.players,
    });
  }

  onJoin(client, options = {}) {
    const usedSlots = new Set(Object.values(this.state.players).map((p) => p.slot));
    let slot = 0;
    while (usedSlots.has(slot) && slot < 4) slot++;

    const isFirst = Object.keys(this.state.players).length === 0;
    if (isFirst || !this.state.hostId) {
      this.state.hostId = client.sessionId;
    }

    const spawns = [
      { x: -6, z: 10 },
      { x: 6, z: 10 },
      { x: -6, z: -10 },
      { x: 6, z: -10 },
    ];
    const sp = spawns[slot % spawns.length];

    const joiningMidMatch = this.state.mode === "TETHER_WARS" && this.state.status !== "lobby";

    this.state.players[client.sessionId] = {
      sessionId: client.sessionId,
      name:
        typeof options.name === "string" && options.name.trim()
          ? options.name.trim().slice(0, 18)
          : `Bot ${slot + 1}`,
      skinId: typeof options.skinId === "string" ? options.skinId : "inventor",
      slot,
      ready: false,
      isHost: client.sessionId === this.state.hostId,
      micEnabled: false,
      spectator: joiningMidMatch,
      placement: 0,
      x: sp.x,
      y: 1.5,
      z: sp.z,
      vx: 0,
      vz: 0,
      facingAngle: 0,
      hp: joiningMidMatch ? 0 : 100,
      alive: !joiningMidMatch,
      score: 0,
      eliminations: 0,
    };

    this.broadcastState();
    if (joiningMidMatch && this.state.status === "playing") {
      client.send("match:started", {
        mode: this.state.mode,
        arenaId: this.state.arenaId,
        seed: this.state.seed,
        players: this.state.players,
      });
    }
  }

  onLeave(client) {
    delete this.state.players[client.sessionId];
    this.state.tethers = this.state.tethers.filter((t) => t.ownerId !== client.sessionId);

    const remaining = Object.keys(this.state.players);
    if (remaining.length > 0 && this.state.hostId === client.sessionId) {
      this.state.hostId = remaining[0];
      for (const id of remaining) {
        this.state.players[id].isHost = id === this.state.hostId;
      }
    }
    this.broadcastState();
    this.checkTetherWarsWinner();
  }

  onDispose() {
    PhysicsRoom.codeToRoomId.delete(this.roomCode);
  }
}
