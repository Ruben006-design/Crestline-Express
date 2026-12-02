import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { GameModals } from './components/GameModals';
import { TitleOverlay } from './components/TitleOverlay';
import { BusGameEngine } from './game/BusGameEngine';
import type {
  GamePhase,
  HudTelemetry,
  RouteId,
  RouteSummary,
  TouchControlState,
} from './game/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BusGameEngine | null>(null);

  const [selectedRouteId, setSelectedRouteId] = useState<RouteId>('pine-ridge');
  const [phase, setPhase] = useState<GamePhase>('title');
  const [telemetry, setTelemetry] = useState<HudTelemetry | null>(null);
  const [summary, setSummary] = useState<RouteSummary | null>(null);
  const [muted, setMuted] = useState(false);

  // Mount Three.js engine once in isolated container so React UI updates never tear down WebGL
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = new BusGameEngine(container, 'pine-ridge', {
      onTelemetry: (next) => setTelemetry(next),
      onPhaseChange: (nextPhase, routeSummary) => {
        setPhase(nextPhase);
        if (routeSummary) setSummary(routeSummary);
      },
      onMutedChange: (isMuted) => setMuted(isMuted),
    });

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectRoute = useCallback((routeId: RouteId) => {
    setSelectedRouteId(routeId);
    engineRef.current?.loadRoute(routeId);
  }, []);

  const handleStart = useCallback(() => {
    setSummary(null);
    engineRef.current?.startRoute();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.setPaused(true);
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.setPaused(false);
  }, []);

  const handleRestart = useCallback(() => {
    setSummary(null);
    engineRef.current?.restartRoute();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    setSummary(null);
    engineRef.current?.returnToTitle();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleToggleLights = useCallback(() => {
    engineRef.current?.toggleHeadlights();
  }, []);

  const handleToggleDoors = useCallback(() => {
    engineRef.current?.toggleDoors();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleRecover = useCallback(() => {
    engineRef.current?.recoverToRoad();
  }, []);

  const handleHorn = useCallback((active: boolean) => {
    engineRef.current?.triggerHorn(active);
  }, []);

  const handleCycleRetarder = useCallback(() => {
    engineRef.current?.cycleRetarder();
  }, []);

  const handleToggleTransmission = useCallback(() => {
    engineRef.current?.toggleTransmissionMode();
  }, []);

  const handleShiftUp = useCallback(() => {
    engineRef.current?.shiftGearUp();
  }, []);

  const handleShiftDown = useCallback(() => {
    engineRef.current?.shiftGearDown();
  }, []);

  const handleToggleParkingBrake = useCallback(() => {
    engineRef.current?.toggleParkingBrake();
  }, []);

  const handleTouchControl = useCallback((key: keyof TouchControlState, active: boolean) => {
    engineRef.current?.setTouchControl(key, active);
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-slate-950">
      {/* Isolated WebGL Viewport Container */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="3D Mountain Bus Simulator Viewport"
      />

      {/* Title Screen */}
      {phase === 'title' && (
        <TitleOverlay
          selectedRouteId={selectedRouteId}
          onSelectRoute={handleSelectRoute}
          onStart={handleStart}
        />
      )}

      {/* Active Gameplay HUD */}
      {(phase === 'playing' || phase === 'paused') && telemetry && (
        <GameHud
          telemetry={telemetry}
          muted={muted}
          onPause={handlePause}
          onCycleCamera={handleCycleCamera}
          onToggleLights={handleToggleLights}
          onToggleDoors={handleToggleDoors}
          onToggleMute={handleToggleMute}
          onRecover={handleRecover}
          onHorn={handleHorn}
          onCycleRetarder={handleCycleRetarder}
          onToggleTransmission={handleToggleTransmission}
          onShiftUp={handleShiftUp}
          onShiftDown={handleShiftDown}
          onToggleParkingBrake={handleToggleParkingBrake}
          onTouchControl={handleTouchControl}
        />
      )}

      {/* Pause / Victory / Game Over Modals */}
      <GameModals
        phase={phase}
        summary={summary}
        onResume={handleResume}
        onRestart={handleRestart}
        onReturnToTitle={handleReturnToTitle}
      />
    </main>
  );
}
