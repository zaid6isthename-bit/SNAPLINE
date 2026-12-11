import { createServer } from "http";
import express from "express";
import { Server } from "colyseus";
import { monitor } from "@colyseus/monitor";
import { PhysicsRoom } from "./rooms/PhysicsRoom.js";

const port = Number(process.env.PORT || 2567);
const app = express();

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/room/:code", (req, res) => {
  const raw = String(req.params.code || "")
    .toUpperCase()
    .replace(/^SNAP-/, "")
    .replace(/[^A-Z0-9]/g, "");
  const roomId = PhysicsRoom.lookupRoomId(raw);
  if (!roomId) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  res.json({ roomId, roomCode: raw });
});

const server = createServer(app);
const gameServer = new Server({ server });

// Register rooms
gameServer.define("physics", PhysicsRoom);

// Register monitor
app.use("/colyseus", monitor());

gameServer.listen(port);
console.log(`Listening on ws://localhost:${port}`);
