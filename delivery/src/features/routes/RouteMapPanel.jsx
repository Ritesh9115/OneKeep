import React, { useState } from 'react';
import { 
  MapPin, 
  Navigation, 
  Compass, 
  ExternalLink, 
  PhoneCall, 
  ShieldCheck, 
  Building2, 
  User, 
  ArrowRight,
  Layers,
  LocateFixed
} from 'lucide-react';

export function RouteMapPanel({ tasks, selectedTask: initialSelectedTask }) {
  const [selectedTaskId, setSelectedTaskId] = useState(
    initialSelectedTask ? initialSelectedTask.id : (tasks[0]?.id || '')
  );

  const currentTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0];

  if (!currentTask) {
    return (
      <div className="p-8 text-center bg-[var(--bg-card)] rounded-2xl border border-[var(--border-line)]">
        <Navigation className="w-10 h-10 mx-auto text-[var(--text-muted)] opacity-50 mb-2" />
        <h4 className="font-extrabold text-sm text-[var(--text-main)]">No Active Route</h4>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Select or accept a delivery task to view real-time turn-by-turn navigation and map routes.
        </p>
      </div>
    );
  }

  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    currentTask.customer.address
  )}`;

  return (
    <div className="space-y-4">
      {/* Route Selector if multiple tasks */}
      {tasks.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {tasks.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTaskId(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                selectedTaskId === t.id
                  ? 'bg-[#FF5722] text-white shadow-sm shadow-[#FF5722]/20'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-line)]'
              }`}
            >
              {t.taskNumber} • {t.vendor.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      {/* Primary Map Simulation Card */}
      <div className="relative rounded-3xl overflow-hidden border border-[var(--border-line)] bg-zinc-900 shadow-lg text-white">
        {/* Visual Map Surface */}
        <div className="relative h-64 sm:h-80 w-full bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-950 p-6 flex flex-col justify-between overflow-hidden">
          {/* Subtle Grid Pattern Overlay */}
          <div 
            className="absolute inset-0 opacity-15 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
              backgroundSize: '24px 24px',
            }}
          />

          {/* Top Overlaid Route Metrics Bar */}
          <div className="relative z-10 flex items-center justify-between gap-2 bg-black/60 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/10 text-xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
              <span className="font-extrabold tracking-wide text-white">GPS LIVE ROUTE</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-[#FF8A65]">{currentTask.distanceKm} KM</span>
              <span className="text-zinc-400">|</span>
              <span className="font-bold text-white">~{currentTask.estimatedMinutes} MINS</span>
            </div>
          </div>

          {/* Visual Route Path Canvas SVG */}
          <div className="relative z-10 my-auto flex items-center justify-around px-2">
            {/* 1. Rider Point */}
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/40 ring-4 ring-emerald-500/20 animate-bounce">
                <Navigation className="w-5 h-5 rotate-45" />
              </div>
              <span className="mt-1.5 text-[10px] font-extrabold uppercase bg-emerald-950/80 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30">
                You (Rider)
              </span>
            </div>

            {/* Connecting Route Line 1 */}
            <div className="flex-1 mx-2 relative flex items-center">
              <div className="w-full h-[3px] bg-gradient-to-r from-emerald-500 to-blue-500 rounded-full" />
              <div className="absolute left-1/2 -translate-x-1/2 -top-2 text-[9px] font-mono text-zinc-400 bg-black/80 px-1 rounded">
                0.8 km
              </div>
            </div>

            {/* 2. Vendor Hub Point */}
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-2xl bg-blue-500 text-white flex items-center justify-center shadow-lg shadow-blue-500/40 ring-4 ring-blue-500/20">
                <Building2 className="w-5 h-5" />
              </div>
              <span className="mt-1.5 text-[10px] font-extrabold uppercase bg-blue-950/80 text-blue-300 px-2 py-0.5 rounded-full border border-blue-500/30">
                Merchant
              </span>
            </div>

            {/* Connecting Route Line 2 */}
            <div className="flex-1 mx-2 relative flex items-center">
              <div className="w-full h-[3px] bg-gradient-to-r from-blue-500 to-[#FF5722] rounded-full" />
              <div className="absolute left-1/2 -translate-x-1/2 -top-2 text-[9px] font-mono text-zinc-400 bg-black/80 px-1 rounded">
                1.6 km
              </div>
            </div>

            {/* 3. Customer Destination Point */}
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-2xl bg-[#FF5722] text-white flex items-center justify-center shadow-lg shadow-[#FF5722]/40 ring-4 ring-[#FF5722]/20">
                <User className="w-5 h-5" />
              </div>
              <span className="mt-1.5 text-[10px] font-extrabold uppercase bg-orange-950/80 text-orange-300 px-2 py-0.5 rounded-full border border-[#FF5722]/30">
                Customer
              </span>
            </div>
          </div>

          {/* Bottom Floating Control Bar */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-300 font-mono">
              GPS: 28.628°N, 77.3649°E (Accuracy ±4m)
            </span>
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-extrabold text-xs shadow-md transition-colors"
            >
              <span>Turn-by-Turn</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Step-by-Step Waypoint Card */}
        <div className="p-4 bg-[var(--bg-card)] text-[var(--text-main)] border-t border-[var(--border-line)] space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0 mt-0.5 font-black text-xs">
              1
            </div>
            <div>
              <p className="font-extrabold text-xs text-[var(--text-main)]">
                Pickup: {currentTask.vendor.name}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">{currentTask.vendor.branch}</p>
              <p className="text-[10px] text-blue-600 font-medium mt-0.5">
                Instruction: {currentTask.pickupInstructions}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-xl bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center shrink-0 mt-0.5 font-black text-xs">
              2
            </div>
            <div>
              <p className="font-extrabold text-xs text-[var(--text-main)]">
                Dropoff: {currentTask.customer.name}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">{currentTask.customer.address}</p>
              {currentTask.customer.instructions && (
                <p className="text-[10px] text-[#FF5722] font-medium mt-0.5">
                  Doorstep note: "{currentTask.customer.instructions}"
                </p>
              )}
            </div>
          </div>

          {/* Emergency Hotline Button */}
          <div className="pt-2 flex items-center justify-between border-t border-[var(--border-line)]">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>24/7 Field Safety Coverage</span>
            </div>
            <a
              href="tel:1800996543"
              className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
            >
              <PhoneCall className="w-3.5 h-3.5" /> Rider SOS Helpline
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

