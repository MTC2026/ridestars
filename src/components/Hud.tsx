import React, { useEffect, useRef } from 'react';
import {
  Camera,
  DoorOpen,
  Footprints,
  Fuel,
  Gauge,
  Hand,
  Lightbulb,
  MapPin,
  Maximize2,
  Minimize2,
  Pause,
  Power,
  Settings,
  Store,
  Volume2,
  Wrench,
  CloudRain,
  Car,
} from 'lucide-react';
import { ControlMode, HudSnapshot } from '../game/types';
import { RidestarEngine } from '../game/engine';
import {
  BUS_STOPS,
  CHURAM_ACCIDENT_POS,
  CHURAM_SAMPLES,
  FUEL_BAYS,
  RING_COORD,
  RIVER_CENTER_X,
  SHOPS,
  TOLL_GATE_POS,
} from '../game/worldData';

interface HudProps {
  hud: HudSnapshot;
  engine: RidestarEngine | null;
  controlMode: ControlMode;
  showMinimap: boolean;
  showFps: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenGarage: (tab?: 'customize' | 'mods') => void;
  onOpenMap: () => void;
  onOpenSettings: () => void;
  onOpenShop: () => void;
}

export const Hud: React.FC<HudProps> = ({
  hud,
  engine,
  controlMode,
  showMinimap,
  showFps,
  isFullscreen,
  onToggleFullscreen,
  onOpenGarage,
  onOpenMap,
  onOpenSettings,
  onOpenShop,
}) => {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const wheelAngleRef = useRef(0);
  const wheelDraggingRef = useRef(false);
  const wheelStartAngleRef = useRef(0);

  // Draw crisp minimap canvas
  useEffect(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas || !showMinimap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const scale = w / 1080; // shows entire expanded Kerala world (+-540m)
    const toX = (wx: number) => w / 2 + wx * scale;
    const toY = (wz: number) => h / 2 + wz * scale;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#182b1f';
    ctx.fillRect(0, 0, w, h);

    // Munnar high-range snow tint (NW)
    ctx.fillStyle = 'rgba(220,235,248,0.22)';
    ctx.beginPath();
    ctx.arc(toX(-220), toY(-220), 115 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Sabarimala Western Ghats ridge (SW)
    ctx.fillStyle = 'rgba(34,85,48,0.65)';
    ctx.beginPath();
    ctx.arc(toX(-380), toY(350), 155 * scale, 0, Math.PI * 2);
    ctx.fill();

    // River backwaters
    ctx.fillStyle = '#1b5f6e';
    ctx.fillRect(toX(RIVER_CENTER_X - 17), 0, 34 * scale, h);

    // Huge Cochin Intl Airport apron, main runway & parallel taxiway (NE)
    ctx.fillStyle = '#334155';
    ctx.fillRect(toX(278), toY(-322), 236 * scale, 202 * scale);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(toX(292), toY(-286), 208 * scale, 8 * scale);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(toX(302), toY(-248), 186 * scale, 4 * scale);

    // Kaloor International Stadium bowl (SE)
    ctx.fillStyle = '#2d7a36';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(toX(196), toY(262), 46 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Non-tarred mud / laterite adventure roads (amber-brown dashed)
    ctx.save();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(toX(-292), toY(-180));
    ctx.lineTo(toX(-292), toY(118));
    ctx.moveTo(toX(-296), toY(-180));
    ctx.lineTo(toX(-178), toY(-180));
    ctx.moveTo(toX(0), toY(310));
    ctx.lineTo(toX(312), toY(310));
    ctx.moveTo(toX(310), toY(178));
    ctx.lineTo(toX(310), toY(312));
    ctx.stroke();
    ctx.restore();

    // Road network
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(-235));
    ctx.lineTo(toX(0), toY(365));
    ctx.moveTo(toX(-220), toY(0));
    ctx.lineTo(toX(320), toY(0));
    ctx.moveTo(toX(-RING_COORD), toY(-RING_COORD));
    ctx.lineTo(toX(300), toY(-RING_COORD));
    ctx.moveTo(toX(-RING_COORD), toY(RING_COORD));
    ctx.lineTo(toX(320), toY(RING_COORD));
    ctx.moveTo(toX(310), toY(0));
    ctx.lineTo(toX(310), toY(180));
    ctx.moveTo(toX(-292), toY(115));
    ctx.lineTo(toX(-180), toY(115));
    ctx.stroke();

    // Ring vertical roads
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(toX(-RING_COORD), toY(-RING_COORD));
    ctx.lineTo(toX(-RING_COORD), toY(RING_COORD));
    ctx.moveTo(toX(RING_COORD), toY(-RING_COORD));
    ctx.lineTo(toX(RING_COORD), toY(RING_COORD));
    ctx.stroke();

    // Tunnels (dark gray blocks)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(toX(218), toY(-184), 28 * scale, 8 * scale);
    ctx.fillRect(toX(-296), toY(-46), 8 * scale, 30 * scale);

    // Winding Sabarimala Churam mountain road (amber highlight!)
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    CHURAM_SAMPLES.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.stroke();

    // Toll Gate bar
    ctx.fillStyle = '#facc15';
    ctx.fillRect(toX(TOLL_GATE_POS.x) - 1.5, toY(TOLL_GATE_POS.z) - 3, 3, 6);

    // Churam accident marker
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(toX(CHURAM_ACCIDENT_POS.x), toY(CHURAM_ACCIDENT_POS.z), 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Drive-in Fuel Bays (orange squares)
    ctx.fillStyle = '#f97316';
    for (const fb of FUEL_BAYS) {
      ctx.fillRect(toX(fb.x) - 2, toY(fb.z) - 2, 4, 4);
    }

    // Mosque (emerald) & Church (sky)
    ctx.fillStyle = '#10b981';
    ctx.fillRect(toX(62) - 2, toY(-96) - 2, 4, 4);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(toX(-62) - 2, toY(118) - 2, 4, 4);

    // Shops (small amber dots)
    ctx.fillStyle = '#f59e0b';
    for (const s of SHOPS) {
      ctx.fillRect(toX(s.x) - 0.9, toY(s.z) - 0.9, 1.8, 1.8);
    }

    // Hospitals (red cross markers)
    ctx.fillStyle = '#ef4444';
    for (const [hx, hz] of [[38, -62], [34, 256], [254, -148]]) {
      ctx.fillRect(toX(hx) - 2, toY(hz) - 0.8, 4, 1.6);
      ctx.fillRect(toX(hx) - 0.8, toY(hz) - 2, 1.6, 4);
    }

    // Bus stops (cyan circles)
    for (const st of BUS_STOPS) {
      const isNext = st.id === hud.minimap.nextStopId;
      ctx.fillStyle = isNext ? '#38bdf8' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(toX(st.x), toY(st.z), isNext ? 2.8 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Traffic dots
    ctx.fillStyle = 'rgba(248,250,252,0.55)';
    for (const tv of hud.minimap.traffic) {
      ctx.fillRect(toX(tv.x) - 0.7, toY(tv.z) - 0.7, 1.4, 1.4);
    }

    // Player bus directional arrow
    const px = toX(hud.minimap.playerMode === 'driving' ? hud.minimap.busX : hud.minimap.playerX);
    const py = toY(hud.minimap.playerMode === 'driving' ? hud.minimap.busZ : hud.minimap.playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-hud.minimap.busYaw);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(4, 4);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [hud.minimap, showMinimap]);

  // Steering wheel touch/pointer handlers
  const handleWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!engine || !wheelRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    wheelDraggingRef.current = true;
    const rect = wheelRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    wheelStartAngleRef.current = Math.atan2(e.clientY - cy, e.clientX - cx) - wheelAngleRef.current;
    engine.touchInput.useDirectSteer = true;
  };

  const handleWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!wheelDraggingRef.current || !engine || !wheelRef.current) return;
    const rect = wheelRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let ang = Math.atan2(e.clientY - cy, e.clientX - cx) - wheelStartAngleRef.current;
    ang = Math.max(-1.6, Math.min(1.6, ang));
    wheelAngleRef.current = ang;
    engine.touchInput.wheelSteer = ang / 1.6;
    wheelRef.current.style.transform = `rotate(${ang}rad)`;
  };

  const handleWheelUp = () => {
    if (!engine) return;
    wheelDraggingRef.current = false;
    wheelAngleRef.current = 0;
    engine.touchInput.wheelSteer = 0;
    engine.touchInput.useDirectSteer = false;
    if (wheelRef.current) wheelRef.current.style.transform = 'rotate(0rad)';
  };

  const pressKey = (field: 'throttle' | 'brake' | 'steerLeft' | 'steerRight' | 'handbrake' | 'horn' | 'run', down: boolean) => {
    if (!engine) return;
    if (field === 'handbrake' || field === 'horn' || field === 'run') {
      engine.touchInput[field] = down;
    } else {
      engine.touchInput[field] = down ? 1 : 0;
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-4 select-none">
      {/* TOP BAR */}
      <div className="flex items-start justify-between gap-2">
        {/* Left: Money, Passengers & Unboxed Location Metadata */}
        <div className="pointer-events-auto flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-[#0c1218]/88 border border-white/10 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm w-fit max-w-full">
            <span className="font-display font-bold text-amber-400 tabular-nums whitespace-nowrap">
              ₹{hud.money.toLocaleString('en-IN')}
            </span>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span className="text-slate-200 tabular-nums whitespace-nowrap">
              {hud.passengersOnBoard}/{hud.maxPassengers} pax
            </span>
            <span className="hidden sm:inline text-white/25" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-slate-300 whitespace-nowrap">
              {hud.zoneLabel}
            </span>
            <span className="hidden md:inline text-white/25" aria-hidden="true">·</span>
            <span className="hidden md:inline text-slate-400 whitespace-nowrap">
              {hud.timeOfDayLabel}
            </span>
            {showFps && (
              <>
                <span className="text-white/25" aria-hidden="true">·</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">{hud.fps} fps</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-200/90 bg-[#0c1218]/78 rounded-md px-2.5 py-1 w-fit max-w-[calc(100vw-20px)] whitespace-nowrap">
            <span className="shrink-0 text-slate-400">Next:</span>
            <span className="font-semibold text-white truncate max-w-[44vw] sm:max-w-[260px]">
              {hud.nearestStopName}
            </span>
            <span className="text-white/30 shrink-0" aria-hidden="true">·</span>
            <span className="tabular-nums text-amber-300 shrink-0">{hud.nearestStopDist}m</span>
          </div>
          {hud.trafficLightState && (
            <div className="bg-[#0c1218]/88 border border-white/15 rounded-md px-2.5 py-1 w-fit flex items-center gap-2 text-xs">
              <span className="text-slate-300">Signal</span>
              <span
                className={`font-semibold uppercase ${
                  hud.trafficLightState === 'red'
                    ? 'text-red-400'
                    : hud.trafficLightState === 'amber'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              >
                {hud.trafficLightState}
              </span>
            </div>
          )}
        </div>

        {/* Right: Quick action buttons + Minimap */}
        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
            <button
              onClick={onOpenMap}
              title="Map & Taxi / Auto Rides"
              className="touch-control flex items-center gap-1.5 bg-[#0c1218]/88 hover:bg-[#1a2430] border border-emerald-400/35 text-emerald-200 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Map / Taxi</span>
            </button>
            <button
              onClick={() => onOpenGarage('customize')}
              title="Garage"
              className="touch-control flex items-center gap-1.5 bg-[#0c1218]/88 hover:bg-[#1a2430] border border-white/10 text-slate-100 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Garage</span>
            </button>
            <button
              onClick={() => onOpenGarage('mods')}
              title="Bus Mods"
              className="touch-control flex items-center gap-1.5 bg-[#0c1218]/88 hover:bg-[#1a2430] border border-white/10 text-slate-100 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Gauge className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Mods</span>
            </button>
            <button
              onClick={onOpenSettings}
              title="Settings"
              className="touch-control bg-[#0c1218]/88 hover:bg-[#1a2430] border border-white/10 text-slate-100 rounded-lg p-2 transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              className="touch-control bg-[#0c1218]/88 hover:bg-[#1a2430] border border-white/10 text-slate-100 rounded-lg p-2 transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              onClick={() => engine?.togglePause()}
              title="Pause"
              className="touch-control bg-[#0c1218]/88 hover:bg-[#1a2430] border border-white/10 text-slate-100 rounded-lg p-2 transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          {showMinimap && (
            <div className="hidden sm:block overflow-hidden rounded-lg border border-white/15 bg-[#0c1218]/90">
              <canvas ref={mapCanvasRef} width={132} height={132} className="block" />
            </div>
          )}
        </div>
      </div>

      {/* CENTER: Active Warnings & Toasts (only rendered when triggered) */}
      <div className="flex flex-col items-center gap-1.5 my-auto pointer-events-none">
        {hud.wrongSideWarning && (
          <div className="bg-red-900/92 border border-red-400/50 text-red-50 px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold">
            Wrong-Side Driving — Keep LEFT (Indian Road Rule)
          </div>
        )}
        {hud.overspeedWarning && (
          <div className="bg-amber-900/92 border border-amber-400/50 text-amber-50 px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold">
            Town Speed Limit 60 km/h — Slow Down
          </div>
        )}
        {hud.accidentWarning && (
          <div className="bg-red-900/92 border border-orange-400/60 text-amber-50 px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold">
            Churam Accident Ahead — Slow Down &amp; Keep Left
          </div>
        )}
        {hud.nearTollName && (
          <div className="bg-sky-950/92 border border-amber-400/50 text-amber-100 px-3.5 py-1 rounded-md text-xs font-medium">
            {hud.nearTollName} · Barrier Auto-Lifts (₹50)
          </div>
        )}
        {hud.onDirtRoad && !hud.accidentWarning && (
          <div className="bg-amber-950/88 border border-amber-600/50 text-amber-200 px-3 py-1 rounded-md text-xs">
            Unpaved Mud Road — Rough Surface
          </div>
        )}
        {hud.insideShopName && hud.playerMode === 'walking' && (
          <div className="bg-[#0c1218]/88 border border-amber-400/40 text-amber-200 px-3 py-1 rounded-md text-xs">
            Inside {hud.insideShopName}
          </div>
        )}
        {hud.toasts.slice(0, 2).map((t) => (
          <div
            key={t.id}
            className={`px-3.5 py-1.5 rounded-lg border text-xs sm:text-sm text-center max-w-sm ${
              t.kind === 'fine'
                ? 'bg-red-950/92 border-red-500/60 text-red-100'
                : t.kind === 'reward'
                ? 'bg-emerald-950/92 border-emerald-500/60 text-emerald-100'
                : t.kind === 'safe'
                ? 'bg-sky-950/92 border-sky-500/60 text-sky-100'
                : t.kind === 'warning'
                ? 'bg-amber-950/92 border-amber-500/60 text-amber-100'
                : 'bg-[#0c1218]/92 border-white/15 text-slate-100'
            }`}
          >
            <span className="font-semibold">{t.title}:</span> {t.message}
          </div>
        ))}
      </div>

      {/* ACTIVE LIVE RIDE BAR (Taxi ₹5 / Auto ₹3) — slim & unobstructed */}
      {hud.rideState?.active && (
        <div className="pointer-events-auto mx-auto mb-2 w-full max-w-md bg-[#0c1218]/92 border border-amber-400/45 rounded-xl px-3.5 py-2.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <Car className={`w-4 h-4 shrink-0 ${hud.rideState.mode === 'taxi' ? 'text-amber-400' : 'text-emerald-400'}`} />
              <span className="font-display font-bold text-white whitespace-nowrap">
                {hud.rideState.mode === 'taxi' ? 'Kerala Taxi' : 'Auto Ride'}
              </span>
              <span className="text-white/30">→</span>
              <span className="text-amber-200 font-medium truncate">
                {hud.rideState.destinationName}
              </span>
            </div>
            <button
              onClick={() => engine?.skipRide()}
              className="touch-control shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer whitespace-nowrap"
            >
              Arrive Now
            </button>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${hud.rideState.mode === 'taxi' ? 'bg-amber-400' : 'bg-emerald-400'}`}
                style={{ width: `${Math.min(100, Math.round(hud.rideState.progress * 100))}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-slate-300 tabular-nums shrink-0">
              {Math.round(hud.rideState.progress * 100)}% · {hud.rideState.etaSec}s
            </span>
          </div>
        </div>
      )}

      {/* BOARDING BUS ANIMATION PILL */}
      {hud.enteringBus && (
        <div className="mx-auto mb-3 bg-[#0c1218]/90 border border-emerald-400/50 text-emerald-200 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold flex items-center gap-2">
          <Footprints className="w-4 h-4 text-emerald-400" />
          <span>Boarding bus…</span>
        </div>
      )}

      {/* CONTEXTUAL WALK / DRIVE-IN REFUEL / SHOP ACTION PROMPTS */}
      {!hud.rideState?.active && !hud.enteringBus && (
        <div className="flex flex-col items-center gap-2 mb-1.5">
          {hud.nearFuelBay && hud.playerMode === 'driving' && (
            <div className="pointer-events-auto flex items-center gap-1.5 bg-[#0c1218]/92 border border-amber-400/50 rounded-xl px-3 py-2 text-xs">
              <Fuel className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-slate-100 font-semibold hidden sm:inline mr-1">
                {hud.nearFuelBay.name}
              </span>
              <button
                onClick={() => engine?.quickRefuel(false)}
                className="touch-control bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-amber-200 font-semibold px-2.5 py-1.5 rounded-lg cursor-pointer whitespace-nowrap"
              >
                +25% ₹220
              </button>
              <button
                onClick={() => engine?.quickRefuel(true)}
                className="touch-control bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-2.5 py-1.5 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Full ₹580
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hud.nearShopCounter && hud.playerMode === 'walking' && (
              <button
                onClick={onOpenShop}
                className="pointer-events-auto touch-control flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-2 rounded-lg text-sm cursor-pointer"
              >
                <Store className="w-4 h-4" />
                <span>Open {hud.nearShopCounter.name}</span>
              </button>
            )}
            {hud.nearBusDoor && hud.playerMode === 'walking' && (
              <button
                onClick={() => engine?.toggleEnterExitBus()}
                className="pointer-events-auto touch-control flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2 rounded-lg text-sm cursor-pointer"
              >
                <Footprints className="w-4 h-4" />
                <span>Enter Bus (F)</span>
              </button>
            )}
            {hud.playerMode === 'walking' && (
              <button
                onClick={onOpenMap}
                className="pointer-events-auto touch-control flex items-center gap-2 bg-[#0c1218]/92 hover:bg-[#1a2430] border border-amber-400/50 text-amber-200 font-semibold px-3.5 py-2 rounded-lg text-xs sm:text-sm cursor-pointer"
              >
                <Car className="w-4 h-4 text-amber-400" />
                <span>Taxi ₹5 / Map ₹3</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* BOTTOM CONTROLS & INSTRUMENT CLUSTER */}
      {!hud.rideState?.active && !hud.enteringBus && (
      <div className="flex flex-col gap-2 w-full sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        {/* MOBILE ROW 1: Compact full-width instrument bar */}
        <div className="sm:hidden pointer-events-auto flex flex-col gap-1.5 bg-[#0c1218]/90 border border-white/10 rounded-xl px-2.5 py-1.5 w-full">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            <button
              onClick={() => engine?.toggleEngine()}
              title="Start / Stop Engine (E)"
              className={`touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                hud.engineOn
                  ? 'bg-emerald-600/25 border-emerald-400/50 text-emerald-300'
                  : 'bg-red-950/60 border-red-400/40 text-red-300'
              }`}
            >
              <Power className="w-3 h-3" />
              <span>{hud.engineOn ? 'On' : 'Start'}</span>
            </button>
            <button
              onClick={() => engine?.cycleCamera()}
              title="Switch Camera (C)"
              className="touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-white/5 hover:bg-white/12 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span className="capitalize">{hud.cameraMode}</span>
            </button>
            <button
              onClick={() => engine?.toggleDoors()}
              title="Open / Close Doors (O)"
              className={`touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border whitespace-nowrap shrink-0 cursor-pointer ${
                hud.doorsOpen
                  ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-200'
              }`}
            >
              <DoorOpen className="w-3 h-3" />
              <span>Doors</span>
            </button>
            <button
              onClick={() => engine?.cycleHeadlights()}
              title="Headlights (L)"
              className={`touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border whitespace-nowrap shrink-0 cursor-pointer ${
                hud.headlights !== 'off'
                  ? 'bg-amber-500/25 border-amber-400/40 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              <Lightbulb className="w-3 h-3" />
            </button>
            <button
              onClick={() => engine?.toggleEnterExitBus()}
              title="Exit / Enter Bus (F)"
              className="touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-white/10 hover:bg-white/20 border border-white/15 text-white whitespace-nowrap shrink-0 cursor-pointer ml-auto"
            >
              <Footprints className="w-3 h-3" />
              <span>{hud.playerMode === 'driving' ? 'Exit' : 'Enter'}</span>
            </button>
          </div>
          {hud.playerMode === 'driving' && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-1 shrink-0">
                <span className="font-display text-2xl font-bold text-white tabular-nums leading-none">
                  {Math.round(hud.speedKmh)}
                </span>
                <span className="text-[10px] text-slate-400 uppercase">km/h</span>
              </div>
              <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-md px-2 py-0.5 shrink-0">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Auto
                </span>
                <span className="font-mono font-bold text-amber-400 text-xs tabular-nums min-w-5 text-center">
                  {hud.gear === 'R' ? 'R' : hud.gear === 'N' ? 'N' : `D${hud.gear}`}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-300 tabular-nums shrink-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Fuel</span>
                  <div className="h-1.5 w-10 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${hud.fuel < 20 ? 'bg-red-500' : 'bg-amber-400'}`}
                      style={{ width: `${Math.round(hud.fuel)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* LEFT + RIGHT on mobile row 2; flanked around CENTER dock on sm+ */}
        <div className="flex items-end justify-between gap-2 w-full sm:contents">
          {/* LEFT: Steering / Walk Movement Controls */}
          <div className="pointer-events-auto flex items-end gap-2 shrink-0 sm:order-1">
            {hud.playerMode === 'driving' && controlMode === 'wheel' ? (
              <div
                ref={wheelRef}
                onPointerDown={handleWheelDown}
                onPointerMove={handleWheelMove}
                onPointerUp={handleWheelUp}
                onPointerCancel={handleWheelUp}
                className="touch-control w-24 h-24 sm:w-32 sm:h-32 rounded-full border-[8px] sm:border-[10px] border-slate-800 bg-[#0c1218]/65 flex items-center justify-center relative cursor-grab active:cursor-grabbing"
              >
                <div className="w-full h-2.5 bg-slate-700" />
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-amber-500 border-2 border-slate-950 absolute flex items-center justify-center text-[9px] font-bold text-slate-950">
                  RS
                </div>
                <div className="w-2.5 h-3 bg-red-500 absolute -top-2.5 rounded-sm" />
              </div>
            ) : hud.playerMode === 'driving' && controlMode === 'tilt' ? (
              <div className="flex flex-col gap-1.5 bg-[#0c1218]/88 border border-white/10 rounded-lg p-2.5 text-xs">
                <span className="text-slate-300">Tilt Steer</span>
                <button
                  onClick={() => engine?.calibrateTilt()}
                  className="touch-control bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 px-3 py-1.5 rounded-md font-medium cursor-pointer"
                >
                  Calibrate
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  onPointerDown={() => pressKey('steerLeft', true)}
                  onPointerUp={() => pressKey('steerLeft', false)}
                  onPointerLeave={() => pressKey('steerLeft', false)}
                  onPointerCancel={() => pressKey('steerLeft', false)}
                  className="touch-control w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-[#0c1218]/85 active:bg-amber-500 active:text-slate-950 border border-white/15 text-slate-100 font-display text-lg sm:text-xl font-bold flex items-center justify-center cursor-pointer"
                >
                  ◀
                </button>
                <button
                  onPointerDown={() => pressKey('steerRight', true)}
                  onPointerUp={() => pressKey('steerRight', false)}
                  onPointerLeave={() => pressKey('steerRight', false)}
                  onPointerCancel={() => pressKey('steerRight', false)}
                  className="touch-control w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-[#0c1218]/85 active:bg-amber-500 active:text-slate-950 border border-white/15 text-slate-100 font-display text-lg sm:text-xl font-bold flex items-center justify-center cursor-pointer"
                >
                  ▶
                </button>
              </div>
            )}
          </div>

          {/* RIGHT: Pedals (Brake / Gas / Handbrake / Horn) OR Walk/Run */}
          <div className="pointer-events-auto flex items-end gap-1.5 shrink-0 sm:order-3">
            {hud.playerMode === 'driving' ? (
              <>
                <div className="flex flex-col gap-1">
                  <button
                    onPointerDown={() => pressKey('horn', true)}
                    onPointerUp={() => pressKey('horn', false)}
                    onPointerLeave={() => pressKey('horn', false)}
                    onPointerCancel={() => pressKey('horn', false)}
                    title="Air Horn (H)"
                    className="touch-control w-10 h-9 sm:w-11 sm:h-10 rounded-lg bg-[#0c1218]/85 active:bg-amber-500 active:text-slate-950 border border-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => engine?.toggleHandbrake()}
                    title="Handbrake (P)"
                    className={`touch-control w-10 h-9 sm:w-11 sm:h-10 rounded-lg border flex items-center justify-center cursor-pointer ${
                      hud.handbrake
                        ? 'bg-red-600/80 border-red-300 text-white'
                        : 'bg-[#0c1218]/85 border-white/15 text-slate-300'
                    }`}
                  >
                    <Hand className="w-4 h-4" />
                  </button>
                </div>
                <button
                  onPointerDown={() => pressKey('brake', true)}
                  onPointerUp={() => pressKey('brake', false)}
                  onPointerLeave={() => pressKey('brake', false)}
                  onPointerCancel={() => pressKey('brake', false)}
                  className="touch-control w-13 h-15 sm:w-16 sm:h-20 rounded-xl bg-red-950/88 active:bg-red-500 border border-red-400/40 text-red-100 font-display text-xs font-bold flex flex-col items-center justify-end pb-2 sm:pb-2.5 cursor-pointer"
                >
                  Brake
                </button>
                <button
                  onPointerDown={() => pressKey('throttle', true)}
                  onPointerUp={() => pressKey('throttle', false)}
                  onPointerLeave={() => pressKey('throttle', false)}
                  onPointerCancel={() => pressKey('throttle', false)}
                  className="touch-control w-13 h-18 sm:w-16 sm:h-24 rounded-xl bg-emerald-950/88 active:bg-emerald-500 border border-emerald-400/45 text-emerald-100 font-display text-xs font-bold flex flex-col items-center justify-end pb-2 sm:pb-2.5 cursor-pointer"
                >
                  Gas
                </button>
              </>
            ) : (
              <div className="flex items-end gap-1.5">
                <button
                  onClick={() => engine?.toggleRun()}
                  className={`touch-control px-3 h-12 sm:h-14 rounded-xl border font-semibold text-xs cursor-pointer transition-colors ${
                    hud.isRunning
                      ? 'bg-amber-500 border-amber-300 text-slate-950'
                      : 'bg-amber-950/88 border-amber-400/40 text-amber-200'
                  }`}
                >
                  {hud.isRunning ? 'Run ON' : 'Run'}
                </button>
                <button
                  onPointerDown={() => pressKey('brake', true)}
                  onPointerUp={() => pressKey('brake', false)}
                  onPointerLeave={() => pressKey('brake', false)}
                  onPointerCancel={() => pressKey('brake', false)}
                  className="touch-control w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-[#0c1218]/85 border border-white/15 text-slate-100 text-lg font-bold cursor-pointer"
                >
                  ▼
                </button>
                <button
                  onPointerDown={() => pressKey('throttle', true)}
                  onPointerUp={() => pressKey('throttle', false)}
                  onPointerLeave={() => pressKey('throttle', false)}
                  onPointerCancel={() => pressKey('throttle', false)}
                  className="touch-control w-12 h-14 sm:w-14 sm:h-16 rounded-xl bg-emerald-950/88 border border-emerald-400/40 text-emerald-100 text-lg font-bold cursor-pointer"
                >
                  ▲
                </button>
              </div>
            )}
          </div>
        </div>

        {/* DESKTOP CENTER: Compact Instrument Dock (sm+) */}
        <div className="hidden sm:flex pointer-events-auto flex-col items-center gap-1.5 bg-[#0c1218]/90 border border-white/10 rounded-xl px-3.5 py-2 max-w-[min(560px,58vw)] sm:order-2">
          {/* Action Toggle Strip */}
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            <button
              onClick={() => engine?.toggleEngine()}
              title="Start / Stop Engine (E)"
              className={`touch-control flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                hud.engineOn
                  ? 'bg-emerald-600/25 border-emerald-400/50 text-emerald-300'
                  : 'bg-red-950/60 border-red-400/40 text-red-300'
              }`}
            >
              <Power className="w-3 h-3" />
              <span>{hud.engineOn ? 'Engine On' : 'Start Engine'}</span>
            </button>
            <button
              onClick={() => engine?.cycleCamera()}
              title="Switch Camera (C)"
              className="touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-white/5 hover:bg-white/12 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span className="capitalize">{hud.cameraMode}</span>
            </button>
            <button
              onClick={() => engine?.toggleDoors()}
              title="Open / Close Doors (O)"
              className={`touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border whitespace-nowrap shrink-0 cursor-pointer ${
                hud.doorsOpen
                  ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-200'
              }`}
            >
              <DoorOpen className="w-3 h-3" />
              <span>Doors</span>
            </button>
            <button
              onClick={() => engine?.cycleHeadlights()}
              title="Headlights (L)"
              className={`touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border whitespace-nowrap shrink-0 cursor-pointer ${
                hud.headlights !== 'off'
                  ? 'bg-amber-500/25 border-amber-400/40 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              <Lightbulb className="w-3 h-3" />
              <span className="capitalize hidden md:inline">{hud.headlights}</span>
            </button>
            <button
              onClick={() => engine?.toggleWipers()}
              title="Wipers (V)"
              className={`touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border whitespace-nowrap shrink-0 cursor-pointer ${
                hud.wipersOn
                  ? 'bg-sky-500/25 border-sky-400/40 text-sky-200'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              <CloudRain className="w-3 h-3" />
            </button>
            <button
              onClick={() => engine?.toggleEnterExitBus()}
              title="Exit / Enter Bus (F)"
              className="touch-control flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-white/10 hover:bg-white/20 border border-white/15 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Footprints className="w-3 h-3" />
              <span>{hud.playerMode === 'driving' ? 'Exit Bus' : 'Enter Bus'}</span>
            </button>
          </div>

          {/* Gauges Row: Speedometer · Gear Selector · Fuel/Temp */}
          {hud.playerMode === 'driving' && (
            <div className="flex items-center gap-3 w-full justify-between">
              <div className="flex items-baseline gap-1 shrink-0">
                <span className="font-display text-3xl font-bold text-white tabular-nums leading-none">
                  {Math.round(hud.speedKmh)}
                </span>
                <span className="text-[10px] text-slate-400 uppercase">km/h</span>
              </div>

              {/* Automatic Transmission Readout (Gas = Auto D1–D5, hold Brake when stopped = Reverse) */}
              <div
                title="Automatic transmission: Gas shifts D1–D5, hold Brake at stop to Reverse"
                className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-md px-2.5 py-1"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Auto
                </span>
                <span className="font-mono font-bold text-amber-400 text-xs tabular-nums min-w-5 text-center">
                  {hud.gear === 'R' ? 'R' : hud.gear === 'N' ? 'N' : `D${hud.gear}`}
                </span>
              </div>

              {/* Fuel & Temp */}
              <div className="flex items-center gap-2.5 text-[10px] text-slate-300 tabular-nums shrink-0">
                <div className="flex flex-col gap-0.5 w-14">
                  <div className="flex justify-between">
                    <span>Fuel</span>
                    <span>{Math.round(hud.fuel)}%</span>
                  </div>
                  <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${hud.fuel < 20 ? 'bg-red-500' : 'bg-amber-400'}`}
                      style={{ width: `${Math.round(hud.fuel)}%` }}
                    />
                  </div>
                </div>
                <div className="text-slate-400">{Math.round(hud.engineTemp)}°C</div>
              </div>

              {/* Indicator toggles */}
              <div className="hidden lg:flex items-center gap-1">
                <button
                  onClick={() => engine?.setIndicator(hud.indicator === 'left' ? 'off' : 'left')}
                  className={`touch-control px-1.5 py-1 rounded text-xs border cursor-pointer ${
                    hud.indicator === 'left' || hud.indicator === 'hazard'
                      ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  ◄
                </button>
                <button
                  onClick={() => engine?.setIndicator(hud.indicator === 'right' ? 'off' : 'right')}
                  className={`touch-control px-1.5 py-1 rounded text-xs border cursor-pointer ${
                    hud.indicator === 'right' || hud.indicator === 'hazard'
                      ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  ►
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
