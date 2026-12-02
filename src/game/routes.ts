import type { RouteDefinition, RouteId } from './types';

export const ROUTES: RouteDefinition[] = [
  {
    id: 'pine-ridge',
    name: 'Pine Ridge Pass',
    subtitle: 'Forest climbs, a timber bridge, deceptive left-to-right hairpin, and gravel ridges.',
    difficulty: 'Scenic',
    lengthLabel: '1.3 km',
    maxGradeLabel: '10% grade',
    timeLimitSec: 300,
    skyTopHex: 0x3b76b8,
    skyHorizonHex: 0xe6c8a2,
    fogHex: 0xd8c3a5,
    fogDensity: 0.002,
    sunColorHex: 0xffe4b8,
    sunElevation: 26,
    sunAzimuth: 52,
    startY: 12,
    seed: 101,
    snowLine: 98,
    segments: [
      // Open valley departure — coach can accelerate cleanly up toward 75-80 km/h
      { type: 'straight', length: 145, grade: 0.03, halfWidth: 4.8 },
      { type: 'curve', radius: 62, angleDeg: 38, grade: 0.055, halfWidth: 4.7 },
      // Stop 1 area (~t=0.17): Cedar Creek Crossing
      { type: 'straight', length: 75, grade: 0.02, halfWidth: 4.8 },
      // Valley timber bridge across deep creek gorge
      { type: 'straight', length: 64, grade: 0.04, halfWidth: 4.4, structure: 'bridge', cliffDropSide: 1, cliffDropDepth: 28 },
      { type: 'straight', length: 48, grade: 0.07, halfWidth: 4.6 },
      // Signature deceptive pattern: long left sweep suddenly snapping into a tight RIGHT U-hairpin!
      {
        type: 'deceptive-hairpin',
        leadDirection: 'left',
        leadRadius: 56,
        leadAngleDeg: 74,
        transitionLength: 22,
        hairpinRadius: 17.5,
        hairpinAngleDeg: 172,
        exitLength: 60,
        grade: 0.085,
        halfWidth: 4.55,
        blind: false,
      },
      // Narrow forest cliff shelf with loose gravel patch
      { type: 'straight', length: 78, grade: 0.09, halfWidth: 4.05, surface: 'gravel', hazard: 'gravel', cliffDropSide: -1, cliffDropDepth: 22, rockWallSide: 1, rockWallHeight: 16 },
      { type: 'curve', radius: 42, angleDeg: -52, grade: 0.06, halfWidth: 4.4 },
      // Stop 2 area (~t=0.50): Timberline Meadow
      { type: 'straight', length: 72, grade: 0.02, halfWidth: 4.8 },
      // Forest S-bend climb
      { type: 's-bend', firstDirection: 'right', radius1: 30, angle1Deg: 64, radius2: 28, angle2Deg: 68, midStraight: 22, grade: 0.095, halfWidth: 4.4 },
      // Brief brisk descent with uneven forest pavement
      { type: 'straight', length: 110, grade: -0.085, halfWidth: 4.5, surface: 'uneven', hazard: 'uneven' },
      { type: 'curve', radius: 36, angleDeg: 58, grade: -0.04, halfWidth: 4.5 },
      // Stop 3 area (~t=0.77): Hawk Ridge Lookout
      { type: 'straight', length: 68, grade: 0.02, halfWidth: 4.8, cliffDropSide: 1, cliffDropDepth: 26 },
      // Final right-to-left climbing hairpin & summit push
      {
        type: 'deceptive-hairpin',
        leadDirection: 'right',
        leadRadius: 48,
        leadAngleDeg: 55,
        transitionLength: 20,
        hairpinRadius: 18.0,
        hairpinAngleDeg: 168,
        exitLength: 55,
        grade: 0.095,
        halfWidth: 4.55,
        blind: true,
      },
      { type: 'straight', length: 95, grade: 0.04, halfWidth: 4.8 },
    ],
    stops: [
      { id: 'pr-1', name: 'Cedar Creek Crossing', t: 0.165, waitingCount: 5, alightingCount: 0, hasSettlement: true },
      { id: 'pr-2', name: 'Timberline Meadow', t: 0.545, waitingCount: 6, alightingCount: 2 },
      { id: 'pr-3', name: 'Hawk Ridge Lookout', t: 0.775, waitingCount: 4, alightingCount: 3 },
      { id: 'pr-4', name: 'Pine Ridge Summit', t: 0.96, waitingCount: 0, alightingCount: 14, hasSettlement: true },
    ],
  },
  {
    id: 'eagle-switchback',
    name: "Eagle's Switchback",
    subtitle: 'Consecutive canyon switchbacks, blind rock-wall hairpins, mountain tunnel, and steep descents.',
    difficulty: 'Alpine',
    lengthLabel: '1.8 km',
    maxGradeLabel: '12% grade',
    timeLimitSec: 360,
    skyTopHex: 0x2c609c,
    skyHorizonHex: 0xf0be8e,
    fogHex: 0xdfb793,
    fogDensity: 0.0022,
    sunColorHex: 0xffd59e,
    sunElevation: 19,
    sunAzimuth: 70,
    startY: 16,
    seed: 247,
    snowLine: 112,
    segments: [
      // Fast lower canyon highway approach
      { type: 'straight', length: 155, grade: 0.04, halfWidth: 4.7 },
      { type: 'curve', radius: 55, angleDeg: -35, grade: 0.05, halfWidth: 4.6 },
      // Stop 1 area (~t=0.12): Lower Quarry Turn
      { type: 'straight', length: 70, grade: 0.02, halfWidth: 4.7 },
      // Deceptive right sweep into blind LEFT U-hairpin
      {
        type: 'deceptive-hairpin',
        leadDirection: 'right',
        leadRadius: 50,
        leadAngleDeg: 70,
        transitionLength: 20,
        hairpinRadius: 16.5,
        hairpinAngleDeg: 174,
        exitLength: 56,
        grade: 0.095,
        halfWidth: 4.4,
        blind: true,
        cliffDropDepth: 32,
      },
      // Narrow cliffside stretch with rock debris
      { type: 'straight', length: 82, grade: 0.08, halfWidth: 3.95, hazard: 'debris', cliffDropSide: 1, cliffDropDepth: 34, rockWallSide: -1, rockWallHeight: 24 },
      // 3 Consecutive Climbing Canyon Switchbacks
      {
        type: 'switchback-stack',
        count: 3,
        firstDirection: 'right',
        hairpinRadius: 17.5,
        straightLength: 66,
        grade: 0.095,
        halfWidth: 4.35,
        blind: true,
        cliffDropDepth: 34,
        hazard: 'rockfall',
      },
      // Stop 2 area (~t=0.45): West Cliff Switchback
      { type: 'straight', length: 74, grade: 0.02, halfWidth: 4.7 },
      // Arched Rock-Cut Mountain Tunnel
      { type: 'straight', length: 68, grade: 0.04, halfWidth: 4.25, structure: 'tunnel' },
      { type: 'curve', radius: 44, angleDeg: -48, grade: 0.06, halfWidth: 4.4 },
      // Stop 3 area (~t=0.58): Redstone Saddle
      { type: 'straight', length: 68, grade: 0.01, halfWidth: 4.7 },
      // Steep Canyon Descent (-11.5%) with Wet Patch + Emergency Gravel Escape Ramp!
      { type: 'straight', length: 92, grade: -0.115, halfWidth: 4.4, surface: 'wet', hazard: 'wet', cliffDropSide: -1, cliffDropDepth: 30 },
      { type: 'straight', length: 78, grade: -0.11, halfWidth: 4.5, escapeRamp: true, cliffDropSide: -1, cliffDropDepth: 28 },
      // Descending Left-to-Right Deceptive Hairpin (tests Retarder & brake management!)
      {
        type: 'deceptive-hairpin',
        leadDirection: 'left',
        leadRadius: 46,
        leadAngleDeg: 62,
        transitionLength: 22,
        hairpinRadius: 17.0,
        hairpinAngleDeg: 172,
        exitLength: 60,
        grade: -0.075,
        halfWidth: 4.4,
        blind: true,
      },
      // Stop 4 area (~t=0.80): Falcon Perch Station
      { type: 'straight', length: 72, grade: 0.02, halfWidth: 4.7 },
      // Final narrow cliff S-bend climb to Eagle Crest Terminal
      { type: 's-bend', firstDirection: 'left', radius1: 24, angle1Deg: 66, radius2: 24, angle2Deg: 66, midStraight: 20, grade: 0.11, halfWidth: 4.0, cliffDropSide: 1 },
      { type: 'straight', length: 96, grade: 0.05, halfWidth: 4.75 },
    ],
    stops: [
      { id: 'es-1', name: 'Lower Quarry Turn', t: 0.125, waitingCount: 5, alightingCount: 0, hasSettlement: true },
      { id: 'es-2', name: 'West Cliff Switchback', t: 0.545, waitingCount: 6, alightingCount: 2 },
      { id: 'es-3', name: 'Redstone Saddle', t: 0.646, waitingCount: 5, alightingCount: 3 },
      { id: 'es-4', name: 'Falcon Perch Station', t: 0.88, waitingCount: 4, alightingCount: 3 },
      { id: 'es-5', name: 'Eagle Crest Terminal', t: 0.965, waitingCount: 0, alightingCount: 16, hasSettlement: true },
    ],
  },
  {
    id: 'glacier-crest',
    name: 'Glacier Crest Run',
    subtitle: 'Four-tier glacier switchbacks, wet exposed ledges, foggy blind hairpins, and plunging descents.',
    difficulty: 'Summit',
    lengthLabel: '2.0 km',
    maxGradeLabel: '13% grade',
    timeLimitSec: 420,
    skyTopHex: 0x304d78,
    skyHorizonHex: 0xcbd9e6,
    fogHex: 0xc2d1df,
    fogDensity: 0.0026,
    sunColorHex: 0xfff1dc,
    sunElevation: 22,
    sunAzimuth: 38,
    startY: 22,
    seed: 519,
    snowLine: 92,
    segments: [
      // Valley launch -> Frost Valley Gate settlement
      { type: 'straight', length: 140, grade: 0.05, halfWidth: 4.6 },
      { type: 'curve', radius: 52, angleDeg: 32, grade: 0.06, halfWidth: 4.5 },
      // Stop 1 area (~t=0.10): Frost Valley Gate
      { type: 'straight', length: 68, grade: 0.02, halfWidth: 4.7 },
      // High Spruce Gorge Bridge
      { type: 'straight', length: 74, grade: 0.05, halfWidth: 4.3, structure: 'bridge', cliffDropSide: -1, cliffDropDepth: 36 },
      // Deceptive Left-Sweep -> Blind Foggy Tight RIGHT U-Hairpin!
      {
        type: 'deceptive-hairpin',
        leadDirection: 'left',
        leadRadius: 50,
        leadAngleDeg: 76,
        transitionLength: 20,
        hairpinRadius: 16.0,
        hairpinAngleDeg: 175,
        exitLength: 55,
        grade: 0.1,
        halfWidth: 4.25,
        surface: 'wet',
        blind: true,
        cliffDropDepth: 36,
        hazard: 'fog-corner',
      },
      // Wet narrow cliff road
      { type: 'straight', length: 85, grade: 0.08, halfWidth: 3.9, surface: 'wet', hazard: 'wet', cliffDropSide: 1, cliffDropDepth: 38, rockWallSide: -1, rockWallHeight: 26 },
      // Stop 2 area (~t=0.29): Spruce Gorge Overlook
      { type: 'straight', length: 68, grade: 0.02, halfWidth: 4.7 },
      // 4 Consecutive Glacier Switchbacks (the ultimate alpine climbing test!)
      {
        type: 'switchback-stack',
        count: 4,
        firstDirection: 'left',
        hairpinRadius: 16.5,
        straightLength: 64,
        grade: 0.105,
        halfWidth: 4.25,
        blind: true,
        cliffDropDepth: 38,
        hazard: 'debris',
      },
      // Stop 3 area (~t=0.55): Highline Snow Cabin
      { type: 'straight', length: 72, grade: 0.02, halfWidth: 4.7 },
      // Granite Summit Tunnel
      { type: 'straight', length: 76, grade: 0.03, halfWidth: 4.2, structure: 'tunnel' },
      // Active Rockfall Cliff Traverse
      { type: 'straight', length: 86, grade: -0.06, halfWidth: 4.05, surface: 'uneven', hazard: 'rockfall', cliffDropSide: 1, cliffDropDepth: 34, rockWallSide: -1, rockWallHeight: 28 },
      // Steep Plunging Glacier Descent (-12.5%) with Emergency Gravel Escape Ramp
      { type: 'straight', length: 98, grade: -0.125, halfWidth: 4.35, surface: 'wet', hazard: 'wet', cliffDropSide: 1, cliffDropDepth: 36 },
      { type: 'straight', length: 76, grade: -0.115, halfWidth: 4.45, escapeRamp: true, cliffDropSide: 1, cliffDropDepth: 34 },
      // Tight Descending U-Hairpin out of the plunge
      {
        type: 'deceptive-hairpin',
        leadDirection: 'right',
        leadRadius: 46,
        leadAngleDeg: 64,
        transitionLength: 20,
        hairpinRadius: 16.2,
        hairpinAngleDeg: 174,
        exitLength: 56,
        grade: -0.075,
        halfWidth: 4.3,
        surface: 'wet',
        blind: true,
        hazard: 'fog-corner',
      },
      // Stop 4 area (~t=0.82): Cloudbreak Pass
      { type: 'straight', length: 68, grade: 0.02, halfWidth: 4.7 },
      // Exposed Gravel Snow-Ridge S-Bend Climb (+12.5%) to Observatory
      { type: 's-bend', firstDirection: 'right', radius1: 23, angle1Deg: 68, radius2: 23, angle2Deg: 70, midStraight: 22, grade: 0.125, halfWidth: 3.9, surface: 'gravel', hazard: 'gravel', cliffDropSide: -1 },
      { type: 'straight', length: 98, grade: 0.06, halfWidth: 4.75 },
    ],
    stops: [
      { id: 'gc-1', name: 'Frost Valley Gate', t: 0.102, waitingCount: 6, alightingCount: 0, hasSettlement: true },
      { id: 'gc-2', name: 'Spruce Gorge Overlook', t: 0.312, waitingCount: 5, alightingCount: 2 },
      { id: 'gc-3', name: 'Highline Snow Cabin', t: 0.604, waitingCount: 6, alightingCount: 3, hasSettlement: true },
      { id: 'gc-4', name: 'Cloudbreak Pass', t: 0.892, waitingCount: 4, alightingCount: 4 },
      { id: 'gc-5', name: 'Glacier Observatory', t: 0.965, waitingCount: 0, alightingCount: 16, hasSettlement: true },
    ],
  },
];

export function getRouteById(id: RouteId): RouteDefinition {
  return ROUTES.find((r) => r.id === id) ?? ROUTES[0];
}
