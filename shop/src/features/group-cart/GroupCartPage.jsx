import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, MessageSquare, ShoppingBag, CreditCard, RefreshCw, UserPlus, Flag } from 'lucide-react';
import { groupCartService } from '../../services/api/groupCartService';

export function GroupCartPage() {
  const queryClient = useQueryClient();
  const [selectedCartId, setSelectedCartId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState(null);
  const [messageText, setMessageText] = useState('');
  const [qrResult, setQrResult] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const { data: listData } = useQuery({
    queryKey: ['group-carts'],
    queryFn: () => groupCartService.listMyGroupCarts(),
  });
  const groupCarts = listData?.groupCarts || [];
  const activeCartId = selectedCartId || groupCarts[0]?.id || '';

  const { data: detailData } = useQuery({
    queryKey: ['group-cart-detail', activeCartId],
    enabled: Boolean(activeCartId),
    queryFn: () => groupCartService.getGroupCartDetails(activeCartId),
  });

  const { data: msgData } = useQuery({
    queryKey: ['group-cart-messages', activeCartId],
    enabled: Boolean(activeCartId),
    queryFn: () => groupCartService.getMessages(activeCartId),
  });

  const cart = detailData?.groupCart || null;
  const summary = detailData?.summary || null;
  const messages = msgData?.messages || [];
  const latestAttempt = cart?.checkoutAttempts?.[0] || null;

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await groupCartService.createGroupCart({ title: newTitle });
      setNewTitle('');
      if (res?.groupCart?.id) setSelectedCartId(res.groupCart.id);
      await queryClient.invalidateQueries({ queryKey: ['group-carts'] });
      setNotice('Group Cart & connected Group DM created.');
    } catch (err) {
      setError(err?.message || 'Unable to create group cart.');
    }
  };

  const handleJoinInvite = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await groupCartService.respondToInvite({ token: inviteTokenInput, action: 'ACCEPT' });
      setInviteTokenInput('');
      if (res?.groupCartId) setSelectedCartId(res.groupCartId);
      await queryClient.invalidateQueries({ queryKey: ['group-carts'] });
      setNotice('Joined Group Cart.');
    } catch (err) {
      setError(err?.message || 'Unable to redeem invite.');
    }
  };

  const handleCreateInvite = async () => {
    setError('');
    try {
      const res = await groupCartService.createInvite(activeCartId, {});
      setGeneratedInvite(res);
    } catch (err) {
      setError(err?.message || 'Unable to generate invite.');
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!messageText.trim()) return;
    setError('');
    try {
      await groupCartService.sendMessage(activeCartId, { messageText });
      setMessageText('');
      await queryClient.invalidateQueries({ queryKey: ['group-cart-messages', activeCartId] });
    } catch (err) {
      setError(err?.message || 'Unable to send message.');
    }
  };

  const handleInitiateCheckout = async () => {
    setError('');
    try {
      await groupCartService.initiateCheckout(activeCartId, {
        idempotencyKey: `grp_ui_chk_${Date.now()}`,
      });
      await queryClient.invalidateQueries({ queryKey: ['group-cart-detail', activeCartId] });
      setNotice('Split-payment checkout started (5-min reservation, 15-min payment window).');
    } catch (err) {
      setError(err?.message || 'Unable to start group checkout.');
    }
  };

  const handlePayContribution = async (contributionId) => {
    setError('');
    try {
      const res = await groupCartService.payContribution(contributionId, {
        paymentMethod: 'UPI',
        idempotencyKey: `grp_pay_${Date.now()}`,
      });
      setQrResult(res?.qr || res?.contribution);
      await queryClient.invalidateQueries({ queryKey: ['group-cart-detail', activeCartId] });
    } catch (err) {
      setError(err?.message || 'Unable to initiate contribution payment.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-color)] pb-4">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Users className="w-5 h-5 text-[var(--accent-primary)]" />
            WYNKIE Group Carts & Split Checkout
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Shop collaboratively with friends & family, chat in one connected Group DM, and pay your split share.
          </p>
        </div>
      </header>

      {error && <div className="p-3 rounded-xl bg-red-500/10 text-red-600 text-xs font-semibold">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-700 text-xs font-semibold">{notice}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form onSubmit={handleCreateGroup} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 flex gap-2">
          <input
            required
            placeholder="New Group Cart title (e.g. Weekend Party)"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold">
            Create Group Cart
          </button>
        </form>

        <form onSubmit={handleJoinInvite} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 flex gap-2">
          <input
            required
            placeholder="Paste Invite Token"
            value={inviteTokenInput}
            onChange={(e) => setInviteTokenInput(e.target.value)}
            className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <button type="submit" className="px-4 py-2 rounded-xl border border-[var(--border-color)] text-xs font-bold">
            Join Group
          </button>
        </form>
      </div>

      {groupCarts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {groupCarts.map((gc) => (
            <button
              key={gc.id}
              type="button"
              onClick={() => setSelectedCartId(gc.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                activeCartId === gc.id
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'border-[var(--border-color)]'
              }`}
            >
              {gc.title} ({gc.status})
            </button>
          ))}
        </div>
      )}

      {cart && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4" /> {cart.title} — Shared Items (v{cart.version})
                </h2>
                <button
                  type="button"
                  onClick={handleCreateInvite}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs font-bold flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Invite
                </button>
              </div>

              {generatedInvite && (
                <div className="p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-[11px] font-mono break-all">
                  Invite Token (single-use): {generatedInvite.token}
                </div>
              )}

              <div className="space-y-2 text-xs">
                {(cart.items || []).map((it) => (
                  <div key={it.id} className="flex justify-between items-center p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                    <div>
                      <div className="font-semibold">Variant {it.listingVariantId.slice(0, 8)}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Qty: {it.quantity} • Added by {it.addedByUserId.slice(0, 8)}
                      </div>
                    </div>
                    <div className="font-bold">₹{it.unitPriceSnapshot}</div>
                  </div>
                ))}
                {(cart.items || []).length === 0 && (
                  <p className="text-xs text-[var(--text-muted)]">No items in this shared cart yet.</p>
                )}
              </div>

              {summary && (
                <div className="pt-3 border-t border-[var(--border-color)] flex items-center justify-between text-sm font-bold">
                  <span>Subtotal: ₹{summary.subtotalAmount}</span>
                  {cart.status === 'ACTIVE' && (cart.items || []).length > 0 && (
                    <button
                      type="button"
                      onClick={handleInitiateCheckout}
                      className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold flex items-center gap-1"
                    >
                      <CreditCard className="w-4 h-4" /> Start Split Checkout
                    </button>
                  )}
                </div>
              )}
            </div>

            {latestAttempt && (
              <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <RefreshCw className="w-4 h-4" /> Split Checkout Attempt #{latestAttempt.attemptNumber} (Round {latestAttempt.revisionRound})
                  </h3>
                  <span className="text-xs font-bold">{latestAttempt.status}</span>
                </div>
                <div className="space-y-2 text-xs">
                  {(latestAttempt.contributions || []).map((c) => (
                    <div key={c.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                      <div>
                        <span className="font-mono">{c.userId.slice(0, 8)}</span>
                        <span className="ml-2 font-bold">₹{c.allocatedAmount}</span>
                        <span className="ml-2 text-[var(--text-muted)]">{c.status}</span>
                      </div>
                      {c.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => handlePayContribution(c.id)}
                          className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          Pay Share
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {qrResult?.qrPayload && (
                  <div className="p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-[11px] font-mono break-all">
                    UPI QR Payload: {qrResult.qrPayload}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 flex flex-col h-[460px]">
            <h2 className="text-sm font-bold flex items-center gap-2 mb-3">
              <MessageSquare className="w-4 h-4" /> Connected Group DM
            </h2>
            <div className="flex-1 overflow-y-auto space-y-2 text-xs mb-3">
              {messages.map((m) => (
                <div key={m.id} className="p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>{m.senderType === 'SYSTEM' ? 'System' : m.senderUserId.slice(0, 8)}</span>
                    <button
                      type="button"
                      onClick={() => groupCartService.reportContent(activeCartId, { messageId: m.id, targetUserId: m.senderUserId, reason: 'Inappropriate message' })}
                      title="Report message"
                    >
                      <Flag className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="mt-0.5">{m.messageText}</div>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendMessage} className="flex gap-2">
              <input
                placeholder="Discuss items or split..."
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
              />
              <button type="submit" className="px-3 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold">
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default GroupCartPage;
