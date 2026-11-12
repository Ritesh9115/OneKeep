// =========================================================================
// WYNKIE — Creation Modal (Creator Studio)
// Tabbed: Create Post | Create Story
// Uploads selected/cropped media through mediaService.uploadFile() -> Cloudinary
// and submits real mediaAssetIds / CDN URLs to /community/posts & /stories.
// Zero Unsplash fallbacks or inline base64 strings saved in post/story DB.
// =========================================================================

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  lazy,
  Suspense,
} from 'react';
import {
  X,
  Image,
  Camera,
  Clock,
  Send,
  AlertCircle,
  CheckCircle,
  Loader2,
  PlusSquare,
  Type,
  Sliders,
  Smile,
  Pencil,
  Tag,
  Music,
  RotateCcw,
  ChevronLeft,
  Globe,
  Users,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { socialService } from '../../services/api/socialService';
import { storyService } from '../../services/api/storyService';
import { mediaService } from '../../services/api/mediaService';
import { catalogService } from '../../services/api/catalogService';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { SafeImage } from '../ui/ProductPlaceholder';

// Lazy-load react-easy-crop (MIT licence) only when Story tab is active
const Cropper = lazy(() => import('react-easy-crop'));

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Create a cropped canvas image blob from the original image src */
async function getCroppedImg(imageSrc, pixelCrop) {
  const image = await new Promise((res, rej) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = imageSrc;
  });

  const canvas = document.createElement('canvas');
  canvas.width = pixelCrop.width;
  canvas.height = pixelCrop.height;
  const ctx = canvas.getContext('2d');

  ctx.drawImage(
    image,
    pixelCrop.x, pixelCrop.y,
    pixelCrop.width, pixelCrop.height,
    0, 0,
    pixelCrop.width, pixelCrop.height,
  );

  return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
}

// ── Constants ─────────────────────────────────────────────────────────────────

const ASPECT_PRESETS = [
  { label: '9:16', value: 9 / 16 },
  { label: '1:1',  value: 1 },
  { label: '4:5',  value: 4 / 5 },
];

const FILTERS = [
  { label: 'Normal',    css: 'none' },
  { label: 'Warm',      css: 'sepia(0.35) saturate(1.4) brightness(1.05)' },
  { label: 'Retro',     css: 'sepia(0.6) contrast(0.9) brightness(0.9)' },
  { label: 'Vibrant',   css: 'saturate(1.9) contrast(1.1) brightness(1.05)' },
  { label: 'Mono',      css: 'grayscale(1) contrast(1.1)' },
];

const FONT_OPTIONS = [
  { label: 'Sans',    value: 'ui-sans-serif, system-ui, sans-serif' },
  { label: 'Serif',   value: 'Georgia, serif' },
  { label: 'Mono',    value: 'ui-monospace, monospace' },
  { label: 'Display', value: '"Segoe UI", Impact, sans-serif' },
];

const TEXT_COLORS = [
  '#ffffff', '#000000', '#FF5A1F', '#FFC83D', '#22c55e', '#3b82f6', '#a855f7',
];

const BG_COLORS = [
  'transparent', '#00000099', '#ffffffcc', '#FF5A1F99', '#1f1f1f99',
];

const STICKER_EMOJIS = [
  '🔥','✨','💥','🛒','❤️','😍','🎉','🌟','💫','🏷️','🤩','🎊','👑','💎','🛍️',
];

const DRAW_COLORS = ['#ffffff','#000000','#FF5A1F','#FFC83D','#22c55e','#3b82f6'];

const POST_VISIBILITIES = [
  { value: 'PUBLIC', label: 'Public', icon: Globe },
  { value: 'FOLLOWERS_ONLY', label: 'Followers only', icon: Users },
  { value: 'RESTRICTED', label: 'Only me', icon: Lock },
];

// ── Sub-panel: Story Editor ───────────────────────────────────────────────────

