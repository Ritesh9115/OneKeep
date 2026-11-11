// =========================================================================
// WYNKIE — Creation Modal & Bottom Sheet
// Allows users to create social posts and add 24h stories
// =========================================================================

import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Image,
  Camera,
  Film,
  Sparkles,
  Loader2,
  CheckCircle,
  PlusSquare,
  Clock,
  Send,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { socialService } from '../../services/api/socialService';
import { storyService } from '../../services/api/storyService';

export const CreateModal = ({ isOpen, onClose, onPostCreated, onStoryCreated }) => {
  const { isAuthenticated, user, openAuthModal } = useAuth();

  const [createType, setCreateType] = useState('POST'); // 'POST' or 'STORY'
  const [caption, setCaption] = useState('');
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreview, setMediaPreview] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const origOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = origOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setErrorMessage('Please select a valid image or video file.');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMessage('File size must be under 15MB.');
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

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    if (!caption.trim() && !mediaPreview) {
      setErrorMessage('Please add a photo, video, or write a caption.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      if (createType === 'POST') {
        const payload = {
          caption: caption.trim() || null,
          postType: mediaFile?.type?.startsWith('video/') ? 'REEL_VIDEO' : 'STANDARD',
          mediaUrl: mediaPreview || null,
          mediaUrls: mediaPreview ? [mediaPreview] : [],
        };

        const res = await socialService.createPost(payload);
        setSuccessMessage('Post published to neighborhood feed!');
        onPostCreated?.(res);
      } else {
        const payload = {
          caption: caption.trim() || null,
          mediaUrl: mediaPreview || 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=600',
          mediaType: mediaFile?.type?.startsWith('video/') ? 'VIDEO' : 'IMAGE',
          durationSeconds: 15,
        };

        const res = await storyService.createStory(payload);
        setSuccessMessage('Story published! Active for 24 hours.');
        onStoryCreated?.(res);
      }

      setTimeout(() => {
        setIsSubmitting(false);
        setSuccessMessage('');
        handleClearMedia();
        setCaption('');
        onClose();
      }, 1200);
    } catch (err) {
      setIsSubmitting(false);
      setErrorMessage(err.message || 'Failed to publish. Please try again.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 select-none animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] transition-all"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Create post or story"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-1 bg-[var(--bg-secondary)] p-1 rounded-2xl border border-[var(--border-line)]">
            <button
              type="button"
              onClick={() => {
                setCreateType('POST');
                setErrorMessage('');
              }}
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
              onClick={() => {
                setCreateType('STORY');
                setErrorMessage('');
              }}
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

        {/* Content Body */}
        <form onSubmit={handleSubmit} className="p-4 space-y-4 overflow-y-auto">
          {/* Creator Identity Preview */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-line)] shrink-0">
              <img
                src={user?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100'}
                alt={user?.name || 'You'}
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <p className="font-semibold text-xs text-[var(--text-main)] leading-tight">
                {user?.fullName || user?.name || 'Local Neighbor'}
              </p>
              <p className="text-[10px] text-[var(--text-muted)]">
                {createType === 'POST' ? 'Sharing to Neighborhood Feed' : '24h Ephemeral Story'}
              </p>
            </div>
          </div>

          {/* Caption Input */}
          <div>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={
                createType === 'POST'
                  ? 'What did you find in your neighborhood? Mention shops, fresh finds, or tips...'
                  : 'Add a note to your story...'
              }
              rows={3}
              className="w-full bg-[var(--bg-secondary)]/60 text-[var(--text-main)] placeholder-[var(--text-muted)] text-sm rounded-2xl p-3 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
            />
          </div>

          {/* Media Preview or Upload Zone */}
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
                title="Remove media"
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
                {createType === 'POST' ? <Image className="w-6 h-6" /> : <Camera className="w-6 h-6" />}
              </div>
              <p className="text-xs font-semibold text-[var(--text-main)]">
                {createType === 'POST' ? 'Upload photo or video' : 'Capture or upload story'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">PNG, JPG, MP4 up to 15MB</p>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* Feedback Messages */}
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Footer Submit Button */}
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
              disabled={isSubmitting || (!caption.trim() && !mediaPreview)}
              className="px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-md hover:opacity-95 active:scale-95 disabled:opacity-40 transition-all flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Publishing...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>{createType === 'POST' ? 'Share Post' : 'Add to Story'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateModal;

