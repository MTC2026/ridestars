import React, { useRef, useState } from 'react';
import { Trash2, Upload, X, Check, FolderOpen } from 'lucide-react';
import {
  BusCustomization,
  BusLiveryId,
  BusModConfig,
  InteriorTheme,
  WheelStyle,
} from '../game/types';
import { validateModelFile } from '../game/storage';
import { RidestarEngine } from '../game/engine';

interface GarageModalProps {
  initialTab: 'customize' | 'mods';
  engine: RidestarEngine;
  customization: BusCustomization;
  onClose: () => void;
}

const LIVERY_PRESETS: Array<{
  id: BusLiveryId;
  label: string;
  primary: string;
  secondary: string;
  stripe: string;
}> = [
  { id: 'ksrtc', label: 'KSRTC Swift', primary: '#c82026', secondary: '#f4efe6', stripe: '#f5b700' },
  { id: 'private_blue', label: 'Kerala Express', primary: '#1d4ed8', secondary: '#f1f5f9', stripe: '#f59e0b' },
  { id: 'forest_green', label: 'Malabar Green', primary: '#166534', secondary: '#ecfdf5', stripe: '#fbbf24' },
  { id: 'royal_white', label: 'Travancore Royal', primary: '#6b1d2b', secondary: '#f8fafc', stripe: '#d4af37' },
];