function StoryEditor({ onPublish, onCancel }) {
  const [step, setStep] = useState('pick'); // 'pick' | 'crop' | 'decorate' | 'preview'
  const [rawFile, setRawFile] = useState(null);
  const [croppedFile, setCroppedFile] = useState(null);
  const [mediaSrc, setMediaSrc] = useState(null);
  const [mediaType, setMediaType] = useState('image');
  const [croppedSrc, setCroppedSrc] = useState(null);
  const [pixelCropArea, setPixelCropArea] = useState(null);
  const [pickError, setPickError] = useState('');

  // Crop state (react-easy-crop)
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspectIdx, setAspectIdx] = useState(0);

  // Decorate state
  const [filter, setFilter] = useState(0);
  const [activeTab, setActiveTab] = useState('filters');

  // Text overlay
  const [textOverlays, setTextOverlays] = useState([]);
  const [draftText, setDraftText] = useState('');
  const [draftFontIdx, setDraftFontIdx] = useState(0);
  const [draftColor, setDraftColor] = useState('#ffffff');
  const [draftBg, setDraftBg] = useState('transparent');

  // Stickers
  const [stickers, setStickers] = useState([]);

  // Draw
  const drawCanvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawColor, setDrawColor] = useState('#ffffff');
  const [drawSize, setDrawSize] = useState(4);
  const lastPos = useRef(null);

  // Product sticker
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState([]);
  const [productStickerLoading, setProductStickerLoading] = useState(false);
  const [productStickers, setProductStickers] = useState([]);

  // Publishing
  const [caption, setCaption] = useState('');
  const [storyVisibility, setStoryVisibility] = useState('PUBLIC');
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');

  const fileInputRef = useRef(null);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setPickError('File must be under 50 MB.');
      return;
    }
    setPickError('');
    setRawFile(file);
    setCroppedFile(null);
    const isVid = file.type.startsWith('video/');
    setMediaType(isVid ? 'video' : 'image');
    const reader = new FileReader();
    reader.onload = () => {
      setMediaSrc(reader.result);
      setStep(isVid ? 'decorate' : 'crop');
    };
    reader.readAsDataURL(file);
  };

  const handleCropConfirm = useCallback(async () => {
    if (!pixelCropArea) {
      setStep('decorate');
      return;
    }
    try {
      const blob = await getCroppedImg(mediaSrc, pixelCropArea);
      if (blob) {
        const nextFile = new File(
          [blob],
          rawFile?.name ? rawFile.name.replace(/\.[^.]+$/, '.jpg') : `story-${Date.now()}.jpg`,
          { type: blob.type || 'image/jpeg' }
        );
        setCroppedFile(nextFile);
        setCroppedSrc(URL.createObjectURL(blob));
      } else {
        setCroppedSrc(mediaSrc);
      }
      setStep('decorate');
    } catch {
      setCroppedSrc(mediaSrc);
      setStep('decorate');
    }
  }, [mediaSrc, pixelCropArea, rawFile]);

  const getCanvasPos = (e, canvas) => {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  const startDraw = (e) => {
    setIsDrawing(true);
    const pos = getCanvasPos(e, drawCanvasRef.current);
    lastPos.current = pos;
  };

  const draw = (e) => {
    if (!isDrawing || !drawCanvasRef.current) return;
    e.preventDefault();
    const ctx = drawCanvasRef.current.getContext('2d');
    const pos = getCanvasPos(e, drawCanvasRef.current);
    ctx.beginPath();
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = drawSize;
    ctx.lineCap = 'round';
    ctx.moveTo(lastPos.current.x, lastPos.current.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastPos.current = pos;
  };

  const stopDraw = () => setIsDrawing(false);

  const clearDraw = () => {
    if (!drawCanvasRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    ctx.clearRect(0, 0, drawCanvasRef.current.width, drawCanvasRef.current.height);
  };

  const searchProducts = async () => {
    if (!productQuery.trim()) return;
    setProductStickerLoading(true);
    try {
      const res = await catalogService.getListings({ search: productQuery, limit: 8 });
      setProductResults(res.data?.listings || res.listings || []);
    } catch {
      setProductResults([]);
    } finally {
      setProductStickerLoading(false);
    }
  };

  const handlePublish = async () => {
    const fileToUpload = croppedFile || rawFile;
    if (!fileToUpload) {
      setPublishError('Please select a photo or video first.');
      return;
    }

    setIsPublishing(true);
    setPublishError('');
    try {
      const uploaded = await mediaService.uploadFile(fileToUpload, {
        isPrivate: storyVisibility === 'PRIVATE',
      });
      const resolvedUrl = uploaded?.url || uploaded?.secureUrl;
      if (!resolvedUrl) {
        throw new Error('Media upload succeeded without a valid CDN URL.');
      }

      const payload = {
        caption: caption.trim() || null,
        mediaUrl: resolvedUrl,
        mediaAssetId: uploaded.id || null,
        mediaType: mediaType === 'video' ? 'VIDEO' : 'IMAGE',
        visibility: storyVisibility,
      };
      const res = await storyService.createStory(payload);
      window.dispatchEvent(new CustomEvent('wynkie:stories-updated'));
      onPublish?.(res);
    } catch (err) {
      setPublishError(err?.message || 'Failed to publish story.');
      setIsPublishing(false);
    }
  };

  if (step === 'pick') {
    return (
      <div className="flex flex-col items-center justify-center gap-6 py-10 px-4">
        <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] flex items-center justify-center shadow-lg">
          <Camera className="w-8 h-8 text-white" />
        </div>
        <div className="text-center">
          <h3 className="font-bold text-lg text-[var(--text-main)]">Create a Story</h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Visible to your followers for 24 hours
          </p>
        </div>

        {pickError && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs">
            {pickError}
          </div>
        )}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full max-w-xs py-3 px-6 rounded-2xl bg-gradient-to-r from-[#FF5A1F] to-[#FFC83D] text-white font-bold shadow-md hover:opacity-90 active:scale-95 transition-all"
        >
          Choose Photo or Video
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          onChange={handleFile}
          className="hidden"
        />

        <button type="button" onClick={onCancel} className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors">
          Cancel
        </button>
      </div>
    );
  }

  if (step === 'crop') {
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center gap-2 px-4 py-2 border-b border-[var(--border-line)] overflow-x-auto scrollbar-hide">
          {ASPECT_PRESETS.map((p, i) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setAspectIdx(i)}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-all border ${
                aspectIdx === i
                  ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                  : 'border-[var(--border-line)] text-[var(--text-muted)] hover:border-[var(--brand-primary)]/50'
              }`}
            >
              {p.label}
            </button>
          ))}
          <span className="ml-auto text-[10px] text-[var(--text-muted)] whitespace-nowrap">
            Pinch or scroll to zoom
          </span>
        </div>

        <div className="relative flex-1 min-h-[320px] bg-black">
          <Suspense fallback={
            <div className="absolute inset-0 flex items-center justify-center bg-black">
              <Loader2 className="w-8 h-8 text-white animate-spin" />
            </div>
          }>
            <Cropper
              image={mediaSrc}
              crop={crop}
              zoom={zoom}
              aspect={ASPECT_PRESETS[aspectIdx].value}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_, area) => setPixelCropArea(area)}
              style={{ containerStyle: { background: '#000' } }}
            />
          </Suspense>
        </div>

        <div className="flex gap-3 p-4 border-t border-[var(--border-line)]">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-2xl border border-[var(--border-line)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCropConfirm}
            className="flex-1 py-2.5 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow hover:opacity-90 active:scale-95 transition-all"
          >
            Use This Crop
          </button>
        </div>
      </div>
    );
  }

  if (step === 'decorate') {
    const displaySrc = croppedSrc || mediaSrc;
    const filterCss = FILTERS[filter].css;

    return (
      <div className="flex flex-col h-full overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--border-line)]">
          <button
            type="button"
            onClick={() => (mediaType === 'image' ? setStep('crop') : onCancel())}
            className="p-1.5 rounded-full hover:bg-[var(--bg-secondary)] transition-colors"
          >
            <ChevronLeft className="w-5 h-5 text-[var(--text-muted)]" />
          </button>
          <span className="text-sm font-bold text-[var(--text-main)]">Decorate</span>
          <button
            type="button"
            onClick={() => setStep('preview')}
            className="text-xs font-bold text-[var(--brand-primary)] hover:opacity-80 transition-opacity"
          >
            Preview →
          </button>
        </div>

        <div
          className="relative flex-shrink-0 mx-auto"
          style={{ width: '100%', maxWidth: 280, aspectRatio: '9/16', background: '#000', overflow: 'hidden' }}
        >
          {mediaType === 'video' ? (
            <video
              src={displaySrc}
              className="absolute inset-0 w-full h-full object-cover"
              style={{ filter: filterCss }}
              muted autoPlay loop playsInline
            />
          ) : (
            <img
              src={displaySrc}
              alt="Story"
              className="absolute inset-0 w-full h-full object-cover"
              style={{ filter: filterCss }}
            />
          )}

          {textOverlays.map((t, i) => (
            <div
              key={i}
              className="absolute select-none cursor-pointer px-2 py-1 rounded-lg"
              style={{
                top: `${t.y}%`, left: `${t.x}%`,
                transform: 'translate(-50%, -50%)',
                fontFamily: t.font,
                color: t.color,
                background: t.bg,
                fontSize: 16,
                fontWeight: 700,
                maxWidth: '80%',
                wordBreak: 'break-word',
              }}
              onClick={() => setTextOverlays((o) => o.filter((_, j) => j !== i))}
              title="Tap to remove"
            >
              {t.text}
            </div>
          ))}

          {stickers.map((s, i) => (
            <div
              key={i}
              className="absolute select-none cursor-pointer text-3xl"
              style={{ top: `${s.y}%`, left: `${s.x}%`, transform: 'translate(-50%,-50%)' }}
              onClick={() => setStickers((a) => a.filter((_, j) => j !== i))}
              title="Tap to remove"
            >
              {s.emoji}
            </div>
          ))}

          {productStickers.map((p, i) => (
            <div
              key={i}
              className="absolute select-none cursor-pointer bg-black/70 text-white text-[10px] font-bold px-2 py-1 rounded-xl backdrop-blur-sm border border-white/20 flex items-center gap-1"
              style={{ bottom: `${20 + i * 14}%`, left: '8%' }}
              onClick={() => setProductStickers((a) => a.filter((_, j) => j !== i))}
              title="Tap to remove"
            >
              <Tag className="w-3 h-3" />
              {p.name}
            </div>
          ))}

          <canvas
            ref={drawCanvasRef}
            width={280}
            height={497}
            className="absolute inset-0 w-full h-full touch-none"
            style={{ opacity: activeTab === 'draw' ? 1 : 0, pointerEvents: activeTab === 'draw' ? 'auto' : 'none' }}
            onMouseDown={startDraw}
            onMouseMove={draw}
            onMouseUp={stopDraw}
            onMouseLeave={stopDraw}
            onTouchStart={startDraw}
            onTouchMove={draw}
            onTouchEnd={stopDraw}
          />
        </div>

        <div className="flex border-b border-[var(--border-line)] overflow-x-auto scrollbar-hide">
          {[
            { key: 'filters',  icon: Sliders, label: 'Filters' },
            { key: 'text',     icon: Type,    label: 'Text' },
            { key: 'stickers', icon: Smile,   label: 'Stickers' },
            { key: 'draw',     icon: Pencil,  label: 'Draw' },
            { key: 'product',  icon: Tag,     label: 'Products' },
          ].map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex-1 min-w-[60px] flex flex-col items-center gap-0.5 py-2 text-[10px] font-semibold transition-colors ${
                activeTab === key
                  ? 'text-[var(--brand-primary)] border-b-2 border-[var(--brand-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto overscroll-contain flex-1 p-3">
          {activeTab === 'filters' && (
            <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
              {FILTERS.map((f, i) => (
                <button
                  key={f.label}
                  type="button"
                  onClick={() => setFilter(i)}
                  className={`flex-shrink-0 flex flex-col items-center gap-1 ${filter === i ? 'opacity-100' : 'opacity-60 hover:opacity-80'}`}
                >
                  <div
                    className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all bg-[var(--bg-secondary)] ${
                      filter === i ? 'border-[var(--brand-primary)] scale-105' : 'border-transparent'
                    }`}
                  >
                    {displaySrc && mediaType === 'image' ? (
                      <img
                        src={displaySrc}
                        alt={f.label}
                        className="w-full h-full object-cover"
                        style={{ filter: f.css }}
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[var(--brand-primary)]/40 to-amber-400/40" style={{ filter: f.css }} />
                    )}
                  </div>
                  <span className="text-[10px] font-semibold text-[var(--text-main)]">{f.label}</span>
                </button>
              ))}
            </div>
          )}

          {activeTab === 'text' && (
            <div className="space-y-3">
              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Type overlay text..."
                rows={2}
                className="w-full bg-[var(--bg-secondary)] text-[var(--text-main)] text-sm rounded-xl p-2.5 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
              />
              <div className="flex gap-2 overflow-x-auto scrollbar-hide">
                {FONT_OPTIONS.map((f, i) => (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => setDraftFontIdx(i)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border whitespace-nowrap transition-all ${
                      draftFontIdx === i
                        ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                        : 'border-[var(--border-line)] text-[var(--text-muted)]'
                    }`}
                    style={{ fontFamily: f.value }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] mb-1 font-semibold">Text color</p>
                <div className="flex gap-2">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftColor(c)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${draftColor === c ? 'scale-110 border-[var(--brand-primary)]' : 'border-[var(--border-line)]'}`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] mb-1 font-semibold">Text background</p>
                <div className="flex gap-2">
                  {BG_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftBg(c)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${draftBg === c ? 'scale-110 border-[var(--brand-primary)]' : 'border-[var(--border-line)]'}`}
                      style={{ background: c === 'transparent' ? 'repeating-conic-gradient(#aaa 0% 25%, #fff 0% 50%) 0 0 / 8px 8px' : c }}
                    />
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!draftText.trim()) return;
                  setTextOverlays((a) => [...a, {
                    text: draftText.trim(),
                    font: FONT_OPTIONS[draftFontIdx].value,
                    color: draftColor,
                    bg: draftBg,
                    x: 50, y: 40 + a.length * 15,
                  }]);
                  setDraftText('');
                }}
                disabled={!draftText.trim()}
                className="w-full py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold disabled:opacity-40 hover:opacity-90 active:scale-95 transition-all"
              >
                Add Text to Story
              </button>
            </div>
          )}

          {activeTab === 'stickers' && (
            <div className="flex flex-wrap gap-2">
              {STICKER_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setStickers((a) => [...a, {
                    emoji,
                    x: 20 + Math.random() * 60,
                    y: 20 + Math.random() * 60,
                  }])}
                  className="text-3xl hover:scale-125 active:scale-110 transition-transform select-none"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'draw' && (
            <div className="space-y-3">
              <div>
                <p className="text-[10px] text-[var(--text-muted)] mb-1 font-semibold">Brush color</p>
                <div className="flex gap-2">
                  {DRAW_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDrawColor(c)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${drawColor === c ? 'scale-110 border-[var(--brand-primary)]' : 'border-[var(--border-line)]'}`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] mb-1 font-semibold">
                  Brush size: {drawSize}px
                </p>
                <input
                  type="range"
                  min={2} max={24} value={drawSize}
                  onChange={(e) => setDrawSize(Number(e.target.value))}
                  className="w-full accent-[var(--brand-primary)]"
                />
              </div>
              <button
                type="button"
                onClick={clearDraw}
                className="flex items-center gap-1.5 text-xs font-semibold text-rose-500 hover:text-rose-600 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear drawing
              </button>
              <p className="text-[10px] text-[var(--text-muted)]">
                Draw directly on the story preview above.
              </p>
            </div>
          )}

          {activeTab === 'product' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && searchProducts()}
                  placeholder="Search products to tag..."
                  className="flex-1 bg-[var(--bg-secondary)] text-[var(--text-main)] text-xs rounded-xl px-3 py-2 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
                <button
                  type="button"
                  onClick={searchProducts}
                  disabled={productStickerLoading}
                  className="px-3 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold disabled:opacity-40"
                >
                  {productStickerLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Find'}
                </button>
              </div>
              {productResults.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {productResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProductStickers((a) => [...a, { id: p.id, name: p.title || p.name || p.productName, price: p.price || p.basePrice }])}
                      className="w-full flex items-center gap-2 p-2 rounded-xl bg-[var(--bg-secondary)] hover:bg-[var(--bg-secondary)]/80 text-left transition-colors"
                    >
                      <Tag className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                      <span className="text-xs font-semibold text-[var(--text-main)] truncate">{p.title || p.name || p.productName}</span>
                    </button>
                  ))}
                </div>
              )}
              {productResults.length === 0 && !productStickerLoading && productQuery && (
                <p className="text-xs text-[var(--text-muted)]">No products found. Try another query.</p>
              )}
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2">
                <Music className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  <span className="font-bold block">Audio tracks planned</span>
                  Licensed music integration is not yet active; stories publish cleanly with original audio.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="p-3 border-t border-[var(--border-line)] space-y-2">
          <div className="flex gap-2 items-center">
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a note to your story... (optional)"
              className="flex-1 bg-[var(--bg-secondary)] text-[var(--text-main)] text-xs rounded-xl px-3 py-2 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)]"
            />
            <select
              value={storyVisibility}
              onChange={(e) => setStoryVisibility(e.target.value)}
              className="bg-[var(--bg-secondary)] text-[var(--text-main)] text-xs font-semibold rounded-xl px-2.5 py-2 border border-[var(--border-line)]"
              aria-label="Story visibility"
            >
              <option value="PUBLIC">Public</option>
              <option value="FOLLOWERS_ONLY">Followers</option>
              <option value="PRIVATE">Private</option>
            </select>
          </div>
          {publishError && (
            <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />{publishError}
            </div>
          )}
          <button
            type="button"
            onClick={handlePublish}
            disabled={isPublishing}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#FF5A1F] to-[#FFC83D] text-white font-bold text-sm shadow-md hover:opacity-90 active:scale-95 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
          >
            {isPublishing ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Uploading & Publishing...</>
            ) : (
              <><Send className="w-4 h-4" /> Publish to My Story</>
            )}
          </button>
        </div>
      </div>
    );
  }

  const displaySrc = croppedSrc || mediaSrc;
  const filterCss = FILTERS[filter].css;
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--border-line)]">
        <button type="button" onClick={() => setStep('decorate')} className="p-1.5 rounded-full hover:bg-[var(--bg-secondary)] transition-colors">
          <ChevronLeft className="w-5 h-5 text-[var(--text-muted)]" />
        </button>
        <span className="text-sm font-bold text-[var(--text-main)]">Story Preview</span>
        <div />
      </div>
      <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden">
        {mediaType === 'video' ? (
          <video src={displaySrc} style={{ filter: filterCss }} className="w-full h-full object-contain" controls playsInline />
        ) : (
          <img src={displaySrc} alt="Story Preview" style={{ filter: filterCss }} className="w-full h-full object-contain" />
        )}
        {textOverlays.map((t, i) => (
          <div
            key={i}
            className="absolute px-2 py-1 rounded-lg select-none"
            style={{
              top: `${t.y}%`, left: `${t.x}%`,
              transform: 'translate(-50%,-50%)',
              fontFamily: t.font,
              color: t.color,
              background: t.bg,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            {t.text}
          </div>
        ))}
        {stickers.map((s, i) => (
          <div key={i} className="absolute text-4xl select-none" style={{ top: `${s.y}%`, left: `${s.x}%`, transform: 'translate(-50%,-50%)' }}>
            {s.emoji}
          </div>
        ))}
      </div>
      <div className="p-4 border-t border-[var(--border-line)] space-y-2">
        <p className="text-xs text-[var(--text-muted)] text-center">
          Tap "Publish" to share or go back to continue editing.
        </p>
        {publishError && (
          <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />{publishError}
          </div>
        )}
        <button
          type="button"
          onClick={handlePublish}
          disabled={isPublishing}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#FF5A1F] to-[#FFC83D] text-white font-bold shadow-md hover:opacity-90 active:scale-95 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
        >
          {isPublishing ? (
            <><Loader2 className="w-4 h-4 animate-spin" /> Uploading & Publishing...</>
          ) : (
            <><Send className="w-4 h-4" /> Publish Story</>
          )}
        </button>
      </div>
    </div>
  );
}

