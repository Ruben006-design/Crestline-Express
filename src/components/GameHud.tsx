import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  DoorOpen,
  Lightbulb,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HudTelemetry, TouchControlState } from '../game/types';

interface GameHudProps {
  telemetry: HudTelemetry;
  muted: boolean;
  onPause: () => void;
  onCycleCamera: () => void;
  onToggleLights: () => void;
  onToggleDoors: () => void;
  onToggleMute: () => void;
  onRecover: () => void;
  onHorn: (active: boolean) => void;
  onCycleRetarder: () => void;
  onToggleTransmission: () => void;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onToggleParkingBrake: () => void;
  onTouchControl: (key: keyof TouchControlState, active: boolean) => void;
}

function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface TouchHoldButtonProps {
  label: string;
  className: string;
  onHoldChange: (active: boolean) => void;
}

/** Pointer-captured button that prevents stuck mobile controls on drag, cancel, or OS interruption. */
const TouchHoldButton: React.FC<TouchHoldButtonProps> = ({ label, className, onHoldChange }) => {
  const handleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    onHoldChange(true);
  };

  const handleRelease = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    onHoldChange(false);
  };

  return (
    <button
      type="button"
      onPointerDown={handleDown}
      onPointerUp={handleRelease}
      onPointerCancel={handleRelease}
      onLostPointerCapture={() => onHoldChange(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={className}
    >
      {label}
    </button>
  );
};

export const GameHud: React.FC<GameHudProps> = ({
  telemetry,
  muted,
  onPause,
  onCycleCamera,
  onToggleLights,
  onToggleDoors,
  onToggleMute,
  onRecover,
  onHorn,
  onCycleRetarder,
  onToggleTransmission,
  onShiftUp,
  onShiftDown,
  onToggleParkingBrake,
  onTouchControl,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const timeLeft = Math.max(0, telemetry.timeLimitSec - telemetry.elapsedSec);
  const lowTime = timeLeft < 40;
  const gradeSign = telemetry.gradePercent > 0 ? '+' : '';
  const pitchClamped = Math.max(-22, Math.min(22, telemetry.pitchDeg));
  const brakeHot = telemetry.brakeTempC >= 300;
  const brakeCritical = telemetry.brakeTempC >= 410;

  const cameraLabel =
    telemetry.cameraMode === 'chase'
      ? 'Chase'
      : telemetry.cameraMode === 'cockpit'
        ? 'Cockpit'
        : 'Hood';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Compact Transit Readout */}
        <div className="bg-slate-950/88 border border-white/12 rounded-lg px-4 py-2.5 pointer-events-auto">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="font-display text-lg sm:text-xl font-bold tracking-wide text-amber-400 whitespace-nowrap">
              {telemetry.routeName}
            </span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="font-mono-num text-xs sm:text-sm text-slate-200 whitespace-nowrap">
              Next: {telemetry.nextStopName} ({telemetry.nextStopDistanceM} m)
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-400 font-mono-num">
            <span>
              Stops {telemetry.completedStops}/{telemetry.totalStops}
              {telemetry.missedStops > 0 ? ` (${telemetry.missedStops} missed)` : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Onboard {telemetry.passengersOnboard}/{telemetry.passengerCapacity}
            </span>
            <span aria-hidden="true">·</span>
            <span>Delivered {telemetry.passengersDelivered}</span>
            <span aria-hidden="true">·</span>
            <span>Alt {telemetry.elevationM} m</span>
            <span aria-hidden="true">·</span>
            <span className={lowTime ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
              Time {formatClock(timeLeft)}
            </span>
            {telemetry.roadSurface !== 'asphalt' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300 font-semibold capitalize">
                  {telemetry.roadSurface} road
                </span>
              </>
            )}
            {telemetry.speedAdvisoryKmh !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    telemetry.speedKmh > telemetry.speedAdvisoryKmh + 8
                      ? 'text-amber-400 font-semibold'
                      : 'text-slate-300'
                  }
                >
                  Advisory {telemetry.speedAdvisoryKmh} km/h
                </span>
              </>
            )}
            {telemetry.offRoad && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400 font-semibold">Off-road</span>
              </>
            )}
            {telemetry.handbrakeOn && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400 font-semibold">Brake Hold</span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right Compact Action Cluster */}
        <div className="flex items-center gap-1.5 bg-slate-950/88 border border-white/12 rounded-lg p-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={onCycleCamera}
            title="Switch Camera (C)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">{cameraLabel}</span>
          </button>
          <button
            type="button"
            onClick={onToggleLights}
            title="Toggle Headlights (L)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              telemetry.headlightsOn
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Lights</span>
          </button>
          <button
            type="button"
            onClick={onRecover}
            title="Recover Coach to Road (R)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Recover</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title="Mute / Unmute Audio (M)"
            className="p-1.5 rounded text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            title="Pause (Esc)"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Pause className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pause</span>
          </button>
        </div>
      </div>

      {/* Contextual Center-Top Bus Stop Boarding Prompt / Mountain Advisory */}
      <div className="flex flex-col items-center gap-2 -mt-auto mb-auto pt-2">
        {telemetry.inStopBay && (
          <div className="bg-slate-950/92 border border-amber-500/70 rounded-lg px-5 py-2.5 text-center pointer-events-auto max-w-md">
            <div className="text-sm font-semibold text-amber-300">
              {telemetry.boardingMessage}
            </div>
            {telemetry.boardingProgress > 0 ? (
              <div className="mt-2 w-64 h-2 bg-slate-800 rounded-full overflow-hidden mx-auto">
                <div
                  className="h-full bg-amber-400 transition-transform duration-75 origin-left"
                  style={{ transform: `scaleX(${telemetry.boardingProgress})` }}
                />
              </div>
            ) : (
              telemetry.speedKmh < 4 && (
                <button
                  type="button"
                  onClick={onToggleDoors}
                  className="mt-2 px-4 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Open Passenger Doors (E)
                </button>
              )
            )}
          </div>
        )}

        {!telemetry.inStopBay && telemetry.hazardWarning && (
          <div className="bg-slate-950/90 border border-amber-400/50 rounded-lg px-4 py-1.5 text-xs sm:text-sm font-medium text-amber-200">
            {telemetry.hazardWarning}
          </div>
        )}
      </div>

      {/* Mobile Touch Controls with Pointer Capture (prevents stuck inputs) */}
      <div className="md:hidden flex items-end justify-between gap-2 pb-2 pointer-events-auto">
        <div className="flex gap-2">
          <TouchHoldButton
            label="◀"
            onHoldChange={(active) => onTouchControl('left', active)}
            className="w-14 h-14 rounded-lg bg-slate-950/88 border border-white/15 text-slate-100 font-bold text-lg active:bg-amber-500 active:text-slate-950 select-none touch-none"
          />
          <TouchHoldButton
            label="▶"
            onHoldChange={(active) => onTouchControl('right', active)}
            className="w-14 h-14 rounded-lg bg-slate-950/88 border border-white/15 text-slate-100 font-bold text-lg active:bg-amber-500 active:text-slate-950 select-none touch-none"
          />
        </div>
        <div className="flex gap-2">
          <TouchHoldButton
            label="BRAKE"
            onHoldChange={(active) => onTouchControl('brake', active)}
            className="px-4 h-14 rounded-lg bg-rose-950/92 border border-rose-400/35 text-rose-100 font-semibold text-xs active:bg-rose-600 select-none touch-none"
          />
          <TouchHoldButton
            label="DRIVE"
            onHoldChange={(active) => onTouchControl('throttle', active)}
            className="px-4 h-14 rounded-lg bg-amber-500/92 border border-amber-300/40 text-slate-950 font-bold text-xs active:bg-amber-400 select-none touch-none"
          />
        </div>
      </div>

      {/* Collapsible Unified Bottom-Center Instrument Dock */}
      <div className="flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="pointer-events-auto flex items-center gap-1 px-3 py-1 rounded-t-md bg-slate-950/90 border border-b-0 border-white/12 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Instruments
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Instruments
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full max-w-[980px] bg-slate-950/92 border border-white/12 rounded-xl px-4 py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3.5">
            {/* Speedometer + Gear + Auto/Manual + RPM */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-baseline gap-1 min-w-[68px]">
                <span className="font-mono-num text-3xl sm:text-4xl font-bold text-slate-50 leading-none">
                  {telemetry.speedKmh}
                </span>
                <span className="text-[11px] text-slate-400 font-mono-num">km/h</span>
              </div>

              <div className="h-9 w-px bg-white/10" />

              <div className="flex flex-col gap-1 min-w-[92px]">
                <div className="flex items-center justify-between gap-1.5 text-xs font-mono-num">
                  <button
                    type="button"
                    onClick={onToggleTransmission}
                    title="Toggle Auto / Manual Gearbox (G)"
                    className="text-[11px] text-slate-400 hover:text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {telemetry.transmissionMode === 'auto' ? 'Auto' : 'Manual'}
                  </button>
                  <div className="flex items-center gap-1">
                    {telemetry.transmissionMode === 'manual' && (
                      <button
                        type="button"
                        onClick={onShiftDown}
                        title="Shift Down (Q)"
                        className="px-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] cursor-pointer"
                      >
                        -
                      </button>
                    )}
                    <span className="text-amber-400 font-bold text-sm min-w-[14px] text-center">
                      {telemetry.gear}
                    </span>
                    {telemetry.transmissionMode === 'manual' && (
                      <button
                        type="button"
                        onClick={onShiftUp}
                        title="Shift Up (F)"
                        className="px-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] cursor-pointer"
                      >
                        +
                      </button>
                    )}
                  </div>
                </div>
                <div className="w-24 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-transform duration-75 origin-left ${
                      telemetry.rpmRatio > 0.85 ? 'bg-rose-500' : 'bg-amber-400'
                    }`}
                    style={{ transform: `scaleX(${Math.max(0.08, telemetry.rpmRatio)})` }}
                  />
                </div>
                <div className="text-[10px] text-slate-500 font-mono-num flex justify-between">
                  <span>{telemetry.engineRpm} rpm</span>
                  <span>Fuel {telemetry.fuelPercent}%</span>
                </div>
              </div>
            </div>

            {/* Live Hill-Slope Inclinometer SVG + Grade & Brake Temp */}
            <div className="flex items-center gap-2.5 shrink-0">
              <svg viewBox="0 0 64 38" className="w-13 h-8" aria-hidden="true">
                <line
                  x1="4"
                  y1="31"
                  x2="60"
                  y2="31"
                  stroke="#334155"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
                <g transform={`translate(32, 24) rotate(${-pitchClamped})`}>
                  <rect x="-18" y="-11" width="36" height="12" rx="2.5" fill="#d97706" />
                  <rect x="-14" y="-9" width="26" height="5" rx="1" fill="#0f172a" />
                  <circle cx="-11" cy="2" r="3.2" fill="#e2e8f0" />
                  <circle cx="11" cy="2" r="3.2" fill="#e2e8f0" />
                </g>
              </svg>
              <div className="flex flex-col font-mono-num leading-tight">
                <span className="text-[10px] text-slate-400">
                  Grade · Brakes
                </span>
                <div className="flex items-center gap-1.5 text-xs font-semibold mt-0.5">
                  <span
                    className={
                      Math.abs(telemetry.gradePercent) >= 10
                        ? 'text-amber-400'
                        : 'text-slate-200'
                    }
                  >
                    {gradeSign}
                    {telemetry.gradePercent}%
                  </span>
                  <span className="text-slate-600" aria-hidden="true">/</span>
                  <span
                    className={
                      brakeCritical
                        ? 'text-rose-400'
                        : brakeHot
                          ? 'text-amber-400'
                          : 'text-slate-300'
                    }
                    title="Service Brake Drum Temperature"
                  >
                    {telemetry.brakeTempC}°C
                  </span>
                </div>
              </div>
            </div>

            {/* Route Climb Progress Bar with Completed / Missed / Upcoming Stop Markers */}
            <div className="flex-1 min-w-[130px] flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono-num">
                <span>Route Progress</span>
                <span>{Math.round(telemetry.routeProgress * 100)}%</span>
              </div>
              <div className="relative h-2 bg-slate-800 rounded-full">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-500 rounded-full"
                  style={{ width: `${Math.max(2, Math.min(100, telemetry.routeProgress * 100))}%` }}
                />
                {telemetry.stops.map((st) => (
                  <div
                    key={st.id}
                    title={`${st.name} (${st.status})`}
                    className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border ${
                      st.status === 'completed'
                        ? 'bg-emerald-400 border-slate-950'
                        : st.status === 'missed'
                          ? 'bg-rose-500 border-slate-950'
                          : 'bg-slate-200 border-slate-900'
                    }`}
                    style={{ left: `${st.t * 100}%` }}
                  />
                ))}
              </div>
            </div>

            {/* Ride Comfort & Hull Integrity */}
            <div className="flex items-center gap-3 shrink-0 font-mono-num text-xs">
              <div className="flex flex-col gap-1 w-15">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Ride</span>
                  <span className={telemetry.comfort < 50 ? 'text-amber-400' : 'text-slate-200'}>
                    {telemetry.comfort}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 origin-left"
                    style={{ transform: `scaleX(${telemetry.comfort / 100})` }}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1 w-15">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Hull</span>
                  <span className={telemetry.hull < 40 ? 'text-rose-400' : 'text-slate-200'}>
                    {telemetry.hull}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full origin-left ${telemetry.hull < 40 ? 'bg-rose-500' : 'bg-sky-400'}`}
                    style={{ transform: `scaleX(${telemetry.hull / 100})` }}
                  />
                </div>
              </div>
            </div>

            {/* Functional Coach Controls: Retarder, Park, Doors, Horn */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onCycleRetarder}
                title="Cycle 2-Stage Exhaust Retarder (B)"
                className={`px-2.5 py-2 rounded-md text-xs font-mono-num font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  telemetry.retarderLevel > 0
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                Ret {telemetry.retarderLevel}
              </button>
              <button
                type="button"
                onClick={onToggleParkingBrake}
                title="Toggle Parking Brake (P)"
                className={`px-2.5 py-2 rounded-md text-xs font-mono-num font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  telemetry.parkingBrakeLatched
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                P
              </button>
              <button
                type="button"
                onClick={onToggleDoors}
                title="Open / Close Passenger Doors (E)"
                className={`flex items-center gap-1 px-2.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  telemetry.doorsOpen
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                }`}
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>{telemetry.doorsOpen ? 'Close' : 'Doors'}</span>
              </button>
              <TouchHoldButton
                label="Horn"
                onHoldChange={onHorn}
                className="px-2.5 py-2 rounded-md bg-slate-800 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950 text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 select-none"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
