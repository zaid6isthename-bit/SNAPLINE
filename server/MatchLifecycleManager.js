export const MATCH_STATES = {
  WAITING_FOR_PLAYERS: "WAITING_FOR_PLAYERS",
  COUNTDOWN: "COUNTDOWN",
  ACTIVE: "ACTIVE",
  COMPLETED: "COMPLETED",
  RESULTS: "RESULTS",
};

export const PLAYER_STATUS = {
  ALIVE: "ALIVE",
  ELIMINATED: "ELIMINATED",
  SPECTATING: "SPECTATING",
  DISCONNECTED: "DISCONNECTED",
  RECONNECTED: "RECONNECTED",
};

export class MatchLifecycleManager {
  constructor(mode = "COOP_CHAOS") {
    this.mode = mode;
    this.status = MATCH_STATES.WAITING_FOR_PLAYERS;
    this.matchSeq = 0;
    this.matchId = "";
    this.tick = 0;
    this.matchStartCount = 0;
    this.players = new Map(); // playerId -> CompetitivePlayerState
    this.victoryPayload = null;
  }

  setMode(mode) {
    this.mode = mode === "TETHER_WARS" ? "TETHER_WARS" : "COOP_CHAOS";
  }

  stepTick() {
    if (this.status === MATCH_STATES.ACTIVE) {
      this.tick += 1;
    }
  }

  addOrRestorePlayer(playerId, sessionId, username, skinId, slot, spawnPos) {
    const existing = this.players.get(playerId);
    const joiningMidMatch =
      this.mode === "TETHER_WARS" &&
      (this.status === MATCH_STATES.ACTIVE || this.status === MATCH_STATES.COMPLETED);

    if (existing && joiningMidMatch) {
      existing.sessionId = sessionId;
      existing.username = username;
      existing.skinId = skinId;
      // Never respawn an eliminated or disconnected mid-match player as ALIVE
      if (existing.isEliminated || existing.status === PLAYER_STATUS.DISCONNECTED) {
        existing.status = PLAYER_STATUS.SPECTATING;
        existing.isAlive = false;
        existing.isEliminated = true;
        existing.isSpectating = true;
        existing.hp = 0;
      }
      return existing;
    }

    const p = {
      playerId,
      sessionId,
      username: username || `Bot ${slot + 1}`,
      skinId: skinId || "inventor",
      slot,
      ready: false,
      isHost: false,
      micEnabled: false,
      status: joiningMidMatch ? PLAYER_STATUS.SPECTATING : PLAYER_STATUS.ALIVE,
      isAlive: !joiningMidMatch,
      isEliminated: joiningMidMatch,
      isSpectating: joiningMidMatch,
      spectator: joiningMidMatch,
      eliminatedAtTick: joiningMidMatch ? this.tick : null,
      placement: null,
      killerPlayerId: null,
      hp: joiningMidMatch ? 0 : 100,
      alive: !joiningMidMatch,
      score: 0,
      eliminations: 0,
      x: spawnPos.x,
      y: 1.5,
      z: spawnPos.z,
      vx: 0,
      vz: 0,
      facingAngle: 0,
    };
    this.players.set(playerId, p);
    return p;
  }

  startMatch() {
    this.matchSeq += 1;
    this.matchId = `match_${Date.now()}_${this.matchSeq}`;
    this.tick = 0;
    this.status = MATCH_STATES.ACTIVE;
    this.victoryPayload = null;
    this.matchStartCount = this.players.size;

    for (const p of this.players.values()) {
      p.status = PLAYER_STATUS.ALIVE;
      p.isAlive = true;
      p.isEliminated = false;
      p.isSpectating = false;
      p.spectator = false;
      p.eliminatedAtTick = null;
      p.placement = null;
      p.killerPlayerId = null;
      p.hp = 100;
      p.alive = true;
      p.score = 0;
      p.eliminations = 0;
    }
    return this.matchId;
  }

  returnToLobby() {
    this.status = MATCH_STATES.WAITING_FOR_PLAYERS;
    this.victoryPayload = null;
    this.tick = 0;
    for (const p of this.players.values()) {
      p.ready = false;
      p.status = PLAYER_STATUS.ALIVE;
      p.isAlive = true;
      p.isEliminated = false;
      p.isSpectating = false;
      p.spectator = false;
      p.eliminatedAtTick = null;
      p.placement = null;
      p.killerPlayerId = null;
      p.hp = 100;
      p.alive = true;
    }
  }

  getAlivePlayers() {
    return Array.from(this.players.values()).filter(
      (p) => p.status === PLAYER_STATUS.ALIVE && p.isAlive && !p.isEliminated
    );
  }

  getSpectatingPlayers() {
    return Array.from(this.players.values()).filter(
      (p) => p.isSpectating || p.status === PLAYER_STATUS.SPECTATING
    );
  }

  canPlayerAct(playerId) {
    if (this.status !== MATCH_STATES.ACTIVE) return false;
    const p = this.players.get(playerId);
    return !!p && p.status === PLAYER_STATUS.ALIVE && p.isAlive && !p.isEliminated;
  }

