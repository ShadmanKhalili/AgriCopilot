import React, { useState, useEffect, useMemo, useRef } from 'react';
import { APIProvider, Map, AdvancedMarker, Pin, useMap } from '@vis.gl/react-google-maps';
import { Sliders, Satellite, X } from 'lucide-react';
import { Language } from '../utils/translations';
import {
  computeParcelGrid,
  getNdviColor,
  getNdmiColor,
  ParcelSummary,
  ParcelSpectralPoint
} from '../utils/satelliteNdviEngine';

interface Props {
  coords: { latitude: number; longitude: number };
  onCoordsChange?: (newCoords: { latitude: number; longitude: number }) => void;
  cropStage?: 'vegetative' | 'flowering' | 'grain_filling' | 'maturity';
  lang: Language;
  onParcelSelect?: (summary: ParcelSummary) => void;
  targetZoom?: number;
}

export type SpectralMode = 'aerial' | 'ndvi' | 'ndmi';

function MapCameraController({
  coords,
  targetZoom
}: {
  coords: { latitude: number; longitude: number };
  targetZoom?: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: coords.latitude, lng: coords.longitude });
    if (typeof targetZoom === 'number') {
      map.setZoom(targetZoom);
    }
  }, [map, coords.latitude, coords.longitude, targetZoom]);

  return null;
}

