import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Car, Compass, MapPin, Navigation, RotateCcw, X } from 'lucide-react';
import { RidestarEngine } from '../game/engine';
import { HudSnapshot } from '../game/types';
import {
  buildRoadRoute,
  BUS_STOPS,
  CHURAM_ACCIDENT_POS,
  CHURAM_SAMPLES,
  FUEL_BAYS,
  getZoneNameAt,
  MAP_LANDMARKS,
  MapLandmark,
  RING_COORD,
  RIVER_CENTER_X,
  SHOPS,
  TOLL_GATE_POS,
  WORLD_HALF_SIZE,
} from '../game/worldData';

interface MapModalProps {
  engine: RidestarEngine;
  hud: HudSnapshot;
  onClose: () => void;
}

type CategoryFilter = 'all' | MapLandmark['category'];

const CATEGORY_LABELS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'terminal', label: 'Terminals' },
  { id: 'worship', label: 'Worship' },
  { id: 'adventure', label: 'Adventure' },
  { id: 'landmark', label: 'Landmarks' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'hospital', label: 'Hospitals' },
];

export const MapModal: React.FC<MapModalProps> = ({ engine, hud, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [selected, setSelected] = useState<{
    x: number;
    z: number;
    name: string;
    landmarkId?: string;
  }>(() => {
    const first = MAP_LANDMARKS.find((lm) => lm.id === 'sabarimala_top') ?? MAP_LANDMARKS[0];
    return { x: first.x, z: first.z, name: first.name, landmarkId: first.id };
  });
  const [inlineMsg, setInlineMsg] = useState<string | null>(null);

  const originX = hud.playerMode === 'driving' ? hud.minimap.busX : hud.minimap.playerX;
  const originZ = hud.playerMode === 'driving' ? hud.minimap.busZ : hud.minimap.playerZ;

  const filteredLandmarks = useMemo(() => {
    if (filter === 'all') return MAP_LANDMARKS;
    return MAP_LANDMARKS.filter((lm) => lm.category === filter);
  }, [filter]);

  const routePreview = useMemo(() => {
    return buildRoadRoute(originX, originZ, selected.x, selected.z);
  }, [originX, originZ, selected.x, selected.z]);

  const routeDistanceM = useMemo(() => {
    let total = 0;
    for (let i = 1; i < routePreview.length; i++) {
      total += Math.hypot(
        routePreview[i].x - routePreview[i - 1].x,
        routePreview[i].z - routePreview[i - 1].z
      );
    }
    return Math.round(total);
  }, [routePreview]);

  // Draw full interactive Kerala map with live route preview
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const worldSpan = WORLD_HALF_SIZE * 2;
    const scale = w / worldSpan;
    const toX = (wx: number) => w / 2 + wx * scale;
    const toY = (wz: number) => h / 2 + wz * scale;

    ctx.clearRect(0, 0, w, h);

    // Base Kerala terrain
    ctx.fillStyle = '#15271c';
    ctx.fillRect(0, 0, w, h);

    // Subtle map grid lines every 180m
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let g = -360; g <= 360; g += 180) {
      ctx.beginPath();
      ctx.moveTo(toX(g), 0);
      ctx.lineTo(toX(g), h);
      ctx.moveTo(0, toY(g));
      ctx.lineTo(w, toY(g));
      ctx.stroke();
    }

    // Munnar high-range snow tint (NW)
    ctx.fillStyle = 'rgba(220,235,248,0.20)';
    ctx.beginPath();
    ctx.arc(toX(-220), toY(-220), 118 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Sabarimala Western Ghats ridge (SW)
    ctx.fillStyle = 'rgba(34,88,50,0.68)';
    ctx.beginPath();
    ctx.arc(toX(-380), toY(350), 155 * scale, 0, Math.PI * 2);
    ctx.fill();

    // River backwaters
    ctx.fillStyle = '#1b6474';
    ctx.fillRect(toX(RIVER_CENTER_X - 17), 0, 34 * scale, h);

    // Huge Cochin Intl Airport apron, main runway & taxiway (NE)
    ctx.fillStyle = '#334155';
    ctx.fillRect(toX(278), toY(-322), 236 * scale, 202 * scale);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(toX(292), toY(-286), 208 * scale, 8 * scale);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(toX(302), toY(-248), 186 * scale, 4 * scale);

    // Kaloor International Stadium bowl (SE)
    ctx.fillStyle = '#2d7a36';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(196), toY(262), 46 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Non-tarred mud / laterite adventure roads
    ctx.save();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3.2;
    ctx.setLineDash([5, 3]);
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

    // Paved road network
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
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
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(toX(-RING_COORD), toY(-RING_COORD));
    ctx.lineTo(toX(-RING_COORD), toY(RING_COORD));
    ctx.moveTo(toX(RING_COORD), toY(-RING_COORD));
    ctx.lineTo(toX(RING_COORD), toY(RING_COORD));
    ctx.stroke();

    // Tunnels
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.fillRect(toX(218), toY(-185), 28 * scale, 10 * scale);
    ctx.strokeRect(toX(218), toY(-185), 28 * scale, 10 * scale);
    ctx.fillRect(toX(-297), toY(-46), 10 * scale, 30 * scale);
    ctx.strokeRect(toX(-297), toY(-46), 10 * scale, 30 * scale);

    // Winding Sabarimala Churam mountain switchbacks
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    CHURAM_SAMPLES.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.stroke();

    // Toll Plaza bar
    ctx.fillStyle = '#facc15';
    ctx.fillRect(toX(TOLL_GATE_POS.x) - 2.5, toY(TOLL_GATE_POS.z) - 5, 5, 10);

    // Churam accident spot
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(toX(CHURAM_ACCIDENT_POS.x), toY(CHURAM_ACCIDENT_POS.z), 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Drive-in Fuel Bays
    ctx.fillStyle = '#f97316';
    for (const fb of FUEL_BAYS) {
      ctx.fillRect(toX(fb.x) - 3.5, toY(fb.z) - 3.5, 7, 7);
    }

    // Mosque & Church markers
    ctx.fillStyle = '#10b981';
    ctx.fillRect(toX(62) - 4, toY(-96) - 4, 8, 8);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(toX(-62) - 4, toY(118) - 4, 8, 8);

    // Hospitals (red crosses)
    ctx.fillStyle = '#ef4444';
    for (const [hx, hz] of [
      [38, -62],
      [34, 256],
      [254, -148],
    ]) {
      ctx.fillRect(toX(hx) - 4.5, toY(hz) - 1.5, 9, 3);
      ctx.fillRect(toX(hx) - 1.5, toY(hz) - 4.5, 3, 9);
    }

    // Shops
    ctx.fillStyle = 'rgba(245,158,11,0.7)';
    for (const s of SHOPS) {
      ctx.fillRect(toX(s.x) - 1.5, toY(s.z) - 1.5, 3, 3);
    }

    // Bus stops
    for (const st of BUS_STOPS) {
      ctx.fillStyle = st.id === hud.minimap.nextStopId ? '#38bdf8' : 'rgba(148,163,184,0.65)';
      ctx.beginPath();
      ctx.arc(toX(st.x), toY(st.z), st.id === hud.minimap.nextStopId ? 4 : 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Compact region labels on map
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(241,245,249,0.78)';
    ctx.textAlign = 'center';
    ctx.fillText('MUNNAR', toX(-220), toY(-260));
    ctx.fillText('AIRPORT COK', toX(396), toY(-304));
    ctx.fillText('KOCHI', toX(-24), toY(6));
    ctx.fillText('STADIUM', toX(196), toY(266));
    ctx.fillText('SABARIMALA', toX(-380), toY(428));
    ctx.fillText('CHURAM', toX(-256), toY(215));
    ctx.fillText('PALA', toX(-20), toY(386));
    ctx.fillText('KUMARAKOM', toX(325), toY(112));

    // Preview route line from current position to selected destination
    if (routePreview.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      routePreview.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(toX(p.x), toY(p.z));
        else ctx.lineTo(toX(p.x), toY(p.z));
      });
      ctx.stroke();
      ctx.restore();
    }

    // Parked Bus marker (orange directional triangle)
    const bx = toX(hud.minimap.busX);
    const by = toY(hud.minimap.busZ);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-hud.minimap.busYaw);
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#0c1218';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Player walking marker (cyan circle)
    if (hud.playerMode === 'walking') {
      const px = toX(hud.minimap.playerX);
      const py = toY(hud.minimap.playerZ);
      ctx.fillStyle = '#22d3ee';
      ctx.strokeStyle = '#0c1218';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Selected destination crosshair pin
    const sx = toX(selected.x);
    const sy = toY(selected.z);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    ctx.moveTo(sx - 14, sy);
    ctx.lineTo(sx - 6, sy);
    ctx.moveTo(sx + 6, sy);
    ctx.lineTo(sx + 14, sy);
    ctx.moveTo(sx, sy - 14);
    ctx.lineTo(sx, sy - 6);
    ctx.moveTo(sx, sy + 6);
    ctx.lineTo(sx, sy + 14);
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
  }, [hud.minimap, hud.playerMode, selected, routePreview]);

  const handleCanvasPick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const scale = canvas.width / (WORLD_HALF_SIZE * 2);
    const wx = Math.max(-490, Math.min(490, (px - canvas.width / 2) / scale));
    const wz = Math.max(-490, Math.min(490, (py - canvas.height / 2) / scale));

    // Snap cleanly if user tapped close to a named landmark
    let snapped: MapLandmark | null = null;
    let bestD = 26;
    for (const lm of MAP_LANDMARKS) {
      const d = Math.hypot(lm.x - wx, lm.z - wz);
      if (d < bestD) {
        bestD = d;
        snapped = lm;
      }
    }

    setInlineMsg(null);
    if (snapped) {
      setSelected({ x: snapped.x, z: snapped.z, name: snapped.name, landmarkId: snapped.id });
    } else {
      const zoneName = getZoneNameAt(wx, wz);
      setSelected({ x: Math.round(wx), z: Math.round(wz), name: zoneName });
    }
  };

  const launchRide = (mode: 'taxi' | 'auto') => {
    const cost = mode === 'taxi' ? 5 : 3;
    if (hud.money < cost) {
      setInlineMsg(`Need ₹${cost} for ${mode === 'taxi' ? 'Taxi Ride' : 'Auto / Map Ride'}.`);
      return;
    }
    if (routeDistanceM < 12) {
      setInlineMsg('You are already right next to this spot. Tap farther away.');
      return;
    }
    const ok = engine.startMapRide(selected.x, selected.z, selected.name, mode);
    if (ok) {
      onClose();
    } else {
      setInlineMsg('Unable to start ride right now. Try picking another location.');
    }
  };

  const etaTaxi = Math.max(2, Math.ceil(routeDistanceM / 28));
  const etaAuto = Math.max(3, Math.ceil(routeDistanceM / 20));

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 bg-black/78 flex items-center justify-center p-2.5 sm:p-4">
      <div className="bg-[#0e151d] border border-white/15 rounded-2xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Compass className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold leading-tight truncate">
                Kerala Map &amp; Rides
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Tap anywhere on the map to ride live in a Taxi (₹5) or Auto (₹3)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-display font-bold text-amber-400 text-sm tabular-nums">
              ₹{hud.money.toLocaleString('en-IN')}
            </span>
            <button
              onClick={onClose}
              aria-label="Close map"
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto flex flex-col md:flex-row gap-3 p-3 sm:p-4">
          {/* Interactive Map Canvas */}
          <div className="flex flex-col items-center gap-2 shrink-0 md:w-[420px]">
            <canvas
              ref={canvasRef}
              width={420}
              height={420}
              onPointerDown={handleCanvasPick}
              className="w-full max-w-[380px] md:max-w-[420px] aspect-square rounded-xl border border-white/15 cursor-crosshair touch-none block"
            />
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-orange-500 inline-block" /> Bus
              </span>
              {hud.playerMode === 'walking' && (
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block" /> You
                </span>
              )}
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-1 bg-yellow-500 inline-block rounded-full" /> Churam
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-1 bg-amber-700 inline-block rounded-full" /> Mud Rd
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 bg-orange-500/90 inline-block" /> Fuel
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" /> Route
              </span>
            </div>
          </div>

          {/* Right Panel: Selected Destination + Quick Places + Ride Buttons */}
          <div className="flex-1 flex flex-col gap-3 min-w-0">
            {/* Selected destination box */}
            <div className="bg-[#151f2b] border border-emerald-400/30 rounded-xl p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <MapPin className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-semibold">
                    Selected Destination
                  </div>
                  <div className="font-display text-base font-bold text-white truncate">
                    {selected.name}
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {routeDistanceM}m road route · Taxi ~{etaTaxi}s · Auto ~{etaAuto}s
                  </div>
                </div>
              </div>
              {hud.playerMode === 'walking' && (
                <button
                  onClick={() => {
                    engine.returnToBus();
                    onClose();
                  }}
                  className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/40 text-orange-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>To Bus</span>
                </button>
              )}
            </div>

            {inlineMsg && (
              <div className="bg-amber-950/90 border border-amber-400/50 text-amber-100 rounded-lg px-3 py-1.5 text-xs">
                {inlineMsg}
              </div>
            )}

            {/* Category filter chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 shrink-0">
              {CATEGORY_LABELS.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                    filter === cat.id
                      ? 'bg-amber-500 border-amber-400 text-slate-950'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Quick landmarks list */}
            <div className="flex-1 min-h-[140px] max-h-[240px] md:max-h-[270px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
              {filteredLandmarks.map((lm) => {
                const isSel = selected.landmarkId === lm.id;
                const d = Math.round(Math.hypot(lm.x - originX, lm.z - originZ));
                return (
                  <button
                    key={lm.id}
                    onClick={() => {
                      setInlineMsg(null);
                      setSelected({ x: lm.x, z: lm.z, name: lm.name, landmarkId: lm.id });
                    }}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                      isSel
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
                    }`}
                  >
                    <span className="font-medium truncate">{lm.name}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">{d}m</span>
                  </button>
                );
              })}
            </div>

            {/* Action Ride Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-1 shrink-0">
              <button
                onClick={() => launchRide('taxi')}
                disabled={hud.money < 5}
                className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl font-display font-bold text-sm transition-colors ${
                  hud.money < 5
                    ? 'bg-white/5 text-slate-500 border border-white/10 cursor-not-allowed'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                }`}
              >
                <Car className="w-4 h-4 shrink-0" />
                <span className="truncate">Taxi Ride · ₹5</span>
              </button>
              <button
                onClick={() => launchRide('auto')}
                disabled={hud.money < 3}
                className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl font-display font-bold text-sm transition-colors ${
                  hud.money < 3
                    ? 'bg-white/5 text-slate-500 border border-white/10 cursor-not-allowed'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                }`}
              >
                <Navigation className="w-4 h-4 shrink-0" />
                <span className="truncate">Map Ride · ₹3</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
