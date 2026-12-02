import React from 'react';
import { ROUTES } from '../game/routes';
import type { RouteId } from '../game/types';

interface TitleOverlayProps {
  selectedRouteId: RouteId;
  onSelectRoute: (routeId: RouteId) => void;
  onStart: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  selectedRouteId,
  onSelectRoute,
  onStart,
}) => {
  const activeRoute = ROUTES.find((r) => r.id === selectedRouteId) ?? ROUTES[0];

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 md:p-12 pointer-events-none"
      style={{
        background:
          'linear-gradient(96deg, rgba(11, 15, 22, 0.88) 0%, rgba(11, 15, 22, 0.62) 38%, rgba(11, 15, 22, 0.08) 72%, rgba(11, 15, 22, 0) 100%)',
      }}
    >
      {/* Top-Left Bespoke Alpine Transit SVG Title Lockup */}
      <div className="max-w-md pointer-events-auto">
        <svg
          viewBox="0 0 380 112"
          className="w-72 sm:w-88 h-auto overflow-visible"
          role="img"
          aria-label="Crestline Express Mountain Bus Simulator"
        >
          {/* Mountain ridge silhouette & winding switchback accent */}
          <path
            d="M4 50 L36 16 L58 36 L86 8 L120 50 Z"
            fill="#d97706"
            fillOpacity="0.92"
          />
          <path
            d="M42 50 L62 30 L74 40 L94 20 L114 50 Z"
            fill="#f4efe4"
            fillOpacity="0.22"
          />
          <path
            d="M20 50 C42 48, 54 39, 68 38 C82 37, 90 29, 102 27"
            fill="none"
            stroke="#0f172a"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M20 50 C42 48, 54 39, 68 38 C82 37, 90 29, 102 27"
            fill="none"
            stroke="#fde68a"
            strokeWidth="1.2"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
          {/* Route number emblem */}
          <rect x="132" y="12" width="44" height="36" rx="4" fill="#d97706" />
          <text
            x="154"
            y="37"
            textAnchor="middle"
            fill="#0f172a"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="24"
          >
            42
          </text>
          <text
            x="186"
            y="26"
            fill="#cbd5e1"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontWeight="600"
            fontSize="12"
            letterSpacing="2.2"
          >
            ALPINE COACH SERVICE
          </text>
          <text
            x="186"
            y="45"
            fill="#f59e0b"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
            fontSize="11"
          >
            MOUNTAIN TRANSIT SIMULATOR
          </text>

          {/* Main Display Lockup */}
          <text
            x="4"
            y="98"
            fill="#f8fafc"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="52"
            letterSpacing="1"
          >
            CRESTLINE EXPRESS
          </text>
        </svg>

        <p className="mt-2 text-sm sm:text-base text-slate-300 leading-relaxed max-w-sm">
          Pilot a heavy diesel coach up winding mountain switchbacks, manage steep hill grades, and deliver passengers safely to the summit.
        </p>

        {/* Route Selection */}
        <div className="mt-7">
          <div className="text-xs font-medium text-slate-400 mb-2.5">
            Select mountain route
          </div>
          <div className="flex flex-col gap-2">
            {ROUTES.map((route) => {
              const selected = route.id === selectedRouteId;
              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onSelectRoute(route.id)}
                  className={`text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-slate-900/95 border-amber-500/80 text-white'
                      : 'bg-slate-950/75 border-white/10 text-slate-300 hover:bg-slate-900/85 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="font-display text-xl font-bold tracking-wide text-slate-50">
                      {route.name}
                    </span>
                    <span className="font-mono-num text-xs text-amber-400 whitespace-nowrap shrink-0">
                      {route.difficulty} · {route.maxGradeLabel}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono-num">{route.lengthLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{route.stops.length} mountain stops</span>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-xs text-slate-400">{activeRoute.subtitle}</p>
        </div>

        {/* Primary CTA */}
        <div className="mt-6 flex items-center gap-4">
          <button
            type="button"
            onClick={onStart}
            className="px-7 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-semibold text-base tracking-tight transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Start Route
          </button>
          <span className="text-xs text-slate-400 font-mono-num">
            Press Enter to depart
          </span>
        </div>
      </div>

      {/* Single Flat Control-Hint Line */}
      <div className="text-xs sm:text-sm text-slate-300/90 font-mono-num tracking-tight">
        WASD / Arrows Drive · Space Brake · B Retarder · G Gearbox · E Doors · C Camera · H Horn · Esc Pause
      </div>
    </div>
  );
};