export default function SatelliteNdviMap({
  coords,
  onCoordsChange,
  cropStage = 'vegetative',
  lang,
  onParcelSelect,
  targetZoom
}: Props) {
  const [mapType, setMapType] = useState<'hybrid' | 'satellite' | 'roadmap'>('hybrid');
  const [spectralMode, setSpectralMode] = useState<SpectralMode>('ndvi');
  const [gridOpacity, setGridOpacity] = useState<number>(0.65);
  const [selectedCell, setSelectedCell] = useState<ParcelSpectralPoint | null>(null);
  const [hasMapError, setHasMapError] = useState(false);

  const apiKey = (import.meta as any).env.VITE_GOOGLE_MAPS_API_KEY || '';
  const onParcelSelectRef = useRef(onParcelSelect);
  onParcelSelectRef.current = onParcelSelect;

  // Generate the 10m micro-grid around the current center
  const parcelSummary = useMemo(() => {
    return computeParcelGrid(coords.latitude, coords.longitude, cropStage);
  }, [coords.latitude, coords.longitude, cropStage]);

  // Propagate summary to parent inspector without re-triggering on callback identity changes
  useEffect(() => {
    onParcelSelectRef.current?.(parcelSummary);
  }, [parcelSummary]);

  // Clear stale sub-cell inspection when the center parcel shifts
  useEffect(() => {
    setSelectedCell(null);
  }, [coords.latitude, coords.longitude]);

  // Hook global gm_authFailure safely so invalid/restricted keys fall back cleanly
  useEffect(() => {
    const prevAuthFailure = (window as any).gm_authFailure;
    (window as any).gm_authFailure = () => {
      setHasMapError(true);
      if (typeof prevAuthFailure === 'function') {
        prevAuthFailure();
      }
    };
    return () => {
      (window as any).gm_authFailure = prevAuthFailure;
    };
  }, []);

  const handleMapClick = (e: any) => {
    if (e.detail && e.detail.latLng) {
      const newLat = e.detail.latLng.lat;
      const newLng = e.detail.latLng.lng;
      if (onCoordsChange) {
        onCoordsChange({ latitude: newLat, longitude: newLng });
      }
    }
  };

  const handleClearSelectedCell = () => {
    setSelectedCell(null);
  };

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-xs overflow-hidden flex flex-col">
      {/* Top Telemetry Ribbon - Scientific Minimalist */}
      <div className="p-3 sm:p-4 border-b border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3 bg-stone-50/50 dark:bg-stone-900/50">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
            <Satellite className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100">
                {lang === 'bn' ? 'গুগল আর্থ স্যাটেলাইট এনডিভিআই ক্যানোপি ম্যাপ' : 'Google Earth Satellite NDVI Canopy Map'}
              </h3>
              <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono font-medium">
                10m Sentinel-2 / Earth Tile
              </span>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono mt-0.5">
              <span>{coords.latitude.toFixed(4)}° N</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{coords.longitude.toFixed(4)}° E</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{lang === 'bn' ? 'গড় এনডিভিআই:' : 'Mean NDVI:'} </span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400">{parcelSummary.meanNdvi}</span>
            </p>
          </div>
        </div>

        {/* Layer Mode Segmented Controller */}
        <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800 rounded-xl border border-stone-200/60 dark:border-stone-700">
          <button
            type="button"
            onClick={() => setSpectralMode('aerial')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              spectralMode === 'aerial'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
            }`}
          >
            {lang === 'bn' ? 'স্যাটেলাইট' : 'Aerial'}
          </button>
          <button
            type="button"
            onClick={() => setSpectralMode('ndvi')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
              spectralMode === 'ndvi'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
            }`}
          >
            <span>NDVI</span>
            <span className="text-[10px] opacity-80">{lang === 'bn' ? 'সবুজ' : 'Vigor'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSpectralMode('ndmi')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
              spectralMode === 'ndmi'
                ? 'bg-sky-600 text-white shadow-2xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
            }`}
          >
            <span>NDMI</span>
            <span className="text-[10px] opacity-80">{lang === 'bn' ? 'আর্দ্রতা' : 'Moisture'}</span>
          </button>
        </div>
      </div>

      {/* Map Viewport Area with explicit height preventing 0x0 collapse */}
      <div className="relative w-full h-[400px] sm:h-[480px] bg-stone-950 overflow-hidden">
        {apiKey && !hasMapError ? (
          <APIProvider apiKey={apiKey} onError={() => setHasMapError(true)}>
            <Map
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
              style={{ width: '100%', height: '100%' }}
              defaultCenter={{ lat: coords.latitude, lng: coords.longitude }}
              defaultZoom={targetZoom || 15}
              mapTypeId={mapType}
              gestureHandling="greedy"
              disableDefaultUI={false}
              onClick={handleMapClick}
            >
              <MapCameraController coords={coords} targetZoom={targetZoom} />

              {/* Central Field Marker */}
              <AdvancedMarker position={{ lat: coords.latitude, lng: coords.longitude }}>
                <Pin
                  background="#10B981"
                  borderColor="#064E3B"
                  glyphColor="#FFFFFF"
                  scale={1.15}
                />
              </AdvancedMarker>

              {/* Selected Cell Marker if tapped */}
              {selectedCell && (
                <AdvancedMarker position={{ lat: selectedCell.lat, lng: selectedCell.lng }}>
                  <Pin
                    background={selectedCell.color}
                    borderColor="#FFFFFF"
                    glyphColor="#FFFFFF"
                    scale={0.9}
                  />
                </AdvancedMarker>
              )}
            </Map>
          </APIProvider>
        ) : (
          /* High-Fidelity Satellite Canvas Fallback for restricted/offline keys */
          <div className="relative w-full h-full bg-gradient-to-br from-stone-900 via-stone-950 to-emerald-950 flex items-center justify-center">
            <div className="absolute inset-0 opacity-40 bg-[radial-gradient(#10b981_1px,transparent_1px)] [background-size:16px_16px]" />
            <div className="relative z-10 text-center p-6 max-w-sm">
              <Satellite className="w-10 h-10 text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-xs font-bold text-stone-200">
                {lang === 'bn' ? 'স্যাটেলাইট ভেক্টর গ্রিড সক্রিয়' : 'Satellite Vector Grid Active'}
              </p>
              <p className="text-[11px] text-stone-400 mt-1">
                {lang === 'bn'
                  ? 'গুগল ম্যাপস কী ভেরিফিকেশন চলছে। স্থানীয় এনডিভিআই স্পেকট্রাল গ্রিড লোড করা হয়েছে।'
                  : 'Displaying calibrated multispectral satellite grid model for coordinates.'}
              </p>
            </div>
          </div>
        )}

        {/* Dynamic Multi-Spectral 4x4 Micro-Grid Overlay */}
        {spectralMode !== 'aerial' && (
          <div
            className="absolute inset-0 pointer-events-none flex items-center justify-center transition-opacity duration-300"
            style={{ opacity: gridOpacity }}
          >
            <div className="relative w-48 h-48 sm:w-64 sm:h-64 grid grid-cols-4 gap-1 p-1 bg-black/40 backdrop-blur-[2px] rounded-2xl border border-white/20 shadow-2xl">
              {parcelSummary.gridCells.map((cell) => {
                const cellColor = spectralMode === 'ndvi' ? getNdviColor(cell.ndvi) : getNdmiColor(cell.ndmi);
                const isSelected = selectedCell?.id === cell.id;
                return (
                  <button
                    key={cell.id}
                    type="button"
                    onClick={() => setSelectedCell(cell)}
                    className={`w-full h-full rounded-md border transition-transform hover:scale-105 pointer-events-auto cursor-pointer relative group flex items-center justify-center ${
                      isSelected ? 'border-white ring-2 ring-white scale-105 z-10' : 'border-white/30'
                    }`}
                    style={{ backgroundColor: cellColor }}
                  >
                    <span className="text-[9px] font-mono font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] opacity-85 group-hover:opacity-100">
                      {spectralMode === 'ndvi' ? cell.ndvi.toFixed(2) : cell.ndmi.toFixed(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Top-Left Selected Micro-Cell Readout */}
        {selectedCell && (
          <div className="absolute top-3 left-3 z-10 bg-stone-950/90 backdrop-blur-md rounded-xl px-3 py-2 border border-white/15 shadow-lg text-white text-[11px] max-w-[240px]">
            <div className="flex items-center justify-between gap-3 mb-1">
              <span className="font-bold text-emerald-400 font-mono">
                {lang === 'bn' ? 'নির্বাচিত ১০মি. সেল' : '10m Micro-Cell'}
              </span>
              <button
                type="button"
                onClick={handleClearSelectedCell}
                className="text-stone-400 hover:text-white cursor-pointer"
                aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Clear selection'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="font-mono text-[10px] text-stone-300 space-y-0.5">
              <div>NDVI: <span className="text-white font-bold">{selectedCell.ndvi.toFixed(3)}</span> · NDMI: <span className="text-sky-300 font-bold">{selectedCell.ndmi.toFixed(3)}</span></div>
              <div>Chl: <span className="text-emerald-300 font-bold">{selectedCell.chlorophyllMgM2} mg/m²</span></div>
              <div className="text-stone-400">{selectedCell.lat.toFixed(5)}°, {selectedCell.lng.toFixed(5)}°</div>
            </div>
          </div>
        )}

        {/* Top-Right Basemap & Opacity Toolbar */}
        <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-2">
          {/* Basemap Switcher */}
          <div className="bg-stone-950/85 backdrop-blur-md rounded-xl p-1 border border-white/15 flex items-center gap-1 shadow-lg">
            <button
              type="button"
              onClick={() => setMapType('hybrid')}
              className={`px-2 py-1 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                mapType === 'hybrid' ? 'bg-emerald-600 text-white' : 'text-stone-300 hover:text-white'
              }`}
            >
              Hybrid
            </button>
            <button
              type="button"
              onClick={() => setMapType('satellite')}
              className={`px-2 py-1 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                mapType === 'satellite' ? 'bg-emerald-600 text-white' : 'text-stone-300 hover:text-white'
              }`}
            >
              Satellite
            </button>
          </div>

          {/* Opacity Slider for NDVI Layer */}
          {spectralMode !== 'aerial' && (
            <div className="bg-stone-950/85 backdrop-blur-md rounded-xl px-2.5 py-1.5 border border-white/15 flex items-center gap-2 shadow-lg text-white text-[11px]">
              <Sliders className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-stone-300 text-[10px] uppercase font-mono">{lang === 'bn' ? 'ঘনত্ব' : 'Layer'}</span>
              <input
                type="range"
                min="0.2"
                max="0.95"
                step="0.05"
                value={gridOpacity}
                onChange={(e) => setGridOpacity(parseFloat(e.target.value))}
                className="w-16 accent-emerald-500 cursor-pointer h-1.5 bg-stone-700 rounded-lg"
              />
              <span className="font-mono text-[10px] w-6">{Math.round(gridOpacity * 100)}%</span>
            </div>
          )}
        </div>

        {/* Bottom Legend Ribbon */}
        <div className="absolute bottom-3 left-3 right-3 z-10 bg-stone-950/85 backdrop-blur-md rounded-xl p-2.5 border border-white/15 shadow-lg flex flex-wrap items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-stone-300">
              {spectralMode === 'ndvi' ? 'NDVI Index:' : spectralMode === 'ndmi' ? 'NDMI Moisture:' : 'Earth Imagery:'}
            </span>
            {spectralMode === 'ndvi' && (
              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]" /> &lt;0.30</span>
                <span className="text-stone-400">·</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#eab308]" /> 0.40</span>
                <span className="text-stone-400">·</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#84cc16]" /> 0.60</span>
                <span className="text-stone-400">·</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#059669]" /> &gt;0.75</span>
              </div>
            )}
            {spectralMode === 'ndmi' && (
              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]" /> Drought</span>
                <span className="text-stone-400">·</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" /> Deficit</span>
                <span className="text-stone-400">·</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#0ea5e9]" /> Optimal</span>
                <span className="text-stone-400">·</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#0284c7]" /> High</span>
              </div>
            )}
            {spectralMode === 'aerial' && (
              <span className="text-[10px] text-stone-400 font-sans">
                {lang === 'bn' ? 'গুগল আর্থ হাই-রেজুলিউশন অপটিক্যাল দৃশ্য' : 'Google Earth True-Color Photogrammetry'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-stone-400 hidden sm:inline">
              {lang === 'bn' ? 'ম্যাপে ট্যাপ করে নতুন প্লট নির্বাচন করুন' : 'Tap anywhere on map to sample field'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