// ── Main CreateModal ─────────────────────────────────────────────────────────

export const CreateModal = ({ isOpen, onClose, onPostCreated, onStoryCreated }) => {
  const { isAuthenticated, user, openAuthModal } = useAuth();

  const [createType, setCreateType] = useState('POST'); // 'POST' | 'STORY'

  // Post fields
  const [caption, setCaption] = useState('');
  const [postVisibility, setPostVisibility] = useState('PUBLIC');
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreview, setMediaPreview] = useState(null);
  const [productQuery, setProductQuery] = useState('');
  const [productOptions, setProductOptions] = useState([]);
  const [taggedProducts, setTaggedProducts] = useState([]);
  const [isSearchingProducts, setIsSearchingProducts] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const fileInputRef = useRef(null);

  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setErrorMessage('Please select a valid image or video file.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setErrorMessage('File size must be under 25MB.');
      return;
    }
    setErrorMessage('');
    setMediaFile(file);
    const reader = new FileReader();
    reader.onload = () => setMediaPreview(reader.result);
    reader.readAsDataURL(file);
  };

  const handleClearMedia = () => {
    setMediaFile(null);
    setMediaPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFindTaggedProduct = async () => {
    if (!productQuery.trim()) return;
    setIsSearchingProducts(true);
    try {
      const res = await catalogService.getListings({ search: productQuery.trim(), limit: 6 });
      setProductOptions(res.data?.listings || res.listings || []);
    } catch {
      setProductOptions([]);
    } finally {
      setIsSearchingProducts(false);
    }
  };

  const handlePostSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!caption.trim() && !mediaFile) {
      setErrorMessage('Please add a photo, video, or write a caption.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    try {
      let mediaAssetIds = [];
      let uploadedUrl = null;
      if (mediaFile) {
        const asset = await mediaService.uploadFile(mediaFile, {
          isPrivate: postVisibility === 'RESTRICTED',
        });
        if (!asset?.id) {
          throw new Error('Failed to upload media file.');
        }
        mediaAssetIds = [asset.id];
        uploadedUrl = asset.url || asset.secureUrl || null;
      }

      const payload = {
        caption: caption.trim() || null,
        postType: mediaFile?.type?.startsWith('video/') ? 'REEL_VIDEO' : 'STANDARD',
        visibility: postVisibility,
        mediaAssetIds,
        ...(uploadedUrl ? { mediaUrl: uploadedUrl } : {}),
        ...(taggedProducts.length > 0
          ? { listingTags: taggedProducts.map((p) => ({ listingId: p.id })) }
          : {}),
      };

      const res = await socialService.createPost(payload);
      setSuccessMessage('Post published to neighborhood feed!');
      window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      onPostCreated?.(res);
      setTimeout(() => {
        setIsSubmitting(false);
        setSuccessMessage('');
        handleClearMedia();
        setCaption('');
        setTaggedProducts([]);
        setProductOptions([]);
        setProductQuery('');
        onClose();
      }, 900);
    } catch (err) {
      setIsSubmitting(false);
      setErrorMessage(err?.message || 'Failed to publish. Please try again.');
    }
  };

  return (
    <div
      className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 select-none animate-in fade-in duration-200 overflow-hidden"
      style={{ zIndex }}
      data-lenis-prevent
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] transition-all"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Create post or story"
      >
        {/* Header tab switcher */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-1 bg-[var(--bg-secondary)] p-1 rounded-2xl border border-[var(--border-line)]">
            <button
              type="button"
              onClick={() => { setCreateType('POST'); setErrorMessage(''); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                createType === 'POST'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <PlusSquare className="w-3.5 h-3.5" />
              <span>New Post</span>
            </button>
            <button
              type="button"
              onClick={() => { setCreateType('STORY'); setErrorMessage(''); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                createType === 'STORY'
                  ? 'bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] text-white shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Add Story</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        {createType === 'STORY' ? (
          <div className="flex-1 overflow-hidden flex flex-col">
            <StoryEditor
              onPublish={(res) => {
                onStoryCreated?.(res);
                onClose();
              }}
              onCancel={onClose}
            />
          </div>
        ) : (
          <form onSubmit={handlePostSubmit} className="p-4 space-y-4 overflow-y-auto overscroll-contain flex-1">
            {/* Creator identity */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-line)] shrink-0">
                  <SafeImage
                    src={user?.avatarUrl || user?.avatar || null}
                    alt={user?.fullName || user?.name || 'You'}
                    placeholderType="avatar"
                    className="w-full h-full object-cover"
                    iconClassName="w-4 h-4"
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-xs text-[var(--text-main)] leading-tight truncate">
                    {user?.fullName || user?.displayName || user?.name || 'Local Neighbor'}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">Sharing to Neighborhood Feed</p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {POST_VISIBILITIES.map((vis) => {
                  const Icon = vis.icon;
                  const active = postVisibility === vis.value;
                  return (
                    <button
                      key={vis.value}
                      type="button"
                      onClick={() => setPostVisibility(vis.value)}
                      className={`px-2 py-1 rounded-xl text-[10px] font-bold border flex items-center gap-1 ${
                        active
                          ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                          : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border-[var(--border-line)]'
                      }`}
                      title={vis.label}
                    >
                      <Icon className="w-3 h-3" />
                      <span className="hidden sm:inline">{vis.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Caption */}
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="What did you find in your neighborhood? Mention shops, fresh finds, or tips..."
              rows={3}
              className="w-full bg-[var(--bg-secondary)]/60 text-[var(--text-main)] placeholder-[var(--text-muted)] text-sm rounded-2xl p-3 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
            />

            {/* Media */}
            {mediaPreview ? (
              <div className="relative rounded-2xl overflow-hidden aspect-video sm:aspect-square bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                {mediaFile?.type?.startsWith('video/') ? (
                  <video src={mediaPreview} controls className="w-full h-full object-cover" />
                ) : (
                  <img src={mediaPreview} alt="Preview" className="w-full h-full object-cover" />
                )}
                <button
                  type="button"
                  onClick={handleClearMedia}
                  className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white hover:bg-black transition-colors"
                  aria-label="Remove selected media"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-[var(--border-line)] hover:border-[var(--brand-primary)]/50 rounded-2xl p-6 text-center cursor-pointer transition-colors bg-[var(--bg-secondary)]/30 hover:bg-[var(--bg-secondary)]/60 flex flex-col items-center justify-center gap-2"
              >
                <div className="w-12 h-12 rounded-2xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center">
                  <Image className="w-6 h-6" />
                </div>
                <p className="text-xs font-semibold text-[var(--text-main)]">Upload photo or video</p>
                <p className="text-[11px] text-[var(--text-muted)]">PNG, JPG, MP4 up to 25MB</p>
              </div>
            )}

            <input ref={fileInputRef} type="file" accept="image/*,video/*" onChange={handleFileChange} className="hidden" />

            {/* Optional Product Listing Tag */}
            <div className="space-y-2 pt-1">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Tag a neighborhood product (optional)..."
                  className="flex-1 bg-[var(--bg-secondary)] text-[var(--text-main)] text-xs rounded-xl px-3 py-2 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
                <button
                  type="button"
                  onClick={handleFindTaggedProduct}
                  disabled={isSearchingProducts}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)]"
                >
                  {isSearchingProducts ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Tag'}
                </button>
              </div>

              {taggedProducts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {taggedProducts.map((tp) => (
                    <span
                      key={tp.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] text-[11px] font-bold"
                    >
                      <Tag className="w-3 h-3" />
                      <span>{tp.title || tp.name}</span>
                      <button
                        type="button"
                        onClick={() => setTaggedProducts((prev) => prev.filter((x) => x.id !== tp.id))}
                        className="ml-0.5 hover:opacity-75"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {productOptions.length > 0 && (
                <div className="max-h-28 overflow-y-auto space-y-1 border border-[var(--border-line)] rounded-xl p-1.5 bg-[var(--bg-secondary)]/50">
                  {productOptions.map((item) => {
                    const already = taggedProducts.some((t) => t.id === item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={already}
                        onClick={() => {
                          setTaggedProducts((prev) => [...prev, item]);
                          setProductOptions([]);
                          setProductQuery('');
                        }}
                        className="w-full flex items-center justify-between p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-left text-xs disabled:opacity-50"
                      >
                        <span className="truncate font-semibold text-[var(--text-main)]">{item.title || item.name}</span>
                        {item.price != null && (
                          <span className="text-[11px] font-bold text-[var(--brand-primary)] ml-2">
                            ₹{Number(item.price).toLocaleString('en-IN')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" /><span>{errorMessage}</span>
              </div>
            )}

            {successMessage && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" /><span>{successMessage}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || (!caption.trim() && !mediaFile)}
                className="px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-md hover:opacity-95 active:scale-95 disabled:opacity-40 transition-all flex items-center gap-1.5"
              >
                {isSubmitting ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /><span>Uploading...</span></>
                ) : (
                  <><Send className="w-3.5 h-3.5" /><span>Share Post</span></>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default CreateModal;
