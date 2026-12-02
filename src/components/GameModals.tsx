import React from 'react';
import type { GamePhase, RouteSummary } from '../game/types';

interface GameModalsProps {
  phase: GamePhase;
  summary: RouteSummary | null;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export const GameModals: React.FC<GameModalsProps> = ({
  phase,
  summary,
  onResume,
  onRestart,
  onReturnToTitle,
}) => {
  if (phase !== 'paused' && phase !== 'victory' && phase !== 'gameover') {
    return null;
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/76 p-4">
      {phase === 'paused' && (
        <div className="w-full max-w-md bg-slate-900 border border-white/15 rounded-xl p-6 sm:p-7">
          <div className="text-xs font-mono-num text-amber-400">
            Route Paused
          </div>
          <h2 className="mt-1 font-display text-3xl font-bold text-slate-50 tracking-wide">
            Crestline Express
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Hold steady throttle on steep uphill climbs, feather brakes on descents, and pull into the yellow bus bays to board waiting passengers.
          </p>

          <div className="mt-5 pt-4 border-t border-white/10 text-xs text-slate-300 font-mono-num space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-400">Drive / Steer</span>
              <span>WASD / Arrow Keys</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Air Brake / Parking Brake</span>
              <span>Space / P</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Exhaust Retarder (0/1/2)</span>
              <span>B</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Auto/Manual · Shift</span>
              <span>G · Q / F</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Doors / Camera / Lights / Horn</span>
              <span>E / C / L / H</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Recover to Road</span>
              <span>R</span>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onResume}
              className="flex-1 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Resume Drive
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Restart
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="px-4 py-2.5 rounded-lg border border-white/15 hover:bg-slate-800 text-slate-300 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Routes
            </button>
          </div>
        </div>
      )}

      {(phase === 'victory' || phase === 'gameover') && summary && (
        <div className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-xl p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div
                className={`text-xs font-mono-num ${
                  phase === 'victory' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {phase === 'victory' ? 'Summit Reached · Shift Complete' : 'Shift Ended Early'}
              </div>
              <h2 className="mt-1 font-display text-3xl sm:text-4xl font-bold text-slate-50 tracking-wide">
                {summary.routeName}
              </h2>
            </div>
            {phase === 'victory' && (
              <div className="flex flex-col items-center justify-center w-14 h-14 rounded-lg bg-amber-500 text-slate-950 shrink-0">
                <span className="text-[10px] font-semibold leading-none">GRADE</span>
                <span className="font-display text-3xl font-extrabold leading-none mt-0.5">
                  {summary.grade}
                </span>
              </div>
            )}
          </div>

          {summary.reason && (
            <p className="mt-3 text-sm text-rose-300">{summary.reason}</p>
          )}

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-y border-white/10 font-mono-num">
            <div>
              <div className="text-xs text-slate-400">Score</div>
              <div className="text-xl font-bold text-amber-400 mt-0.5">
                {summary.score.toLocaleString()}
              </div>
              {summary.isNewBest && (
                <div className="text-[11px] text-emerald-400 mt-0.5">New best</div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-400">Shift Time</div>
              <div className="text-xl font-bold text-slate-100 mt-0.5">
                {formatDuration(summary.elapsedSec)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Passengers Delivered</div>
              <div className="text-xl font-bold text-slate-100 mt-0.5">
                {summary.passengersDelivered}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Stops Served</div>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">
                {summary.completedStops} / {summary.totalStops}
              </div>
              {summary.missedStops > 0 && (
                <div className="text-[11px] text-rose-400 mt-0.5">
                  {summary.missedStops} missed
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-400">Ride Comfort</div>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">
                {summary.comfort}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Hull Integrity</div>
              <div className="text-lg font-semibold text-slate-200 mt-0.5">
                {summary.hull}%
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onRestart}
              className="flex-1 px-5 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Drive Route Again
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="px-5 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Choose Another Route
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
