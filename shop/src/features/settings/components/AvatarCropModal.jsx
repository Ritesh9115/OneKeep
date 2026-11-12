// =========================================================================
// WYNKIE — Profile Picture Selection, Crop & Upload Modal
// Uses react-easy-crop for interactive circular avatar framing, canvas crop
// export, mediaService upload (Cloudinary direct-upload), and /users/me bind.
// =========================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Cropper from 'react-easy-crop';
import { X, Upload, ZoomIn, ZoomOut, Loader2, AlertCircle, Camera, Check } from 'lucide-react';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { mediaService } from '../../../services/api/mediaService';
import { userService } from '../../../services/api/userService';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read selected image file'));
    reader.readAsDataURL(file);
  });
}

async function createCroppedAvatarFile(imageSrc, croppedAreaPixels, originalFile) {
  if (!imageSrc || !croppedAreaPixels || typeof document === 'undefined') {
    return originalFile;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = Math.min(Math.max(Math.round(croppedAreaPixels.width || 512), 256), 1024);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(originalFile);
          return;
        }

        ctx.drawImage(
          img,
          croppedAreaPixels.x,
          croppedAreaPixels.y,
          croppedAreaPixels.width,
          croppedAreaPixels.height,
          0,
          0,
          size,
          size
        );

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(originalFile);
              return;
            }
            const safeName = (originalFile?.name || 'avatar').replace(/\.[^.]+$/, '');
            const croppedFile = new File([blob], `${safeName}-cropped.jpg`, {
              type: 'image/jpeg',
            });
            resolve(croppedFile);
          },
          'image/jpeg',
          0.92
        );
      } catch {
        resolve(originalFile);
      }
    };
    img.onerror = () => resolve(originalFile);
    img.src = imageSrc;
  });
}

export const AvatarCropModal = ({ isOpen, onClose, initialFile = null, onUploaded }) => {
  const { zIndex } = useBodyScrollLock(Boolean(isOpen), onClose);

  const fileInputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [imageSrc, setImageSrc] = useState('');
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState('');

  const loadFile = useCallback(async (file) => {
    if (!file) return;
    if (!file.type?.startsWith('image/')) {
      setError('Please choose a valid JPG, PNG, or WebP image file.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError('Profile image must be 12 MB or smaller.');
      return;
    }

    setError('');
    setSelectedFile(file);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setImageSrc(dataUrl);
    } catch (err) {
      setError(err?.message || 'Unable to preview the selected image.');
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setSelectedFile(null);
      setImageSrc('');
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);
      setError('');
      setIsUploading(false);
      return;
    }

    if (initialFile) {
      loadFile(initialFile);
    }
  }, [isOpen, initialFile, loadFile]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      loadFile(file);
    }
    e.target.value = '';
  };

  const handleUpload = async () => {
    if (!selectedFile || isUploading) {
      setError('Please select a photo before saving.');
      return;
    }

    setIsUploading(true);
    setError('');
    try {
      const fileToUpload = await createCroppedAvatarFile(imageSrc, croppedAreaPixels, selectedFile);
      const uploadedAsset = await mediaService.uploadFile(fileToUpload, {
        isPrivate: false,
        maxDimension: 1024,
      });

      if (!uploadedAsset?.id) {
        throw new Error('Upload completed without a valid media identifier.');
      }

      const updatedUser = await userService.updateMyProfile({
        avatarMediaId: uploadedAsset.id,
      });

      onUploaded?.(updatedUser, uploadedAsset);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Unable to upload profile picture. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label="Update profile photo"
        data-lenis-prevent
      >
        <div
          className="w-full sm:max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-line)] shrink-0">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--brand-primary)]" />
            <h3 className="font-display font-extrabold text-base text-[var(--text-main)]">
              Crop Profile Photo
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors disabled:opacity-50"
            aria-label="Close photo crop dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
            data-testid="avatar-crop-file-input"
          />

          {!imageSrc ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-12 px-6 rounded-2xl border-2 border-dashed border-[var(--border-line)] hover:border-[var(--brand-primary)] bg-[var(--bg-secondary)]/50 flex flex-col items-center justify-center gap-2 text-center transition-colors"
            >
              <div className="w-12 h-12 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <span className="text-sm font-bold text-[var(--text-main)]">
                Choose Photo from Device
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                JPG, PNG or WebP up to 12 MB
              </span>
            </button>
          ) : (
            <div className="space-y-4">
              <div className="relative w-full h-64 sm:h-72 rounded-2xl overflow-hidden bg-neutral-950 border border-[var(--border-line)]">
                <Cropper
                  image={imageSrc}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  cropShape="round"
                  showGrid={false}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(_, areaPixels) => setCroppedAreaPixels(areaPixels)}
                />
              </div>

              {/* Zoom control */}
              <div className="flex items-center gap-3 px-1">
                <ZoomOut className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  aria-label="Zoom profile photo"
                  className="flex-1 accent-[var(--brand-primary)] cursor-pointer"
                />
                <ZoomIn className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              </div>

              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="truncate max-w-[200px]">{selectedFile?.name || 'Selected image'}</span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="font-bold text-[var(--brand-primary)] hover:underline disabled:opacity-50"
                >
                  Choose another photo
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[var(--border-line)] flex items-center justify-end gap-2.5 shrink-0 bg-[var(--bg-card)]">
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="px-4 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-main)] hover:opacity-80 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleUpload}
            disabled={!selectedFile || isUploading}
            className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm hover:opacity-95 disabled:opacity-50"
          >
            {isUploading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Save Photo</span>
              </>
            )}
          </button>
        </div>
      </div>
      </div>
    </OverlayPortal>
  );
};

export default AvatarCropModal;
