import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  ControlMode,
  GameSettings,
  GraphicsQuality,
  ViolationRecord,
  WeatherMode,
} from '../game/types';
import { RidestarEngine } from '../game/engine';

interface SettingsModalProps {
  engine: RidestarEngine;
  settings: GameSettings;
  violations: ViolationRecord[];
  onClose: () => void;
}

const WEATHER_OPTIONS: Array<[WeatherMode, string]> = [
  ['auto', 'Auto Cycle'],
  ['morning', 'Morning'],
  ['summer', 'Summer'],
  ['rain', 'Rain'],
  ['heavy_rain', 'Heavy Rain'],
  ['snow', 'Munnar Snow'],
  ['fog', 'Fog'],
  ['sunset', 'Sunset'],
  ['night', 'Night'],
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  engine,
  settings,
  violations,
  onClose,
}) => {
  const update = (patch: Partial<GameSettings>) => engine.updateSettings(patch);

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-[#0e151d] border border-white/12 rounded-xl w-full max-w-lg max-h-[86vh] flex flex-col text-slate-100 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <h2 className="font-display text-lg font-bold">Settings & Traffic Log</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto rs-scroll p-5 space-y-5 text-sm">
          {/* Control Method */}
          <div className="space-y-2">
            <div className="text-xs text-slate-400 font-medium">Driving Control Mode</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['buttons', 'Buttons'],
                  ['wheel', 'Steering Wheel'],
                  ['tilt', 'Tilt Sensor'],
                ] as Array<[ControlMode, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => {
                    if (id === 'tilt') void engine.enableTiltControls();
                    else update({ controlMode: id });
                  }}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                    settings.controlMode === id
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {settings.controlMode === 'tilt' && (
              <div className="flex items-center gap-3 pt-1">
                <button
                  onClick={() => engine.calibrateTilt()}
                  className="px-3 py-1.5 bg-white/10 hover:bg-white/15 rounded-md text-xs cursor-pointer"
                >
                  Calibrate Center
                </button>
                <label className="flex-1 text-xs text-slate-400 flex items-center gap-2">
                  Sensitivity
                  <input
                    type="range"
                    min="0.5"
                    max="2.0"
                    step="0.1"
                    value={settings.tiltSensitivity}
                    onChange={(e) => update({ tiltSensitivity: parseFloat(e.target.value) })}
                    className="rs-range flex-1"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Graphics Quality */}
          <div className="space-y-2">
            <div className="text-xs text-slate-400 font-medium">Graphics Quality</div>
            <div className="grid grid-cols-4 gap-2">
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  onClick={() => update({ graphicsQuality: q })}
                  className={`px-2 py-2 rounded-lg border text-xs font-medium capitalize cursor-pointer ${
                    settings.graphicsQuality === q
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Weather & Time */}
          <div className="space-y-2">
            <div className="text-xs text-slate-400 font-medium">Weather & Time of Day</div>
            <div className="grid grid-cols-3 gap-1.5">
              {WEATHER_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => update({ weatherMode: id })}
                  className={`px-2 py-1.5 rounded-lg border text-xs cursor-pointer ${
                    settings.weatherMode === id
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">
              Auto cycle flows Summer → Rain → Munnar High-Range Snow → Sunset → Night. Snow only falls in the mountain region.
            </p>
          </div>

          {/* Sliders: Traffic Density & Sound */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-xs text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Traffic Density</span>
                <span className="tabular-nums">{Math.round(settings.trafficDensity * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.3"
                max="1.5"
                step="0.1"
                value={settings.trafficDensity}
                onChange={(e) => update({ trafficDensity: parseFloat(e.target.value) })}
                className="rs-range w-full"
              />
            </label>
            <label className="text-xs text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Audio Volume</span>
                <span className="tabular-nums">{Math.round(settings.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.volume}
                onChange={(e) => update({ volume: parseFloat(e.target.value) })}
                className="rs-range w-full"
              />
            </label>
          </div>

          {/* Toggles */}
          <div className="flex items-center gap-4 text-xs text-slate-200">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showMinimap}
                onChange={(e) => update({ showMinimap: e.target.checked })}
                className="accent-amber-500"
              />
              Show Minimap
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showFps}
                onChange={(e) => update({ showFps: e.target.checked })}
                className="accent-amber-500"
              />
              Show FPS Counter
            </label>
          </div>

          {/* Keyboard Controls Reference */}
          <div className="bg-white/5 border border-white/10 rounded-lg p-3 text-[11px] text-slate-300 grid grid-cols-2 gap-x-4 gap-y-1">
            <span><b className="text-white">W/S or ↑/↓</b> — Gas / Brake</span>
            <span><b className="text-white">A/D or ←/→</b> — Steer / Turn</span>
            <span><b className="text-white">E</b> — Start / Stop Engine</span>
            <span><b className="text-white">C</b> — Switch Camera</span>
            <span><b className="text-white">F</b> — Exit / Enter Bus</span>
            <span><b className="text-white">O</b> — Open / Close Doors</span>
            <span><b className="text-white">H</b> — Kerala Air Horn</span>
            <span><b className="text-white">W / S</b> — Auto Drive / Brake &amp; Reverse</span>
            <span><b className="text-white">L</b> — Headlights</span>
            <span><b className="text-white">P</b> — Handbrake</span>
          </div>

          {/* Traffic Violation History */}
          <div className="space-y-2 border-t border-white/10 pt-4">
            <div className="text-xs text-slate-400 font-medium">Traffic Rule History</div>
            {violations.length === 0 ? (
              <div className="text-xs text-emerald-400/90 bg-emerald-950/30 border border-emerald-500/20 rounded-lg px-3 py-2">
                Clean driving record — no fines issued.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto rs-scroll">
                {violations.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 bg-white/5 rounded-md px-3 py-1.5 text-xs"
                  >
                    <span className="text-slate-200 truncate">{v.reason}</span>
                    <span className="text-red-400 font-mono shrink-0">−₹{v.fine}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-white/10">
          <button
            onClick={() => {
              engine.teleportToBus();
              onClose();
            }}
            className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Bus to Terminal</span>
          </button>
          <button
            onClick={() => engine.resetProgress()}
            className="text-xs text-red-400 hover:text-red-300 cursor-pointer"
          >
            Clear Save Data
          </button>
        </div>
      </div>
    </div>
  );
};
