// =========================================================================
// WYNKIE — Standalone Post Detail Page (/post/:postId)
// Enables deep links copied from Share / Copy Link & notification clickthroughs.
// =========================================================================

import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PostDetailContent } from '../../components/social/PostDetailModal';
import { ProductDetailModal } from './components/ProductDetailModal';
import { useCart } from '../../context/CartContext';

export const PostDetailPage = () => {
  const { postId } = useParams();
  const navigate = useNavigate();
  const { openCart } = useCart();
  const [selectedProduct, setSelectedProduct] = useState(null);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] pb-24 md:pb-12 pt-4 px-3 sm:px-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <h1 className="font-display font-bold text-base text-[var(--text-main)]">Post</h1>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-xs">
        <PostDetailContent
          postId={postId}
          onPostRemoved={() => navigate('/')}
          onSelectProduct={(prod) => setSelectedProduct(prod)}
        />
      </div>

      {selectedProduct && (
        <ProductDetailModal
          item={selectedProduct}
          isOpen={Boolean(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={() => openCart()}
        />
      )}
    </div>
  );
};

export default PostDetailPage;
