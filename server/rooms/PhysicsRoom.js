import { Room } from "colyseus";
import { MATCH_STATES, MatchLifecycleManager, PLAYER_STATUS } from "../MatchLifecycleManager.js";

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
    const initialMode = options.mode === "TETHER_WARS" ? "TETHER_WARS" : "COOP_CHAOS";
    this.lifecycle = new MatchLifecycleManager(initialMode);

    this.setState({
      roomCode: code,
      mode: initialMode,
      arenaId: typeof options.arenaId === "string" ? options.arenaId : "scrapyard",
      status: "lobby",
      hostId: "",
      maxPlayers: 4,
      seed: Math.floor(Math.random() * 1_000_000),
      players: {},
      tethers: [],
    });

    this.setMetadata({ roomCode: code, mode: this.state.mode, arenaId: this.state.arenaId });

    this.setSimulationInterval(() => {
      this.lifecycle.stepTick();
    }, 50);

    this.onMessage("room:sync", () => {
      this.broadcastState();
    });

    this.onMessage("lobby:config", (client, data) => {
      if (client.sessionId !== this.state.hostId || this.state.status !== "lobby") return;
      if (data?.mode === "COOP_CHAOS" || data?.mode === "TETHER_WARS") {
        this.state.mode = data.mode;
        this.lifecycle.setMode(data.mode);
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
      const lp = this.lifecycle.players.get(this.getPlayerKey(client));
      if (lp) lp.ready = p.ready;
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
      const lp = this.lifecycle.players.get(this.getPlayerKey(client));
      if (lp) {
        lp.username = p.name;
        lp.skinId = p.skinId;
      }
      this.broadcastState();
    });

    this.onMessage("match:start", (client) => {
      if (client.sessionId !== this.state.hostId) return;
      this.state.status = "playing";
      this.state.seed = Math.floor(Math.random() * 1_000_000);
      this.state.tethers = [];
      this.lifecycle.startMatch();

      for (const p of Object.values(this.state.players)) {
        p.hp = 100;
        p.alive = true;
        p.spectator = false;
        p.score = 0;
        p.eliminations = 0;
        p.placement = 0;
        p.status = PLAYER_STATUS.ALIVE;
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
      this.lifecycle.returnToLobby();

      // Remove disconnected players from room state when returning to lobby
      for (const [sid, p] of Object.entries(this.state.players)) {
        if (p.status === PLAYER_STATUS.DISCONNECTED) {
          delete this.state.players[sid];
          continue;
        }
        p.ready = false;
        p.hp = 100;
        p.alive = true;
        p.spectator = false;
        p.placement = 0;
        p.status = PLAYER_STATUS.ALIVE;
      }
      this.broadcast("match:lobby", {});
      this.broadcastState();
    });

    this.onMessage("player:state", (client, data) => {
      const p = this.state.players[client.sessionId];
      const key = this.getPlayerKey(client);
      if (!p || !data || !this.lifecycle.canPlayerAct(key)) return;

      p.x = Number(data.x) || 0;
      p.y = Number(data.y) || 0;
      p.z = Number(data.z) || 0;
      p.vx = Number(data.vx) || 0;
      p.vz = Number(data.vz) || 0;
      p.facingAngle = Number(data.facingAngle) || 0;
      if (typeof data.hp === "number") p.hp = Math.max(0, data.hp);
      if (typeof data.score === "number") p.score = data.score;

      const lp = this.lifecycle.players.get(key);
      if (lp) {
        lp.x = p.x;
        lp.y = p.y;
        lp.z = p.z;
        lp.vx = p.vx;
        lp.vz = p.vz;
        lp.facingAngle = p.facingAngle;
        lp.hp = p.hp;
        lp.score = p.score;
      }

      const becameDead = data.alive === false || p.hp <= 0;
      if (becameDead) {
        const killerKey = typeof data.killerId === "string" ? data.killerId : null;
        const result = this.lifecycle.eliminatePlayer(key, killerKey);
        if (result) {
          p.alive = false;
          p.hp = 0;
          p.spectator = true;
          p.status = PLAYER_STATUS.SPECTATING;
          p.placement = result.eliminated.placement ?? 0;
          this.state.tethers = this.state.tethers.filter((t) => t.ownerId !== client.sessionId);
          this.broadcast("player:sync", { sessionId: client.sessionId, ...p }, { except: client });
          this.broadcastState();
          if (result.victory) {
            this.broadcastVictory(result.victory);
          }
        }
        return;
      }

      this.broadcast("player:sync", { sessionId: client.sessionId, ...p }, { except: client });
    });

    this.onMessage("tether:request", (client, data) => {
      const key = this.getPlayerKey(client);
      if (!this.lifecycle.canPlayerAct(key) || !data) return;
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
      const key = this.getPlayerKey(client);
      if (!this.lifecycle.canPlayerAct(key) && client.sessionId !== this.state.hostId) return;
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
      const key = this.getPlayerKey(client);
      if (!this.lifecycle.canPlayerAct(key)) return;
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

  getPlayerKey(client) {
    return client.userData?.playerId || client.sessionId;
  }

  broadcastVictory(payload) {
    this.state.status = "ended";
    this.broadcast("match:victory", payload);
    this.broadcast("match:ended", payload);
    this.broadcastState();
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
    const playerId =
      typeof options.playerId === "string" && options.playerId.trim()
        ? options.playerId.trim()
        : client.sessionId;
    client.userData = { playerId };

    // Remove stale session entry if same playerId reconnected with a new sessionId
    for (const [oldSid, oldP] of Object.entries(this.state.players)) {
      if (oldP.playerId === playerId && oldSid !== client.sessionId) {
        delete this.state.players[oldSid];
      }
    }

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
    const name =
      typeof options.name === "string" && options.name.trim()
        ? options.name.trim().slice(0, 18)
        : `Bot ${slot + 1}`;
    const skinId = typeof options.skinId === "string" ? options.skinId : "inventor";

    const lp = this.lifecycle.addOrRestorePlayer(
      playerId,
      client.sessionId,
      name,
      skinId,
      slot,
      sp
    );
    lp.isHost = client.sessionId === this.state.hostId;

    this.state.players[client.sessionId] = {
      sessionId: client.sessionId,
      playerId,
      name: lp.username,
      skinId: lp.skinId,
      slot: lp.slot,
      ready: lp.ready,
      isHost: lp.isHost,
      micEnabled: false,
      spectator: lp.isSpectating,
      status: lp.status,
      placement: lp.placement ?? 0,
      x: lp.x,
      y: lp.y,
      z: lp.z,
      vx: 0,
      vz: 0,
      facingAngle: 0,
      hp: lp.hp,
      alive: lp.isAlive,
      score: lp.score,
      eliminations: lp.eliminations,
    };

    this.broadcastState();

    if (this.lifecycle.status === MATCH_STATES.ACTIVE && lp.isSpectating) {
      client.send("match:started", {
        mode: this.state.mode,
        arenaId: this.state.arenaId,
        seed: this.state.seed,
        players: this.state.players,
      });
    } else if (this.lifecycle.status === MATCH_STATES.COMPLETED && this.lifecycle.victoryPayload) {
      client.send("match:victory", this.lifecycle.victoryPayload);
      client.send("match:ended", this.lifecycle.victoryPayload);
    }
  }

  onLeave(client) {
    const key = this.getPlayerKey(client);
    const victory = this.lifecycle.handleDisconnect(key);

    if (this.state.status === "lobby") {
      delete this.state.players[client.sessionId];
    } else if (this.state.players[client.sessionId]) {
      const p = this.state.players[client.sessionId];
      p.alive = false;
      p.hp = 0;
      p.status = PLAYER_STATUS.DISCONNECTED;
      this.broadcast("player:sync", { sessionId: client.sessionId, ...p }, { except: client });
    }

    this.state.tethers = this.state.tethers.filter((t) => t.ownerId !== client.sessionId);

    const remainingActive = Object.entries(this.state.players).filter(
      ([, p]) => p.status !== PLAYER_STATUS.DISCONNECTED
    );
    if (remainingActive.length > 0 && this.state.hostId === client.sessionId) {
      const [nextHostId] = remainingActive[0];
      this.state.hostId = nextHostId;
      for (const [id, p] of remainingActive) {
        p.isHost = id === this.state.hostId;
      }
    }

    this.broadcastState();
    if (victory) {
      this.broadcastVictory(victory);
    }
  }

  onDispose() {
    PhysicsRoom.codeToRoomId.delete(this.roomCode);
  }
}
