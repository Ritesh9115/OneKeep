import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Plus, Share2, Trash2, Users } from 'lucide-react';
import QRCode from 'qrcode';
import { groupCartService } from '../../services/api/groupCartService';
import { userService } from '../../services/api/userService';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { Field, Notice, PrimaryButton, inputClass } from '../verticals/components/shared';

const CART_STATUS = {
  ACTIVE: 'Open',
  CHECKOUT_IN_PROGRESS: 'Waiting for payments',
  REVISION_REQUIRED: 'Needs another try',
  COMPLETED: 'Ordered',
  EXPIRED: 'Ended',
  CANCELLED: 'Cancelled',
};
const SHARE_STATUS = {
  PENDING: 'Not paid yet',
  UPI_PENDING: 'Payment being checked',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  REQUIRES_RECONFIRMATION: 'Amount changed',
  REFUND_PENDING: 'Refund on the way',
  REFUNDED: 'Refunded',
};
const PAYABLE = ['PENDING', 'FAILED'];
const rupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const panel = 'rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 sm:p-5';
const newKey = (name) => `${name}_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random()}`}`;

/** Accepts a full invite link or just the code from it. */
export function readInviteCode(text) {
  const value = String(text || '').trim();
  const match = /[?&]invite=([^&#\s]+)/.exec(value);
  return match ? decodeURIComponent(match[1]) : value;
}

function PaymentQr({ payload }) {
  const [image, setImage] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(String(payload), { width: 480, margin: 1 })
      .then((url) => live && setImage(url))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [payload]);
  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-main)] p-4 text-center">
      <p className="text-sm font-bold">Scan with any UPI app to pay your share</p>
      {image && <img src={image} alt="UPI payment QR code" className="mx-auto h-56 w-56 rounded-xl bg-white p-2" />}
      {failed && <p className="text-sm text-red-600">We could not draw the QR code. Please tap "Pay my share" again.</p>}
      {/^upi:/i.test(payload) && (
        <a href={payload} className="inline-flex min-h-[44px] items-center font-bold text-[var(--brand-primary)] sm:hidden">
          Open my UPI app
        </a>
      )}
      <p className="text-xs text-[var(--text-muted)]">This page updates by itself after you pay.</p>
    </div>
  );
}

export function GroupCartPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { cart: myCart } = useCart();
  const [params, setParams] = useSearchParams();
  const [selectedCartId, setSelectedCartId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [inviteText, setInviteText] = useState(() => params.get('invite') || '');
  const [inviteLink, setInviteLink] = useState('');
  const [messageText, setMessageText] = useState('');
  const [addressId, setAddressId] = useState('');
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const checkoutKey = useRef('');

  const list = useQuery({ queryKey: ['group-carts'], queryFn: () => groupCartService.listMyGroupCarts() });
  const groupCarts = list.data?.groupCarts || [];
  const activeCartId = selectedCartId || groupCarts[0]?.id || '';

  const { data: detail } = useQuery({
    queryKey: ['group-cart-detail', activeCartId],
    enabled: Boolean(activeCartId),
    queryFn: () => groupCartService.getGroupCartDetails(activeCartId),
    // Friends pay from their own phones, so keep the list fresh while money is due.
    refetchInterval: (query) => (query.state.data?.groupCart?.status === 'CHECKOUT_IN_PROGRESS' ? 5000 : 20000),
  });
  const { data: chat } = useQuery({
    queryKey: ['group-cart-messages', activeCartId],
    enabled: Boolean(activeCartId),
    queryFn: () => groupCartService.getMessages(activeCartId),
    refetchInterval: 10000,
  });

  const cart = detail?.groupCart || null;
  const members = (cart?.members || []).filter((m) => !m.status || m.status === 'ACTIVE');
  const items = cart?.items || [];
  const isOwner = Boolean(cart && user?.id && cart.ownerUserId === user.id);
  const canEdit = ['ACTIVE', 'REVISION_REQUIRED'].includes(cart?.status);
  const attempt = cart?.checkoutAttempts?.[0] || null;
  const showAttempt = attempt && cart.status !== 'ACTIVE';
  const myShare = attempt?.contributions?.find((c) => c.userId === user?.id);
  const timeUp = Boolean(attempt?.reservationExpiresAt && new Date(attempt.reservationExpiresAt).getTime() < Date.now());
  const addable = (myCart?.items || []).filter((i) => i.listingVariantId && i.branchId);

  const { data: addresses = [] } = useQuery({
    queryKey: ['my-addresses'],
    enabled: isOwner,
    queryFn: ({ signal }) => userService.listAddresses(signal),
  });
  const deliveryId = addressId || addresses.find((a) => a.isDefaultDelivery)?.id || addresses[0]?.id || '';

  const nameOf = (userId) => {
    if (userId === user?.id) return 'You';
    return cart?.members?.find((m) => m.userId === userId)?.displayName || 'Friend';
  };

  const run = async (name, work, failText) => {
    if (busy) return;
    setBusy(name);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (err) {
      setError(err?.message || failText);
    } finally {
      setBusy('');
    }
  };
  const refreshCart = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['group-cart-detail', activeCartId] }),
      queryClient.invalidateQueries({ queryKey: ['group-carts'] }),
    ]);
  const openCart = (id) => {
    setSelectedCartId(id);
    setInviteLink('');
    setQr(null);
    checkoutKey.current = '';
  };

  const createGroup = (e) => {
    e.preventDefault();
    run('create', async () => {
      const res = await groupCartService.createGroupCart({ title: newTitle.trim() });
      setNewTitle('');
      if (res?.groupCart?.id) openCart(res.groupCart.id);
      await queryClient.invalidateQueries({ queryKey: ['group-carts'] });
      setNotice('Your shared cart is ready. Invite your friends.');
    }, 'Could not start a shared cart.');
  };

  const joinGroup = (e) => {
    e.preventDefault();
    run('join', async () => {
      const res = await groupCartService.respondToInvite({ token: readInviteCode(inviteText), action: 'ACCEPT' });
      setInviteText('');
      setParams({}, { replace: true });
      if (res?.groupCartId) openCart(res.groupCartId);
      await queryClient.invalidateQueries({ queryKey: ['group-carts'] });
      setNotice('You have joined the shared cart.');
    }, 'This invite does not work. Ask your friend for a new one.');
  };

  const invite = () =>
    run('invite', async () => {
      const res = await groupCartService.createInvite(activeCartId, {});
      const link = `${window.location.origin}/group-carts?invite=${encodeURIComponent(res.token)}`;
      setInviteLink(link);
      if (navigator.share) await navigator.share({ title: `Join "${cart.title}" on WYNKIE`, url: link }).catch(() => {});
    }, 'Could not make an invite.');

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setNotice('Link copied. Send it to one friend.');
    } catch {
      setError('Could not copy. Press and hold the link to copy it.');
    }
  };

  const addFromMyCart = (item) =>
    run(`add-${item.id}`, async () => {
      await groupCartService.addCartItem(activeCartId, {
        listingVariantId: item.listingVariantId,
        branchId: item.branchId,
        quantity: item.quantity,
      });
      await refreshCart();
    }, 'Could not add this item.');

  const removeItem = (item) =>
    run(`remove-${item.id}`, async () => {
      await groupCartService.removeCartItem(activeCartId, item.id, item.version || 1);
      await refreshCart();
    }, 'Could not remove this item.');

  const startCheckout = () =>
    run('checkout', async () => {
      // One key per try, so a repeated tap or a lost reply cannot start two payments.
      checkoutKey.current = checkoutKey.current || newKey('grp');
      if (attempt && cart.status !== 'ACTIVE') {
        await groupCartService.reviseCheckout(activeCartId, { reason: 'Trying the payment again', idempotencyKey: checkoutKey.current });
      } else {
        await groupCartService.initiateCheckout(activeCartId, { shippingAddressId: deliveryId, idempotencyKey: checkoutKey.current });
      }
      checkoutKey.current = '';
      setQr(null);
      await refreshCart();
      setNotice('Everyone can now pay their share. Items are held for 5 minutes.');
    }, 'Could not start the payment.');

  const payShare = (share) =>
    run('pay', async () => {
      const res = await groupCartService.payContribution(share.id, { paymentMethod: 'UPI', idempotencyKey: newKey('grp_pay') });
      setQr(res?.qr?.qrPayload || res?.contribution?.qrPayload || null);
      await refreshCart();
    }, 'Could not start your payment.');

  const agreeToNewAmount = (share) =>
    run('agree', async () => {
      await groupCartService.confirmRevision(share.id, attempt.revisionRound);
      await refreshCart();
    }, 'Could not save this. Please try again.');

  const sendMessage = (e) => {
    e.preventDefault();
    if (!messageText.trim()) return;
    run('message', async () => {
      await groupCartService.sendMessage(activeCartId, { messageText: messageText.trim() });
      setMessageText('');
      await queryClient.invalidateQueries({ queryKey: ['group-cart-messages', activeCartId] });
    }, 'Message not sent. Please try again.');
  };

  const report = (message) => {
    if (!window.confirm('Report this message to WYNKIE?')) return;
    run('report', async () => {
      await groupCartService.reportContent(activeCartId, {
        messageId: message.id,
        targetUserId: message.senderUserId,
        reason: 'Inappropriate message',
      });
      setNotice('Thank you. We will check this message.');
    }, 'Could not send the report.');
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 pb-28 sm:px-6">
      <header>
        <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold sm:text-3xl">
          <Users className="h-6 w-6 text-[var(--brand-primary)]" /> Shop with friends
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">Fill one cart together. Everyone pays their own share.</p>
      </header>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-4 md:grid-cols-2">
        <form onSubmit={createGroup} className={`${panel} space-y-3`}>
          <Field label="Start a shared cart">
            <input required minLength={2} maxLength={150} placeholder="Name it, like Weekend party" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className={inputClass} />
          </Field>
          <PrimaryButton type="submit" disabled={busy === 'create'}>Start</PrimaryButton>
        </form>
        <form onSubmit={joinGroup} className={`${panel} space-y-3`}>
          <Field label="Join a friend's cart">
            <input required placeholder="Paste the invite link" value={inviteText} onChange={(e) => setInviteText(e.target.value)} className={inputClass} />
          </Field>
          <PrimaryButton type="submit" disabled={busy === 'join'}>Join</PrimaryButton>
        </form>
      </div>

      {list.isError && <Notice tone="error">We could not load your shared carts. Please check your internet.</Notice>}

      {groupCarts.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {groupCarts.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={activeCartId === g.id}
              onClick={() => openCart(g.id)}
              className={`min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-bold ${
                activeCartId === g.id ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white' : 'border-[var(--border-line)] bg-[var(--bg-card)]'
              }`}
            >
              {g.title}
            </button>
          ))}
        </div>
      )}

      {cart && (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <section className={`${panel} space-y-4`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">{cart.title}</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {CART_STATUS[cart.status] || 'Open'}
                    {members.length > 0 && ` • ${members.map((m) => nameOf(m.userId)).join(', ')}`}
                  </p>
                </div>
                {canEdit && (
                  <button type="button" disabled={busy === 'invite'} onClick={invite} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border-line)] px-4 text-sm font-bold">
                    <Share2 className="h-4 w-4" /> Invite a friend
                  </button>
                )}
              </div>

              {inviteLink && (
                <div className="space-y-2 rounded-xl bg-[var(--bg-secondary)] p-3 text-sm">
                  <p>This link works for one friend. Make a new one for each person.</p>
                  <p className="break-all text-xs text-[var(--text-muted)]">{inviteLink}</p>
                  <button type="button" onClick={copyInvite} className="min-h-[40px] font-bold text-[var(--brand-primary)]">Copy link</button>
                </div>
              )}

              {items.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Nothing here yet. Add something from your cart below.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-line)]">
                  {items.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{item.title || 'Item'}</p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {[item.shopName, `${Number(item.quantity)} pcs`, `Added by ${nameOf(item.addedByUserId)}`].filter(Boolean).join(' • ')}
                        </p>
                      </div>
                      <span className="text-sm font-bold">{rupees(Number(item.unitPriceSnapshot) * Number(item.quantity))}</span>
                      {canEdit && (isOwner || item.addedByUserId === user?.id) && (
                        <button type="button" disabled={Boolean(busy)} onClick={() => removeItem(item)} aria-label={`Remove ${item.title || 'item'}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-red-600">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {items.length > 0 && (
                <p className="flex justify-between border-t border-[var(--border-line)] pt-3 text-sm font-bold">
                  <span>Items total</span>
                  <span>{rupees(detail?.summary?.subtotalAmount)}</span>
                </p>
              )}

              {canEdit && isOwner && items.length > 0 && (
                <div className="space-y-3">
                  {!attempt || cart.status === 'ACTIVE' ? (
                    <Field label="Deliver to">
                      <select value={deliveryId} onChange={(e) => setAddressId(e.target.value)} className={inputClass}>
                        {addresses.length === 0 && <option value="">No saved address</option>}
                        {addresses.map((a) => (
                          <option key={a.id} value={a.id}>{`${a.addressLabel || 'Address'} – ${a.addressLine1}, ${a.city}`}</option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  {addresses.length === 0 && (
                    <Link to="/settings" className="block text-sm font-semibold text-[var(--brand-primary)]">Add your address first</Link>
                  )}
                  <PrimaryButton className="w-full" disabled={busy === 'checkout' || !deliveryId} onClick={startCheckout}>
                    {busy === 'checkout' ? 'Starting…' : 'Split the bill and pay'}
                  </PrimaryButton>
                </div>
              )}
              {canEdit && !isOwner && items.length > 0 && (
                <p className="text-sm text-[var(--text-muted)]">{nameOf(cart.ownerUserId)} will start the payment when everyone is ready.</p>
              )}
            </section>

            {canEdit && (
              <section className={`${panel} space-y-3`}>
                <h2 className="text-base font-bold">Add from your cart</h2>
                {addable.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">
                    Your own cart is empty. <Link to="/search" className="font-semibold text-[var(--brand-primary)]">Find something</Link>, add it to your cart, then come back.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-line)]">
                    {addable.map((item) => (
                      <li key={item.id} className="flex items-center gap-3 py-2.5">
                        <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                        <button type="button" disabled={Boolean(busy)} onClick={() => addFromMyCart(item)} className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--border-line)] px-3 text-sm font-bold">
                          <Plus className="h-4 w-4" /> Add
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {showAttempt && (
              <section className={`${panel} space-y-4`}>
                <h2 className="text-base font-bold">Who pays what</h2>
                <ul className="divide-y divide-[var(--border-line)]">
                  {(attempt.contributions || []).map((share) => (
                    <li key={share.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="font-semibold">{nameOf(share.userId)}</span>
                      <span className="text-right">
                        <span className="block font-bold">{rupees(share.allocatedAmount)}</span>
                        <span className={share.status === 'PAID' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--text-muted)]'}>{SHARE_STATUS[share.status] || 'Being checked'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                {cart.status === 'CHECKOUT_IN_PROGRESS' && !timeUp && myShare?.status === 'REQUIRES_RECONFIRMATION' && (
                  <PrimaryButton className="w-full" disabled={busy === 'agree'} onClick={() => agreeToNewAmount(myShare)}>OK, I will pay {rupees(myShare.allocatedAmount)}</PrimaryButton>
                )}
                {cart.status === 'CHECKOUT_IN_PROGRESS' && !timeUp && PAYABLE.includes(myShare?.status) && (
                  <PrimaryButton className="w-full" disabled={busy === 'pay'} onClick={() => payShare(myShare)}>
                    {busy === 'pay' ? 'Getting your QR code…' : `Pay my share (${rupees(myShare.allocatedAmount)})`}
                  </PrimaryButton>
                )}
                {qr && myShare?.status !== 'PAID' && !timeUp && <PaymentQr payload={qr} />}
                {cart.status === 'CHECKOUT_IN_PROGRESS' && timeUp && (
                  <Notice>
                    The 5 minutes are over. {isOwner ? 'Start again to hold the items.' : `Ask ${nameOf(cart.ownerUserId)} to start again.`}
                    {isOwner && (
                      <button type="button" disabled={busy === 'checkout'} onClick={startCheckout} className="mt-2 block min-h-[40px] font-bold text-[var(--brand-primary)]">Start again</button>
                    )}
                  </Notice>
                )}
              </section>
            )}
          </div>

          <section className={`${panel} flex h-[28rem] flex-col`}>
            <h2 className="mb-3 text-base font-bold">Group chat</h2>
            <ul className="mb-3 flex-1 space-y-2 overflow-y-auto text-sm">
              {(chat?.messages || []).map((m) => (
                <li key={m.id} className="rounded-xl bg-[var(--bg-secondary)] p-3">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>{m.senderType === 'SYSTEM' ? 'WYNKIE' : nameOf(m.senderUserId)}</span>
                    {m.senderType !== 'SYSTEM' && m.senderUserId !== user?.id && (
                      <button type="button" onClick={() => report(m)} aria-label="Report this message" className="p-1.5">
                        <Flag className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="break-words">{m.messageText}</p>
                </li>
              ))}
            </ul>
            <form onSubmit={sendMessage} className="flex gap-2">
              <input aria-label="Message" placeholder="Write a message" value={messageText} maxLength={2000} onChange={(e) => setMessageText(e.target.value)} className={inputClass} />
              <PrimaryButton type="submit" disabled={busy === 'message' || !messageText.trim()}>Send</PrimaryButton>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

export default GroupCartPage;
