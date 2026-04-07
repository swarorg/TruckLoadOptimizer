/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useMemo, useEffect } from 'react';
import { 
  Truck, 
  Plus, 
  Trash2, 
  Download, 
  Mail, 
  Maximize2, 
  Info, 
  LayoutGrid,
  FileText,
  MapPin,
  RotateCcw,
  Zap,
  RotateCw
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

// --- Types ---

interface Pallet {
  id: string;
  name: string;
  width: number; // in cm
  length: number; // in cm
  x: number; // in cm
  y: number; // in cm
  isPacked: boolean;
}

interface ProjectDetails {
  name: string;
  destination: string;
}

interface TruckDimensions {
  width: number; // in cm
  length: number; // in cm
}

// --- Constants ---
const GRID_SIZE = 10; // 10cm grid

// --- Packing Algorithm ---

// --- Packing Algorithm (MaxRects for optimal gap filling) ---

function autoPack(
  pallets: Pallet[],
  truckWidth: number,
  truckLength: number,
  buffer: number = 0
): Pallet[] {
  if (truckWidth <= 0 || truckLength <= 0) return pallets.map(p => ({ ...p, isPacked: false }));

  // Sort pallets: primary by area descending, secondary by longer side descending
  const sortedPallets = [...pallets].sort((a, b) => {
    const areaA = (a.width + buffer) * (a.length + buffer);
    const areaB = (b.width + buffer) * (b.length + buffer);
    if (areaB !== areaA) return areaB - areaA;
    return Math.max(b.width, b.length) - Math.max(a.width, a.length);
  });
  const packedPallets: Pallet[] = [];
  
  // List of maximal free rectangles
  let freeRects = [{ x: 0, y: 0, w: truckWidth, l: truckLength }];

  const isContained = (r1: any, r2: any) => {
    return r1.x >= r2.x && r1.y >= r2.y && 
           r1.x + r1.w <= r2.x + r2.w && 
           r1.y + r1.l <= r2.y + r2.l;
  };

  const splitRect = (freeRect: any, usedRect: any) => {
    // usedRect includes the buffer for splitting logic
    const ux = usedRect.x;
    const uy = usedRect.y;
    const uw = usedRect.width + buffer;
    const ul = usedRect.length + buffer;

    if (ux >= freeRect.x + freeRect.w || ux + uw <= freeRect.x ||
        uy >= freeRect.y + freeRect.l || uy + ul <= freeRect.y) {
      return [freeRect];
    }

    const result = [];
    if (ux > freeRect.x) {
      result.push({ ...freeRect, w: ux - freeRect.x });
    }
    if (ux + uw < freeRect.x + freeRect.w) {
      result.push({ ...freeRect, x: ux + uw, w: freeRect.x + freeRect.w - (ux + uw) });
    }
    if (uy > freeRect.y) {
      result.push({ ...freeRect, l: uy - freeRect.y });
    }
    if (uy + ul < freeRect.y + freeRect.l) {
      result.push({ ...freeRect, y: uy + ul, l: freeRect.y + freeRect.l - (uy + ul) });
    }
    return result;
  };

  for (const pallet of sortedPallets) {
    let bestRectIdx = -1;
    let bestOrientation: 'normal' | 'rotated' = 'normal';
    let minShortSideFit = Infinity;
    let minLongSideFit = Infinity;

    const pW = pallet.width + buffer;
    const pL = pallet.length + buffer;

    for (let i = 0; i < freeRects.length; i++) {
      const rect = freeRects[i];
      
      // Try normal
      if (pW <= rect.w && pL <= rect.l) {
        const leftOverW = rect.w - pW;
        const leftOverL = rect.l - pL;
        const shortSideFit = Math.min(leftOverW, leftOverL);
        const longSideFit = Math.max(leftOverW, leftOverL);

        if (shortSideFit < minShortSideFit || (shortSideFit === minShortSideFit && longSideFit < minLongSideFit)) {
          minShortSideFit = shortSideFit;
          minLongSideFit = longSideFit;
          bestRectIdx = i;
          bestOrientation = 'normal';
        }
      }
      
      // Try rotated
      if (pL <= rect.w && pW <= rect.l) {
        const leftOverW = rect.w - pL;
        const leftOverL = rect.l - pW;
        const shortSideFit = Math.min(leftOverW, leftOverL);
        const longSideFit = Math.max(leftOverW, leftOverL);

        if (shortSideFit < minShortSideFit || (shortSideFit === minShortSideFit && longSideFit < minLongSideFit)) {
          minShortSideFit = shortSideFit;
          minLongSideFit = longSideFit;
          bestRectIdx = i;
          bestOrientation = 'rotated';
        }
      }
    }

    if (bestRectIdx !== -1) {
      const rect = freeRects[bestRectIdx];
      const finalW = bestOrientation === 'normal' ? pallet.width : pallet.length;
      const finalL = bestOrientation === 'normal' ? pallet.length : pallet.width;

      const newPackedPallet = {
        ...pallet,
        width: finalW,
        length: finalL,
        x: rect.x,
        y: rect.y,
        isPacked: true
      };
      packedPallets.push(newPackedPallet);

      let nextFreeRects: any[] = [];
      for (const fr of freeRects) {
        nextFreeRects.push(...splitRect(fr, newPackedPallet));
      }

      freeRects = [];
      for (let i = 0; i < nextFreeRects.length; i++) {
        let isMaximal = true;
        for (let j = 0; j < nextFreeRects.length; j++) {
          if (i !== j && isContained(nextFreeRects[i], nextFreeRects[j])) {
            isMaximal = false;
            break;
          }
        }
        if (isMaximal) {
          const exists = freeRects.some(fr => fr.x === nextFreeRects[i].x && fr.y === nextFreeRects[i].y && fr.w === nextFreeRects[i].w && fr.l === nextFreeRects[i].l);
          if (!exists) freeRects.push(nextFreeRects[i]);
        }
      }
    } else {
      packedPallets.push({ ...pallet, isPacked: false, x: 0, y: 0 });
    }
  }

  return packedPallets;
}

// --- Components ---

export default function App() {
  const [truck, setTruck] = useState<TruckDimensions>({ width: 245, length: 1340 }); 
  const [project, setProject] = useState<ProjectDetails>({ name: 'New Shipment', destination: '' });
  const [buffer, setBuffer] = useState(2); // Default 2cm safety buffer
  const [pallets, setPallets] = useState<Pallet[]>([
    { id: '1', name: 'P1', width: 80, length: 120, x: 0, y: 0, isPacked: true },
    { id: '2', name: 'P2', width: 80, length: 120, x: 80, y: 0, isPacked: true },
    { id: '3', name: 'P3', width: 100, length: 120, x: 160, y: 0, isPacked: true },
  ]);
  
  const canvasRef = useRef<HTMLDivElement>(null);
  const truckBedRef = useRef<HTMLDivElement>(null);

  const [visualScale, setVisualScale] = useState(0.4);

  // Re-pack when truck dimensions or buffer change
  useEffect(() => {
    const packed = autoPack(pallets, truck.width, truck.length, buffer);
    setPallets(packed);
  }, [truck.width, truck.length, buffer]);

  useEffect(() => {
    const updateScale = () => {
      if (truckBedRef.current) {
        // Find the container width (the white box)
        const container = truckBedRef.current.closest('.print-container');
        if (container) {
          const containerWidth = container.clientWidth - 128; // Account for padding and labels
          const scale = containerWidth / truck.length;
          setVisualScale(scale);
        }
      }
    };
    updateScale();
    // Use a small timeout to ensure layout has settled
    const timer = setTimeout(updateScale, 100);
    window.addEventListener('resize', updateScale);
    return () => {
      window.removeEventListener('resize', updateScale);
      clearTimeout(timer);
    };
  }, [truck.length, truck.width]);

  const packedPallets = useMemo(() => pallets.filter(p => p.isPacked), [pallets]);
  const unpackedPallets = useMemo(() => pallets.filter(p => !p.isPacked), [pallets]);

  const metersUsed = useMemo(() => {
    if (packedPallets.length === 0) return 0;
    const maxReach = Math.max(...packedPallets.map(p => p.y + p.length));
    return maxReach / 100; // convert cm to meters
  }, [packedPallets]);

  const areaUsed = useMemo(() => packedPallets.reduce((sum, p) => sum + (p.width * p.length), 0), [packedPallets]);
  const totalArea = truck.width * truck.length;
  const efficiency = totalArea > 0 ? (areaUsed / totalArea) * 100 : 0;

  const addPallet = (qty: number = 1) => {
    const newPalletsToAdd: Pallet[] = [];
    for (let i = 0; i < qty; i++) {
      newPalletsToAdd.push({
        id: crypto.randomUUID(),
        name: `Pallet ${pallets.length + i + 1}`,
        width: 80,
        length: 120,
        x: 0,
        y: 0,
        isPacked: false
      });
    }
    const newPallets = [...pallets, ...newPalletsToAdd];
    const packed = autoPack(newPallets, truck.width, truck.length, buffer);
    setPallets(packed);
  };

  const updatePallet = (id: string, field: keyof Pallet, value: any) => {
    const updatedPallets = pallets.map(p => p.id === id ? { ...p, [field]: value } : p);
    // If dimensions changed, re-pack
    if (field === 'width' || field === 'length') {
      const packed = autoPack(updatedPallets, truck.width, truck.length, buffer);
      setPallets(packed);
    } else {
      setPallets(updatedPallets);
    }
  };

  const rotatePallet = (id: string) => {
    const updatedPallets = pallets.map(p => {
      if (p.id === id) {
        return { ...p, width: p.length, length: p.width };
      }
      return p;
    });
    const packed = autoPack(updatedPallets, truck.width, truck.length, buffer);
    setPallets(packed);
  };

  const removePallet = (id: string) => {
    const updatedPallets = pallets.filter(p => p.id !== id);
    const packed = autoPack(updatedPallets, truck.width, truck.length, buffer);
    setPallets(packed);
  };

  const handleAutoPack = () => {
    const packed = autoPack(pallets, truck.width, truck.length, buffer);
    setPallets(packed);
  };

  const rotateAllPallets = () => {
    const updatedPallets = pallets.map(p => ({
      ...p,
      width: p.length,
      length: p.width
    }));
    const packed = autoPack(updatedPallets, truck.width, truck.length, buffer);
    setPallets(packed);
  };

  const snapToGrid = (val: number) => Math.round(val / GRID_SIZE) * GRID_SIZE;

  const checkCollision = (p1: Pallet, p2: Pallet) => {
    return (
      p1.x < p2.x + p2.width &&
      p1.x + p1.width > p2.x &&
      p1.y < p2.y + p2.length &&
      p1.y + p1.length > p2.y
    );
  };

  const isOutOfBounds = (p: Pallet) => {
    return (
      p.x < 0 ||
      p.y < 0 ||
      p.x + p.width > truck.width ||
      p.y + p.length > truck.length
    );
  };

  const exportPDF = () => {
    window.print();
  };

  const sendEmail = () => {
    const subject = encodeURIComponent(`Loading Plan: ${project.name}`);
    const body = encodeURIComponent(
      `Project: ${project.name}\n` +
      `Destination: ${project.destination}\n\n` +
      `Summary:\n` +
      `- Total Pallets: ${pallets.length}\n` +
      `- Packed: ${packedPallets.length}\n` +
      `- Efficiency: ${efficiency.toFixed(1)}%\n` +
      `- Meters Used: ${metersUsed.toFixed(2)}m\n\n` +
      `Please see the attached loading plan for details.`
    );
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200 no-print">
          <div className="flex items-center gap-4">
            <div className="bg-[#2C3E50] px-4 py-2 rounded-xl text-white shadow-lg flex items-center justify-center">
              <div className="flex items-baseline font-bold text-2xl tracking-tighter font-mono">
                <span>en</span>
                <span className="text-white">?</span>
                <span>ma</span>
              </div>
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">TruckLoad Optimizer</h1>
              <p className="text-slate-500 text-sm">Interactive 10cm Grid Loading System</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button 
              onClick={handleAutoPack}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg hover:bg-emerald-100 transition-colors font-medium text-sm"
            >
              <Zap size={18} />
              Auto-Pack
            </button>
            <button 
              onClick={rotateAllPallets}
              className="flex items-center gap-2 px-4 py-2 bg-amber-50 text-amber-700 border border-amber-100 rounded-lg hover:bg-amber-100 transition-colors font-medium text-sm"
            >
              <RotateCw size={18} />
              Rotate All
            </button>
            <button 
              onClick={exportPDF}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors font-medium text-sm"
            >
              <Download size={18} />
              Export PDF
            </button>
            <button 
              onClick={sendEmail}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors font-medium text-sm shadow-indigo-100 shadow-md"
            >
              <Mail size={18} />
              Share
            </button>
          </div>
        </header>

        <div className="space-y-8">
          
          {/* Main View - Visualization (Now at Top) */}
          <main className="w-full space-y-6">
            
            {/* Stats Bar */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <StatCard 
                icon={<LayoutGrid size={20} />} 
                label="Packed" 
                value={`${packedPallets.length}`} 
                subValue={`/ ${pallets.length}`}
              />
              <StatCard 
                icon={<Maximize2 size={20} />} 
                label="Efficiency" 
                value={`${efficiency.toFixed(1)}%`} 
                subValue="Area"
              />
              <StatCard 
                icon={<Truck size={20} />} 
                label="Meters Used" 
                value={`${metersUsed.toFixed(2)}m`} 
                subValue="Length"
                color="text-blue-600"
              />
              <StatCard 
                icon={<LayoutGrid size={20} />} 
                label="Safety Buffer" 
                value={`${buffer}`} 
                subValue="cm"
                color="text-amber-600"
              />
              <StatCard 
                icon={<RotateCcw size={20} />} 
                label="Unpacked" 
                value={`${unpackedPallets.length}`} 
                subValue="Items"
                color={unpackedPallets.length > 0 ? 'text-rose-600' : 'text-emerald-600'}
              />
            </div>

            {/* Visualization Canvas */}
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-200 flex flex-col overflow-x-auto custom-scrollbar print-container">
              <div className="min-w-fit p-8" ref={canvasRef}>
                <div className="flex items-center justify-between text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-4 px-2 no-print">
                  <div className="flex items-center gap-4">
                    <span>Front (Cab)</span>
                    <button 
                      onClick={handleAutoPack}
                      className="flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-600 rounded hover:bg-slate-200 transition-colors"
                      title="Refresh Layout (Auto-Pack)"
                    >
                      <RotateCcw size={12} />
                      Refresh
                    </button>
                  </div>
                  <span>Rear (Doors)</span>
                </div>
                
                {/* The Truck Bed with Dimension Labels */}
                <div className="relative flex items-center justify-center">
                  {/* Left Dimension Label (Width) */}
                  <div 
                    className="absolute -left-12 flex items-center justify-center"
                    style={{ height: `${truck.width * visualScale}px` }}
                  >
                    <div className="rotate-[-90deg] whitespace-nowrap text-[12px] font-bold text-slate-500 uppercase tracking-tight">
                      Width: {truck.width}cm
                    </div>
                  </div>

                  {/* Top Dimension Label (Length) */}
                  <div 
                    className="absolute -top-10 flex items-center justify-center"
                    style={{ width: `${truck.length * visualScale}px` }}
                  >
                    <div className="text-[12px] font-bold text-slate-500 uppercase tracking-tight">
                      Length: {truck.length}cm
                    </div>
                  </div>

                  {/* Right Dimension Label (Width) */}
                  <div 
                    className="absolute -right-12 flex items-center justify-center"
                    style={{ height: `${truck.width * visualScale}px` }}
                  >
                    <div className="rotate-[90deg] whitespace-nowrap text-[12px] font-bold text-slate-500 uppercase tracking-tight">
                      Width: {truck.width}cm
                    </div>
                  </div>

                  {/* Bottom Dimension Label (Length) */}
                  <div 
                    className="absolute -bottom-10 flex items-center justify-center"
                    style={{ width: `${truck.length * visualScale}px` }}
                  >
                    <div className="text-[12px] font-bold text-slate-500 uppercase tracking-tight">
                      Length: {truck.length}cm
                    </div>
                  </div>

                  <div 
                    ref={truckBedRef}
                    className="relative bg-slate-50 border-4 border-slate-300 rounded-lg shadow-inner overflow-hidden"
                    style={{
                      width: `${truck.length * visualScale}px`,
                      height: `${truck.width * visualScale}px`,
                      backgroundImage: `
                        linear-gradient(to right, #e2e8f0 1px, transparent 1px),
                        linear-gradient(to bottom, #e2e8f0 1px, transparent 1px)
                      `,
                      backgroundSize: `${GRID_SIZE * visualScale}px ${GRID_SIZE * visualScale}px`
                    }}
                  >
                    {/* Packed Pallets */}
                    {packedPallets.map((p) => {
                      const hasCollision = pallets.some(other => other.id !== p.id && other.isPacked && checkCollision(p, other));
                      const isOut = isOutOfBounds(p);
                      const hasError = hasCollision || isOut;

                      return (
                        <motion.div
                          key={p.id}
                          className={`absolute border border-white/40 rounded shadow-lg flex flex-col items-center justify-center text-[10px] font-bold text-white overflow-hidden select-none transition-colors ${hasError ? 'bg-rose-600' : 'bg-indigo-600'}`}
                          style={{
                            left: `${p.y * visualScale}px`, 
                            top: `${p.x * visualScale}px`,  
                            width: `${p.length * visualScale}px`,
                            height: `${p.width * visualScale}px`,
                            zIndex: hasError ? 25 : 10,
                            touchAction: 'none'
                          }}
                          whileHover={{ scale: 1.02, zIndex: 20 }}
                        >
                          <span className="truncate w-full text-center px-1 leading-tight">{p.name}</span>
                          <span className="opacity-70 text-[8px] leading-tight">{p.width}x{p.length}</span>
                          {hasError && (
                            <div className="absolute bottom-0 left-0 right-0 bg-black/20 text-[7px] py-0.5 text-center">
                              {isOut ? 'OUT OF BOUNDS' : 'OVERLAP'}
                            </div>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-6 pt-12 no-print">
                  <div className="flex items-center gap-2 text-slate-400 text-xs italic">
                    <Info size={14} />
                    Layout is automatically optimized
                  </div>
                  <div className="flex items-center gap-2 text-slate-400 text-xs italic">
                    <RotateCw size={14} />
                    Use card button to rotate manually
                  </div>
                </div>
              </div>
            </div>

            {/* Unpacked Section */}
            {unpackedPallets.length > 0 && (
              <div className="bg-amber-50 border border-amber-100 p-6 rounded-2xl space-y-4 no-print">
                <div className="flex items-center gap-2 text-amber-700 font-bold">
                  <Info size={20} />
                  <h3>Unpacked Pallets ({unpackedPallets.length})</h3>
                </div>
                <div className="flex flex-wrap gap-4">
                  {unpackedPallets.map(p => (
                    <div 
                      key={p.id}
                      onClick={() => updatePallet(p.id, 'isPacked', true)}
                      className="px-4 py-2 rounded-lg border border-white/20 text-white font-bold text-xs cursor-pointer hover:scale-105 transition-transform bg-indigo-500"
                    >
                      {p.name} ({p.width}x{p.length})
                    </div>
                  ))}
                </div>
                <p className="text-xs text-amber-600 italic">Click an unpacked pallet to add it to the truck bed. It will be rotated automatically if needed to fit.</p>
              </div>
            )}
          </main>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* Sidebar - Controls (Now below) */}
            <aside className="lg:col-span-4 space-y-6">
              
              {/* Project Details */}
              <section className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 text-indigo-600 font-semibold mb-2">
                  <FileText size={20} />
                  <h2>Project Details</h2>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Project Name</label>
                    <input 
                      type="text" 
                      value={project.name}
                      onChange={(e) => setProject({ ...project, name: e.target.value })}
                      className="w-full mt-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Destination</label>
                    <div className="relative">
                      <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input 
                        type="text" 
                        value={project.destination}
                        onChange={(e) => setProject({ ...project, destination: e.target.value })}
                        className="w-full mt-1 pl-10 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* Truck & Safety Settings */}
              <section className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 text-indigo-600 font-semibold mb-2">
                  <Maximize2 size={20} />
                  <h2>Truck & Safety Settings</h2>
                </div>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Width (X)</label>
                      <input 
                        type="number" 
                        value={truck.width || ''}
                        onChange={(e) => setTruck({ ...truck, width: e.target.value === '' ? 0 : Number(e.target.value) })}
                        onFocus={(e) => e.target.select()}
                        className="w-full mt-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Length (Y)</label>
                      <input 
                        type="number" 
                        value={truck.length || ''}
                        onChange={(e) => setTruck({ ...truck, length: e.target.value === '' ? 0 : Number(e.target.value) })}
                        onFocus={(e) => e.target.select()}
                        className="w-full mt-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Safety Buffer (cm)</label>
                    <div className="flex items-center gap-2 mt-1">
                      <input 
                        type="number" 
                        value={buffer}
                        onChange={(e) => setBuffer(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                      />
                      <div className="text-slate-400" title="Gap between items">
                        <Info size={16} />
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </aside>

            {/* Pallets List (Now below) */}
            <section className="lg:col-span-8 bg-white p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-indigo-600 font-semibold">
                  <LayoutGrid size={20} />
                  <h2>Pallets ({pallets.length})</h2>
                </div>
                <div className="flex items-center gap-2 no-print">
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Qty:</span>
                    <input 
                      id="pallet-qty"
                      type="number" 
                      defaultValue={1}
                      min={1}
                      max={50}
                      className="w-12 px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <button 
                    onClick={() => {
                      const qtyInput = document.getElementById('pallet-qty') as HTMLInputElement;
                      const qty = Number(qtyInput?.value) || 1;
                      addPallet(qty);
                    }}
                    className="p-2 bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100 transition-colors"
                    title="Add Pallets"
                  >
                    <Plus size={20} />
                  </button>
                </div>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                <AnimatePresence initial={false}>
                  {pallets.map((pallet) => (
                    <motion.div 
                      key={pallet.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className={`p-4 border rounded-xl space-y-3 relative group transition-colors ${pallet.isPacked ? 'bg-slate-50 border-slate-200' : 'bg-amber-50 border-amber-200'}`}
                    >
                      {!pallet.isPacked && (
                        <div className="absolute top-2 left-2 flex items-center gap-1 text-[10px] font-bold text-amber-600 uppercase">
                          <Info size={12} />
                          Unpacked
                        </div>
                      )}
                      <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all no-print">
                        <button 
                          onClick={() => rotatePallet(pallet.id)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600"
                          title="Rotate Pallet"
                        >
                          <RotateCw size={16} />
                        </button>
                        <button 
                          onClick={() => removePallet(pallet.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-500"
                          title="Remove Pallet"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                      
                      <div className="grid grid-cols-2 gap-2 pt-2">
                        <div className="col-span-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase">Name</label>
                          <input 
                            type="text" 
                            value={pallet.name}
                            onChange={(e) => updatePallet(pallet.id, 'name', e.target.value)}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded focus:ring-1 focus:ring-indigo-500 outline-none text-sm"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase">W (cm)</label>
                          <input 
                            type="number" 
                            value={pallet.width || ''}
                            onChange={(e) => updatePallet(pallet.id, 'width', e.target.value === '' ? 0 : Number(e.target.value))}
                            onFocus={(e) => e.target.select()}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded focus:ring-1 focus:ring-indigo-500 outline-none text-sm"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase">L (cm)</label>
                          <input 
                            type="number" 
                            value={pallet.length || ''}
                            onChange={(e) => updatePallet(pallet.id, 'length', e.target.value === '' ? 0 : Number(e.target.value))}
                            onFocus={(e) => e.target.select()}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded focus:ring-1 focus:ring-indigo-500 outline-none text-sm"
                          />
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </section>
          </div>
        </div>
      </div>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          height: 8px;
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #e2e8f0;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #cbd5e1;
        }
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: white !important;
            padding: 0 !important;
          }
          .print-container {
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
            overflow: visible !important;
          }
          .min-h-screen {
            min-height: auto !important;
          }
          .max-w-7xl {
            max-width: none !important;
          }
        }
      `}</style>
    </div>
  );
}

function StatCard({ icon, label, value, subValue, color = 'text-indigo-600' }: { 
  icon: React.ReactNode, 
  label: string, 
  value: string, 
  subValue: string,
  color?: string
}) {
  return (
    <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
      <div className={`p-3 rounded-xl bg-slate-50 ${color}`}>
        {icon}
      </div>
      <div>
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</p>
        <div className="flex items-baseline gap-1">
          <span className="text-xl font-bold">{value}</span>
          <span className="text-xs text-slate-500">{subValue}</span>
        </div>
      </div>
    </div>
  );
}
