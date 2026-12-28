/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Play, Wrench, Settings, RotateCcw } from 'lucide-react';
import { RidestarEngine } from './game/engine';
import {
  DEFAULT_CUSTOMIZATION,
  DEFAULT_SETTINGS,
  HudSnapshot,
  ShopDefinition,
} from './game/types';
import { Hud } from './components/Hud';
import { GarageModal } from './components/GarageModal';
import { SettingsModal } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { MapModal } from './components/MapModal';

const INITIAL_HUD: HudSnapshot = {
  started: false,
  paused: false,
  inGarage: false,
  playerMode: 'driving',
  enteringBus: false,
  rideState: null,
  engineOn: false,
  speedKmh: 0,
  rpm: 0,
  gear: '1',
  handbrake: false,
  doorsOpen: false,
  headlights: 'low',
  indicator: 'off',
  wipersOn: false,
  fuel: 88,
  engineTemp: 76,
  busHealth: 100,
  stamina: 100,
  isRunning: false,
  money: 2500,
  passengersOnBoard: 0,
  maxPassengers: 24,
  currentDestination: 'Edappally Junction',
  nearestStopName: 'Kochi Bus Terminal',
  nearestStopDist: 10,
  nearBusDoor: false,
  nearShopCounter: null,
  insideShopName: null,
  cameraMode: 'chase',
  weatherPhase: 'summer',
  timeOfDayLabel: 'Summer Day',
  zoneLabel: 'NH 66 Kerala Corridor',
  wrongSideWarning: false,
  overspeedWarning: false,
  redLightWarning: false,
  accidentWarning: false,
  onDirtRoad: false,
  nearFuelBay: null,
  nearTollName: null,
  trafficLightState: null,
  steeringAngle: 0,
  fps: 60,
  toasts: [],
  minimap: {
    busX: -3.8,
    busZ: 56,
    busYaw: 0,
    playerX: -3.8,
    playerZ: 56,
    playerMode: 'driving',
    nextStopId: 'kochi_terminal',
    traffic: [],
  },
  isTiltSupported: false,
  busInSnowZone: false,
  activeModName: null,
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class GameErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected simulator error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 bg-[#0b1116] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111921] border border-red-500/40 rounded-xl p-6 space-y-3">
            <h1 className="font-display text-2xl font-bold text-red-400">RIDESTAR Error</h1>
            <p className="text-sm text-slate-300">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-amber-500 text-slate-950 font-semibold rounded-lg text-sm cursor-pointer"
            >
              Reload Simulator
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RidestarApp() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RidestarEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [garageOpen, setGarageOpen] = useState<{ open: boolean; tab: 'customize' | 'mods' }>({
    open: false,
    tab: 'customize',
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [activeShop, setActiveShop] = useState<ShopDefinition | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new RidestarEngine(
      mount,
      (snapshot) => setHud(snapshot),
      (errMsg) => setFatalError(errMsg)
    );
    engineRef.current = engine;

    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);

    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      engineRef.current?.pushToast('Fullscreen', 'Fullscreen mode is restricted by this browser.', 'info');
    }
  };

  const openGarage = (tab: 'customize' | 'mods' = 'customize') => {
    setSettingsOpen(false);
    setMapOpen(false);
    setActiveShop(null);
    setGarageOpen({ open: true, tab });
    engineRef.current?.setGarageOpen(true);
  };

  const closeGarage = () => {
    setGarageOpen((prev) => ({ ...prev, open: false }));
    engineRef.current?.setGarageOpen(false);
    if (!hud.started) {
      engineRef.current?.startGame();
    }
  };

  const save = engineRef.current?.getSaveData();

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b1116]">
      {/* Isolated WebGL canvas mount */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* Fatal WebGL error fallback (never a blank screen!) */}
      {fatalError && (
        <div className="fixed inset-0 z-50 bg-[#0b1116]/95 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111921] border border-red-500/40 rounded-xl p-6 space-y-3 text-slate-100">
            <h1 className="font-display text-2xl font-bold text-red-400">
              Unable to Launch 3D World
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">{fatalError}</p>
            <p className="text-xs text-slate-400">
              {/webgl|context/i.test(fatalError)
                ? 'Make sure WebGL hardware acceleration is enabled in your browser settings and reload the page.'
                : 'Try reloading the page. If this keeps happening, clear cached site data and reload.'}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-amber-500 text-slate-950 font-semibold rounded-lg text-sm cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Title Overlay directly over live animated Kerala 3D world */}
      {!hud.started && !garageOpen.open && !fatalError && (
        <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-10">
          <div className="bg-gradient-to-b from-black/55 to-transparent fixed inset-x-0 top-0 h-32 pointer-events-none" />
          <div className="bg-gradient-to-t from-black/75 via-black/35 to-transparent fixed inset-x-0 bottom-0 h-56 pointer-events-none" />

          <div className="relative z-10 flex items-center justify-between">
            <div className="font-display text-xl sm:text-2xl font-bold tracking-wider text-white">
              RIDESTAR
            </div>
            <div className="text-xs text-slate-200/90">
              Kerala · Left-Hand Traffic · Open World
            </div>
          </div>

          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="max-w-lg space-y-2">
              <h1 className="font-display text-4xl sm:text-6xl font-bold text-white tracking-tight leading-none text-balance">
                Drive Kerala.
              </h1>
              <p className="text-sm sm:text-base text-slate-200/90 max-w-md leading-relaxed">
                Explore town avenues, backwater bridges, enterable tea shops, and misty Munnar hills with authentic Indian left-hand traffic.
              </p>
            </div>

            <div className="pointer-events-auto flex items-center gap-3 shrink-0">
              <button
                onClick={() => openGarage('customize')}
                className="flex items-center gap-2 px-4 py-3 rounded-xl bg-[#0c1218]/90 hover:bg-[#1a2430] border border-white/15 text-slate-100 font-semibold text-sm cursor-pointer transition-colors"
              >
                <Wrench className="w-4 h-4 text-amber-400" />
                <span>Garage</span>
              </button>
              <button
                onClick={() => setSettingsOpen(true)}
                className="p-3 rounded-xl bg-[#0c1218]/90 hover:bg-[#1a2430] border border-white/15 text-slate-100 cursor-pointer transition-colors"
                title="Settings"
              >
                <Settings className="w-5 h-5" />
              </button>
              <button
                onClick={() => engineRef.current?.startGame()}
                className="flex items-center gap-2 px-7 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base tracking-wide cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Drive Now</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Driving & Walking HUD */}
      {hud.started && !garageOpen.open && !fatalError && (
        <Hud
          hud={hud}
          engine={engineRef.current}
          controlMode={save?.settings.controlMode ?? DEFAULT_SETTINGS.controlMode}
          showMinimap={save?.settings.showMinimap ?? true}
          showFps={save?.settings.showFps ?? false}
          isFullscreen={isFullscreen}
          onToggleFullscreen={() => void toggleFullscreen()}
          onOpenGarage={openGarage}
          onOpenMap={() => {
            setSettingsOpen(false);
            setActiveShop(null);
            setMapOpen(true);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenShop={() => {
            if (hud.nearShopCounter) setActiveShop(hud.nearShopCounter);
          }}
        />
      )}

      {/* Pause Overlay */}
      {hud.paused && !settingsOpen && !garageOpen.open && (
        <div className="pointer-events-auto fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-4">
          <div className="bg-[#0e151d] border border-white/12 rounded-xl w-full max-w-xs p-6 space-y-3 text-center">
            <h2 className="font-display text-2xl font-bold text-white">Paused</h2>
            <p className="text-xs text-slate-400">{hud.zoneLabel} · ₹{hud.money.toLocaleString('en-IN')}</p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                onClick={() => engineRef.current?.togglePause()}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                Resume Driving
              </button>
              <button
                onClick={() => openGarage('customize')}
                className="w-full py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm cursor-pointer"
              >
                Open Garage & Mods
              </button>
              <button
                onClick={() => setSettingsOpen(true)}
                className="w-full py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm cursor-pointer"
              >
                Settings & Fines Log
              </button>
              <button
                onClick={() => {
                  engineRef.current?.teleportToBus();
                  engineRef.current?.togglePause();
                }}
                className="w-full py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Bus to Terminal</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3D Garage & Bus Mod Manager Drawer */}
      {garageOpen.open && engineRef.current && (
        <GarageModal
          initialTab={garageOpen.tab}
          engine={engineRef.current}
          customization={save?.customization ?? DEFAULT_CUSTOMIZATION}
          onClose={closeGarage}
        />
      )}

      {/* Settings & Traffic Violation History Modal */}
      {settingsOpen && engineRef.current && (
        <SettingsModal
          engine={engineRef.current}
          settings={save?.settings ?? DEFAULT_SETTINGS}
          violations={save?.violations ?? []}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Enterable Shop Counter Modal */}
      {activeShop && (
        <ShopModal
          shop={activeShop}
          money={hud.money}
          onBuy={(item) => engineRef.current?.purchaseShopItem(item)}
          onClose={() => setActiveShop(null)}
        />
      )}

      {/* Interactive Kerala Map & Taxi/Auto Ride Picker */}
      {mapOpen && engineRef.current && (
        <MapModal
          engine={engineRef.current}
          hud={hud}
          onClose={() => setMapOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <GameErrorBoundary>
      <RidestarApp />
    </GameErrorBoundary>
  );
}