export const GarageModal: React.FC<GarageModalProps> = ({
  initialTab,
  engine,
  customization,
  onClose,
}) => {
  const [tab, setTab] = useState<'customize' | 'mods'>(initialTab);
  const [draft, setDraft] = useState<BusCustomization>({ ...customization });
  const [mods, setMods] = useState<BusModConfig[]>(() => engine.getModConfigs());
  const [modError, setModError] = useState<string | null>(null);
  const [modStatus, setModStatus] = useState<string | null>(null);
  const [selectedModId, setSelectedModId] = useState<string>(
    customization.selectedBusId !== 'default_kerala' ? customization.selectedBusId : mods[0]?.id ?? ''
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const updateDraft = (patch: Partial<BusCustomization>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    engine.applyCustomization(next);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setModError(null);
    setModStatus('Validating 3D model...');

    const check = await validateModelFile(file);
    if (!check.ok || !check.buffer) {
      setModStatus(null);
      setModError(check.error ?? 'Invalid model file.');
      return;
    }

    const id = `mod_${Date.now()}`;
    const cleanName = file.name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').slice(0, 32);
    const config: BusModConfig = {
      id,
      name: cleanName || 'Custom Kerala Bus',
      fileName: file.name,
      fileFormat: check.format,
      scale: 1.0,
      rotationYDeg: 0,
      positionOffset: { x: 0, y: 0, z: 0 },
      wheelPositions: {
        frontLeft: { x: -1.16, y: 0.52, z: -3.0 },
        frontRight: { x: 1.16, y: 0.52, z: -3.0 },
        rearLeft: { x: -1.16, y: 0.52, z: 2.2 },
        rearRight: { x: 1.16, y: 0.52, z: 2.2 },
        wheelRadius: 0.52,
      },
      driverPosition: { x: 0.64, y: 2.25, z: -3.5 },
      chaseCameraOffset: { x: 0, y: 4.9, z: 13.5 },
      doorPosition: { x: -2.3, y: 0, z: -3.4 },
      colliderHalfSize: { x: 1.38, y: 1.7, z: 5.35 },
      createdAt: Date.now(),
      sizeBytes: file.size,
    };

    const res = await engine.importBusMod(config, check.buffer);
    if (!res.ok) {
      setModStatus(null);
      setModError(res.error ?? 'Failed to parse model.');
      return;
    }
    setMods(engine.getModConfigs());
    setSelectedModId(id);
    setDraft((prev) => ({ ...prev, selectedBusId: id }));
    setModStatus(`Imported "${config.name}" — now active on the turntable.`);
  };

  const activeEditMod = mods.find((m) => m.id === selectedModId) ?? null;

  const updateModField = (next: BusModConfig) => {
    setMods((prev) => prev.map((m) => (m.id === next.id ? next : m)));
    engine.updateModConfig(next);
  };

  return (
    <div className="pointer-events-auto fixed inset-y-0 right-0 z-40 w-full max-w-md bg-[#0c1218]/94 border-l border-white/10 flex flex-col text-slate-100">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
        <div>
          <h2 className="font-display text-lg font-bold tracking-wide">3D Garage & Mod Manager</h2>
          <p className="text-xs text-slate-400">Drag the scene to orbit your bus</p>
        </div>
        <button
          onClick={onClose}
          className="p-2 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-white/10 px-5 pt-2 gap-4 text-sm font-medium">
        <button
          onClick={() => setTab('customize')}
          className={`pb-2.5 border-b-2 transition-colors cursor-pointer ${
            tab === 'customize'
              ? 'border-amber-400 text-amber-300'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Customize Bus
        </button>
        <button
          onClick={() => setTab('mods')}
          className={`pb-2.5 border-b-2 transition-colors cursor-pointer ${
            tab === 'mods'
              ? 'border-amber-400 text-amber-300'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Bus Mods ({mods.length})
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto rs-scroll p-5 space-y-5 text-sm">
        {tab === 'customize' ? (
          <>
            {/* Active Bus Model Switcher */}
            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-medium">Selected Vehicle</div>
              <button
                onClick={() => {
                  void engine.activateBusSelection('default_kerala');
                  setDraft((p) => ({ ...p, selectedBusId: 'default_kerala' }));
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left cursor-pointer ${
                  draft.selectedBusId === 'default_kerala'
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                    : 'bg-white/5 border-white/10 text-slate-200'
                }`}
              >
                <span>Kerala Super Fast Passenger (Default)</span>
                {draft.selectedBusId === 'default_kerala' && <Check className="w-4 h-4" />}
              </button>
            </div>

            {/* Livery Presets */}
            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-medium">Livery Presets</div>
              <div className="grid grid-cols-2 gap-2">
                {LIVERY_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() =>
                      updateDraft({
                        liveryId: p.id,
                        primaryColor: p.primary,
                        secondaryColor: p.secondary,
                        stripeColor: p.stripe,
                      })
                    }
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-xs cursor-pointer ${
                      draft.liveryId === p.id
                        ? 'bg-white/12 border-amber-400 text-white'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-sm shrink-0 border border-white/20"
                      style={{ backgroundColor: p.primary }}
                    />
                    <span className="truncate">{p.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Paint Colors */}
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Primary
                <input
                  type="color"
                  value={draft.primaryColor}
                  onChange={(e) => updateDraft({ liveryId: 'custom', primaryColor: e.target.value })}
                  className="w-full h-9 rounded cursor-pointer bg-transparent border border-white/15"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Body Trim
                <input
                  type="color"
                  value={draft.secondaryColor}
                  onChange={(e) => updateDraft({ liveryId: 'custom', secondaryColor: e.target.value })}
                  className="w-full h-9 rounded cursor-pointer bg-transparent border border-white/15"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Stripe
                <input
                  type="color"
                  value={draft.stripeColor}
                  onChange={(e) => updateDraft({ liveryId: 'custom', stripeColor: e.target.value })}
                  className="w-full h-9 rounded cursor-pointer bg-transparent border border-white/15"
                />
              </label>
            </div>

            {/* Number Plate & Destination LED */}
            <div className="grid grid-cols-1 gap-3">
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Kerala Registration Plate
                <input
                  type="text"
                  maxLength={14}
                  value={draft.numberPlate}
                  onChange={(e) => updateDraft({ numberPlate: e.target.value })}
                  className="bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-sm text-amber-300 font-mono uppercase outline-none focus:border-amber-400"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Destination Board Text
                <input
                  type="text"
                  maxLength={22}
                  value={draft.routeLabel}
                  onChange={(e) => updateDraft({ routeLabel: e.target.value })}
                  className="bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-sm text-slate-100 uppercase outline-none focus:border-amber-400"
                />
              </label>
            </div>

            {/* Wheel Style & Interior Theme */}
            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-medium">Wheel Rims</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['standard', 'Standard Steel'],
                    ['alloy', 'Silver Alloy'],
                    ['heavy_chrome', 'Heavy Chrome'],
                    ['dark_sport', 'Matte Graphite'],
                  ] as Array<[WheelStyle, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => updateDraft({ wheelStyle: id })}
                    className={`px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                      draft.wheelStyle === id
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-medium">Interior Cabin Theme</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['classic_teak', 'Teak'],
                    ['modern_slate', 'Slate'],
                    ['royal_maroon', 'Maroon'],
                  ] as Array<[InteriorTheme, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => updateDraft({ interiorTheme: id })}
                    className={`px-2 py-2 rounded-lg border text-xs cursor-pointer ${
                      draft.interiorTheme === id
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Exterior Accessories */}
            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-medium">Decorations & Accessories</div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {(
                  [
                    ['roofRack', 'Roof Luggage Rack'],
                    ['frontBullBar', 'Chrome Bull Bar'],
                    ['bannerGarland', 'Marigold Garland'],
                    ['acUnit', 'Roof AC Pod'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-lg px-3 py-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={draft[key]}
                      onChange={(e) => updateDraft({ [key]: e.target.checked })}
                      className="accent-amber-500"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </>
        ) : (
          /* BUS MOD MANAGER TAB */
          <div className="space-y-5">
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".glb,.gltf"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold py-2.5 rounded-lg text-sm cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Import GLB / GLTF Bus Model</span>
              </button>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Imported models replace the default bus body completely and are stored safely in your browser (IndexedDB). Embedded scripts are rejected.
              </p>
              {modError && (
                <div className="bg-red-950/80 border border-red-500/40 text-red-200 rounded-lg px-3 py-2 text-xs">
                  {modError}
                </div>
              )}
              {modStatus && (
                <div className="bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 rounded-lg px-3 py-2 text-xs">
                  {modStatus}
                </div>
              )}
            </div>

            {/* Mod Library List */}
            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-medium">Installed Mod Library</div>
              {mods.length === 0 ? (
                <div className="bg-white/5 border border-white/10 rounded-lg p-4 text-center text-xs text-slate-400">
                  No custom bus models imported yet. Upload a .glb or .gltf bus file above.
                </div>
              ) : (
                <div className="space-y-2">
                  {mods.map((m) => (
                    <div
                      key={m.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border ${
                        draft.selectedBusId === m.id
                          ? 'bg-amber-500/15 border-amber-400/50'
                          : 'bg-white/5 border-white/10'
                      }`}
                    >
                      <button
                        onClick={() => {
                          setSelectedModId(m.id);
                          setDraft((p) => ({ ...p, selectedBusId: m.id }));
                          void engine.activateBusSelection(m.id);
                        }}
                        className="flex-1 text-left cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-white truncate">{m.name}</div>
                        <div className="text-[11px] text-slate-400 uppercase">
                          {m.fileFormat} · {(m.sizeBytes / 1024 / 1024).toFixed(2)} MB
                        </div>
                      </button>
                      <button
                        onClick={async () => {
                          await engine.deleteBusMod(m.id);
                          setMods(engine.getModConfigs());
                          if (selectedModId === m.id) setSelectedModId('');
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                        title="Delete Mod"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Per-mod Geometry / Wheel / Driver / Door / Collider Config */}
            {activeEditMod && (
              <div className="space-y-3 border-t border-white/10 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-300 truncate">
                    Configure: {activeEditMod.name}
                  </div>
                  <button
                    onClick={async () => {
                      const fitted = await engine.autoFitBusMod(activeEditMod.id);
                      if (fitted) {
                        setMods(engine.getModConfigs());
                        setModStatus(`Auto-fitted "${fitted.name}" to 10.6m bus length.`);
                      }
                    }}
                    className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-medium shrink-0 cursor-pointer"
                  >
                    Auto-Fit Size
                  </button>
                </div>

                <label className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(activeEditMod.showChassisWheels)}
                    onChange={(e) =>
                      updateModField({
                        ...activeEditMod,
                        showChassisWheels: e.target.checked,
                      })
                    }
                    className="accent-amber-500"
                  />
                  <span>Show default chassis wheels (only for body-only mods)</span>
                </label>

                <label className="block text-xs text-slate-300">
                  <div className="flex justify-between mb-1">
                    <span>Scale</span>
                    <span className="tabular-nums">{activeEditMod.scale.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="12.0"
                    step="0.05"
                    value={activeEditMod.scale}
                    onChange={(e) =>
                      updateModField({
                        ...activeEditMod,
                        scale: parseFloat(e.target.value),
                        autoFitted: true,
                        autoFitVersion: 3,
                      })
                    }
                    className="rs-range w-full"
                  />
                </label>
                <div className="space-y-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Heading Rotation (Y)</span>
                    <span className="tabular-nums">{activeEditMod.rotationYDeg}°</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[-90, 0, 90, 180].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() =>
                          updateModField({
                            ...activeEditMod,
                            rotationYDeg: deg,
                            autoFitted: true,
                            autoFitVersion: 3,
                          })
                        }
                        className={`py-1.5 rounded-md border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                          activeEditMod.rotationYDeg === deg
                            ? 'bg-amber-500 border-amber-400 text-slate-950'
                            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/12'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min="-180"
                    max="180"
                    step="90"
                    value={activeEditMod.rotationYDeg}
                    onChange={(e) =>
                      updateModField({
                        ...activeEditMod,
                        rotationYDeg: parseInt(e.target.value, 10),
                        autoFitted: true,
                        autoFitVersion: 3,
                      })
                    }
                    className="rs-range w-full"
                  />
                </div>
                <label className="block text-xs text-slate-300">
                  <div className="flex justify-between mb-1">
                    <span>Vertical Height Offset</span>
                    <span className="tabular-nums">{activeEditMod.positionOffset.y.toFixed(2)} m</span>
                  </div>
                  <input
                    type="range"
                    min="-1.5"
                    max="2.5"
                    step="0.05"
                    value={activeEditMod.positionOffset.y}
                    onChange={(e) =>
                      updateModField({
                        ...activeEditMod,
                        positionOffset: { ...activeEditMod.positionOffset, y: parseFloat(e.target.value) },
                      })
                    }
                    className="rs-range w-full"
                  />
                </label>
                <label className="block text-xs text-slate-300">
                  <div className="flex justify-between mb-1">
                    <span>Driver Eye Z Position</span>
                    <span className="tabular-nums">{activeEditMod.driverPosition.z.toFixed(2)} m</span>
                  </div>
                  <input
                    type="range"
                    min="-6"
                    max="0"
                    step="0.1"
                    value={activeEditMod.driverPosition.z}
                    onChange={(e) =>
                      updateModField({
                        ...activeEditMod,
                        driverPosition: { ...activeEditMod.driverPosition, z: parseFloat(e.target.value) },
                      })
                    }
                    className="rs-range w-full"
                  />
                </label>
                <label className="block text-xs text-slate-300">
                  <div className="flex justify-between mb-1">
                    <span>Collision Half-Length</span>
                    <span className="tabular-nums">{activeEditMod.colliderHalfSize.z.toFixed(1)} m</span>
                  </div>
                  <input
                    type="range"
                    min="2.5"
                    max="8.0"
                    step="0.1"
                    value={activeEditMod.colliderHalfSize.z}
                    onChange={(e) =>
                      updateModField({
                        ...activeEditMod,
                        colliderHalfSize: { ...activeEditMod.colliderHalfSize, z: parseFloat(e.target.value) },
                      })
                    }
                    className="rs-range w-full"
                  />
                </label>
              </div>
            )}

            {/* Clear Folder Structure Guide */}
            <div className="bg-white/5 border border-white/10 rounded-lg p-3 space-y-1.5 text-[11px] text-slate-300">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                <span>Recommended Mod Folder Structure</span>
              </div>
              <pre className="font-mono text-[10px] text-slate-400 overflow-x-auto leading-relaxed">
{`my_kerala_bus/
├── model.glb        (embedded textures, <40 MB)
├── preview.png      (optional thumbnail)
└── config.json      (scale, wheels, driver seat)`}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-white/10 flex justify-end">
        <button
          onClick={onClose}
          className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-5 py-2 rounded-lg text-sm cursor-pointer"
        >
          Drive This Bus
        </button>
      </div>
    </div>
  );
};
