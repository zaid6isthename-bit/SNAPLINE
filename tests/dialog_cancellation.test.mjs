import test from "node:test";
import assert from "node:assert/strict";
import { MultiplayerDialogController } from "../src/multiplayer/MultiplayerDialogController.ts";

test("TEST 11-16: MultiplayerDialogController immediate cancel, abort, and stale response rejection", async () => {
  const ctrl = new MultiplayerDialogController();
  ctrl.openDialog();
  assert.equal(ctrl.getIsClosing(), false);

  // Start an async matchmaking operation
  const { opId, signal } = ctrl.beginOperation();
  assert.equal(signal.aborted, false);
  assert.equal(ctrl.isStale(opId, signal), false);

  let closedImmediately = false;
  let serverCancelled = 0;

  // Cancel immediately while operation is pending
  ctrl.cancelDialog(
    () => {
      closedImmediately = true;
    },
    () => {
      serverCancelled += 1;
    }
  );

  // Must close synchronously & abort signal
  assert.equal(closedImmediately, true);
  assert.equal(ctrl.getIsClosing(), true);
  assert.equal(signal.aborted, true);
  assert.equal(ctrl.isStale(opId, signal), true);
  assert.equal(serverCancelled, 1);

  // Repeated cancel clicks are idempotent (do not duplicate cancel ops)
  ctrl.cancelDialog(
    () => {},
    () => {
      serverCancelled += 1;
    }
  );
  assert.equal(serverCancelled, 1);

  // Rapidly reopen dialog and start a new op; old opId must remain stale
  ctrl.openDialog();
  const op2 = ctrl.beginOperation();
  assert.equal(ctrl.isStale(opId, signal), true);
  assert.equal(ctrl.isStale(op2.opId, op2.signal), false);

  // Cancel op2, simulate late async server response arriving after cancel
  ctrl.cancelMatchmaking();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl.isStale(op2.opId, op2.signal), true);
});
