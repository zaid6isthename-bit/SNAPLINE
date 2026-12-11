import { Crown, LogOut, RotateCcw, Trophy } from 'lucide-react';
import { PLAYER_SKINS } from '@/config/constants';
import type { GameManager } from '@/core/GameManager';
import type { MatchEndedData } from '@/multiplayer/MultiplayerClient';

interface TetherWarsVictoryProps {
  manager: GameManager;
  data: MatchEndedData;
}

export function TetherWarsVictory({ manager, data }: TetherWarsVictoryProps) {
  const myId = manager.mp.getSessionId();
  const isHost = manager.mp.isHost();
  const winner = data.scorecard.find((p) => p.isWinner) ?? data.scorecard[0] ?? null;
  const iWon = !!winner && winner.sessionId === myId;

  const handleRematch = () => {
    manager.mp.rematch();
  };

  const handleLeave = async () => {
    await manager.mp.leaveRoom();
    manager.returnToMenu();
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Victory Banner (keeps center 3D winner dance clearly visible!) */}
      <div className="flex flex-col items-center text-center">
        <div className="plate-heavy pointer-events-auto overflow-hidden px-6 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.65)]">
          <div className="flex items-center justify-center gap-2.5">
            <Trophy className="h-6 w-6 sm:h-7 sm:w-7 text-[#FFB020]" />
            <h2 className="font-arcade text-3xl sm:text-5xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
              {data.isDraw
                ? 'DRAW MATCH!'
                : iWon
                  ? 'VICTORY!'
                  : `${winner?.name ?? data.winnerUsername ?? 'PLAYER'} WINS!`}
            </h2>
            <Trophy className="h-6 w-6 sm:h-7 sm:w-7 text-[#FFB020]" />
          </div>
          <div className="mt-0.5 font-mono-num text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#18E6FF]">
            TETHER WARS · LAST BOT STANDING
          </div>
        </div>
      </div>

      {/* Bottom Scorecard + Actions */}
      <div className="mx-auto w-full max-w-2xl pointer-events-auto">
        <div className="plate-heavy overflow-hidden">
          <div className="hazard-stripe h-2 w-full border-b-2 border-[#090D16]" />
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between border-b-2 border-[#090D16] pb-2">
              <span className="font-arcade text-lg font-black uppercase tracking-wider text-[#FFB020]">
                Match Scorecard
              </span>
              <span className="font-mono-num text-[10px] font-bold uppercase tracking-widest text-[#9AA6BA]">
                {data.scorecard.length} PLAYERS
              </span>
            </div>

            <div className="space-y-1.5 max-h-[34vh] overflow-y-auto snap-scroll pr-1">
              {data.scorecard.map((entry, idx) => {
                const skin = PLAYER_SKINS.find((s) => s.id === entry.skinId) ?? PLAYER_SKINS[0];
                const isMe = entry.sessionId === myId;
                return (
                  <div
                    key={entry.sessionId}
                    className={`flex items-center justify-between rounded-[4px] border-2 px-3 py-2 ${
                      entry.isWinner
                        ? 'border-[#FFB020] bg-[#262115]'
                        : isMe
                          ? 'border-[#18E6FF] bg-[#162235]'
                          : 'border-[#090D16] bg-[#121926]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-arcade text-lg font-black text-[#FFB020] w-6">
                        #{idx + 1}
                      </span>
                      <span
                        className="h-5 w-5 shrink-0 rounded-[3px] border-2 border-[#090D16]"
                        style={{ backgroundColor: `#${skin.accent.toString(16).padStart(6, '0')}` }}
                      />
                      <span className="truncate font-arcade text-base font-black uppercase text-[#F4F1EA]">
                        {entry.name}
                      </span>
                      {entry.isWinner && <Crown className="h-4 w-4 shrink-0 text-[#FFB020]" />}
                      {isMe && (
                        <span className="rounded-[2px] bg-[#18E6FF] px-1 font-mono-num text-[9px] font-extrabold text-[#090D16]">
                          YOU
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`rounded-[2px] border border-[#090D16] px-2 py-0.5 font-mono-num text-[10px] font-extrabold uppercase ${
                          entry.isWinner
                            ? 'bg-[#2ED573] text-[#090D16]'
                            : 'bg-[#1D2534] text-[#9AA6BA]'
                        }`}
                      >
                        {entry.isWinner ? 'WINNER' : 'KO'}
                      </span>
                      <span className="font-mono-num text-xs font-extrabold text-[#F4F1EA] w-16 text-right">
                        {entry.score.toLocaleString()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleLeave()}
                className="btn-arcade btn-steel flex items-center gap-1.5 px-4 py-2 text-sm font-black uppercase"
              >
                <LogOut className="h-4 w-4" />
                <span>Leave Room</span>
              </button>

              {isHost ? (
                <button
                  type="button"
                  onClick={handleRematch}
                  className="btn-arcade btn-amber flex items-center gap-2 px-5 py-2 text-base font-black uppercase"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Return to Lobby</span>
                </button>
              ) : (
                <span className="font-mono-num text-xs font-bold uppercase tracking-wider text-[#9AA6BA]">
                  Waiting for Host...
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
