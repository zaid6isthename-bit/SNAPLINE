import test from "node:test";
import assert from "node:assert/strict";
import {
  MATCH_STATES,
  MatchLifecycleManager,
  PLAYER_STATUS,
} from "../server/MatchLifecycleManager.js";

function setupMatch(count) {
  const mgr = new MatchLifecycleManager("TETHER_WARS");
  for (let i = 1; i <= count; i++) {
    mgr.addOrRestorePlayer(`p${i}`, `s${i}`, `Player${i}`, "inventor", i - 1, { x: i, z: i });
  }
  mgr.startMatch();
  return mgr;
}

test("TEST 1 & 2: 2-player Tether Wars declares immediate victory on elimination even while loser stays connected", () => {
  const mgr = setupMatch(2);
  assert.equal(mgr.status, MATCH_STATES.ACTIVE);

  const res = mgr.eliminatePlayer("p2", "p1");
  assert.ok(res);
  assert.equal(res.eliminated.isEliminated, true);
  assert.equal(res.eliminated.status, PLAYER_STATUS.SPECTATING);
  assert.ok(res.victory, "Victory must fire immediately without p2 disconnecting");
  assert.equal(mgr.status, MATCH_STATES.COMPLETED);
  assert.equal(res.victory.winnerPlayerId, "p1");
  assert.equal(res.victory.scorecard.length, 2);
  assert.equal(res.victory.scorecard[0].playerId, "p1");
  assert.equal(res.victory.scorecard[0].isWinner, true);
});

test("TEST 3: Winner remains unchanged if loser disconnects after elimination/victory", () => {
  const mgr = setupMatch(2);
  const res = mgr.eliminatePlayer("p2", "p1");
  assert.equal(res.victory.winnerPlayerId, "p1");

  const afterDisconnect = mgr.handleDisconnect("p2");
  assert.equal(afterDisconnect, null);
  assert.equal(mgr.status, MATCH_STATES.COMPLETED);
  assert.equal(mgr.victoryPayload.winnerPlayerId, "p1");
});

test("TEST 4-7: 4-player Tether Wars transitions through spectators and declares final survivor immediately", () => {
  const mgr = setupMatch(4);

  // Stage 1: Player 1 eliminated -> 3 remain, no winner
  const r1 = mgr.eliminatePlayer("p1", "p2");
  assert.equal(r1.victory, null);
  assert.equal(mgr.status, MATCH_STATES.ACTIVE);
  assert.equal(mgr.getAlivePlayers().length, 3);
  assert.equal(mgr.getSpectatingPlayers().length, 1);

  // Stage 3: Player 2 eliminated -> 2 remain, no winner
  const r2 = mgr.eliminatePlayer("p2", "p3");
  assert.equal(r2.victory, null);
  assert.equal(mgr.status, MATCH_STATES.ACTIVE);
  assert.equal(mgr.getAlivePlayers().length, 2);
  assert.equal(mgr.getSpectatingPlayers().length, 2);

  // Stage 4: Player 3 eliminated -> Player 4 wins immediately while all 4 remain connected
  const r3 = mgr.eliminatePlayer("p3", "p4");
  assert.ok(r3.victory);
  assert.equal(mgr.status, MATCH_STATES.COMPLETED);
  assert.equal(r3.victory.winnerPlayerId, "p4");
  assert.equal(r3.victory.finalPlayerCount, 4);
  assert.equal(r3.victory.scorecard[0].playerId, "p4");
  assert.equal(r3.victory.scorecard[0].placement, 1);
});

test("TEST 8: Eliminated player who disconnects and reconnects returns as spectator, never ALIVE", () => {
  const mgr = setupMatch(3);
  mgr.eliminatePlayer("p1", "p2");
  mgr.handleDisconnect("p1");

  const restored = mgr.addOrRestorePlayer("p1", "s1_new", "Player1", "inventor", 0, { x: 0, z: 0 });
  assert.equal(restored.isAlive, false);
  assert.equal(restored.isEliminated, true);
  assert.equal(restored.isSpectating, true);
  assert.equal(restored.status, PLAYER_STATUS.SPECTATING);
});

test("TEST 9: Eliminated/spectating player cannot act (canPlayerAct returns false) and duplicate elimination is ignored", () => {
  const mgr = setupMatch(3);
  assert.equal(mgr.canPlayerAct("p1"), true);
  mgr.eliminatePlayer("p1", "p2");
  assert.equal(mgr.canPlayerAct("p1"), false);
  assert.equal(mgr.eliminatePlayer("p1", "p3"), null);
});

test("TEST 10: Simultaneous elimination leaving 0 alive declares a draw", () => {
  const mgr = setupMatch(2);
  // Simulate both players eliminated in the same tick via direct simultaneous state transition
  const p1 = mgr.players.get("p1");
  const p2 = mgr.players.get("p2");
  p1.status = PLAYER_STATUS.SPECTATING;
  p1.isAlive = false;
  p1.isEliminated = true;
  p2.status = PLAYER_STATUS.SPECTATING;
  p2.isAlive = false;
  p2.isEliminated = true;

  const draw = mgr.evaluateMatchCompletion();
  assert.ok(draw);
  assert.equal(draw.isDraw, true);
  assert.equal(draw.winnerId, null);
  assert.equal(mgr.status, MATCH_STATES.COMPLETED);
});