  eliminatePlayer(playerId, killerPlayerId = null) {
    if (this.status !== MATCH_STATES.ACTIVE) return null;
    const p = this.players.get(playerId);
    if (!p || p.isEliminated || p.status !== PLAYER_STATUS.ALIVE) {
      return null; // Idempotent: ignore duplicate or invalid elimination
    }

    const aliveBefore = this.getAlivePlayers().length;
    p.status = PLAYER_STATUS.SPECTATING;
    p.isAlive = false;
    p.isEliminated = true;
    p.isSpectating = true;
    p.spectator = true;
    p.alive = false;
    p.hp = 0;
    p.eliminatedAtTick = this.tick;
    p.placement = aliveBefore;
    p.killerPlayerId = killerPlayerId;

    if (killerPlayerId && killerPlayerId !== playerId) {
      const killer = this.players.get(killerPlayerId);
      if (killer) killer.eliminations += 1;
    }

    const victory = this.evaluateMatchCompletion();
    return { eliminated: p, victory };
  }

  handleDisconnect(playerId) {
    const p = this.players.get(playerId);
    if (!p) return null;

    if (this.status === MATCH_STATES.WAITING_FOR_PLAYERS) {
      this.players.delete(playerId);
      return null;
    }

    // During COMPLETED/RESULTS, never reverse or overwrite the declared winner
    if (this.status === MATCH_STATES.COMPLETED || this.status === MATCH_STATES.RESULTS) {
      p.status = PLAYER_STATUS.DISCONNECTED;
      return null;
    }

    // Active match: mark disconnected; if they were ALIVE in Tether Wars, forfeit & re-evaluate
    const wasAlive = p.status === PLAYER_STATUS.ALIVE && p.isAlive && !p.isEliminated;
    if (wasAlive) {
      const aliveBefore = this.getAlivePlayers().length;
      p.isAlive = false;
      p.isEliminated = true;
      p.isSpectating = false;
      p.alive = false;
      p.hp = 0;
      p.eliminatedAtTick = this.tick;
      p.placement = aliveBefore;
    }
    p.status = PLAYER_STATUS.DISCONNECTED;

    if (this.mode === "TETHER_WARS" && wasAlive) {
      return this.evaluateMatchCompletion();
    }
    return null;
  }

  evaluateMatchCompletion() {
    if (this.mode !== "TETHER_WARS" || this.status !== MATCH_STATES.ACTIVE) {
      return null;
    }

    const alive = this.getAlivePlayers();
    if (this.matchStartCount >= 2 && alive.length === 1) {
      return this.declareWinner(alive[0].playerId);
    }
    if (alive.length === 0) {
      return this.declareDraw();
    }
    return null;
  }

  declareWinner(winnerPlayerId) {
    if (this.victoryPayload) return this.victoryPayload;
    this.status = MATCH_STATES.COMPLETED;
    const winner = this.players.get(winnerPlayerId) ?? null;
    if (winner) {
      winner.placement = 1;
    }
    this.victoryPayload = this.createMatchResults(winner, false);
    return this.victoryPayload;
  }

  declareDraw() {
    if (this.victoryPayload) return this.victoryPayload;
    this.status = MATCH_STATES.COMPLETED;
    this.victoryPayload = this.createMatchResults(null, true);
    return this.victoryPayload;
  }

  createMatchResults(winner, isDraw) {
    const participants = Array.from(this.players.values()).filter(
      (p) => !p.spectator || p.placement !== null || p.isEliminated
    );
    const sorted = [...participants].sort((a, b) => {
      if (winner) {
        if (a.playerId === winner.playerId) return -1;
        if (b.playerId === winner.playerId) return 1;
      }
      const pa = a.placement ?? 99;
      const pb = b.placement ?? 99;
      if (pa !== pb) return pa - pb;
      return b.score - a.score;
    });

    const scorecard = sorted.map((p, idx) => ({
      sessionId: p.sessionId,
      playerId: p.playerId,
      name: p.username,
      username: p.username,
      skinId: p.skinId,
      slot: p.slot,
      alive: p.isAlive,
      hp: p.hp,
      score: p.score,
      eliminations: p.eliminations,
      placement: p.placement ?? idx + 1,
      isWinner: !!winner && p.playerId === winner.playerId,
    }));

    return {
      matchId: this.matchId,
      mode: this.mode,
      isDraw,
      winnerId: winner?.sessionId ?? null,
      winnerPlayerId: winner?.playerId ?? null,
      winnerUsername: winner?.username ?? (isDraw ? "DRAW" : "PLAYER"),
      winnerCharacterId: winner?.skinId ?? "inventor",
      finalPlayerCount: scorecard.length,
      matchEndTick: this.tick,
      victoryAnimationId: isDraw ? "draw_idle" : "victory_dance_v1",
      serverTimestamp: Date.now(),
      scorecard,
    };
  }
}
