import React, { useState } from 'react';
import { AlertTriangle, LifeBuoy, Send, ShieldAlert } from 'lucide-react';
import { deliveryApi } from '../../services/api/deliveryApi';

export function PartnerSafetyPanel({ activeTask = null }) {
  const [incidentType, setIncidentType] = useState('SOS');
  const [sosNotes, setSosNotes] = useState('');
  const [sosStatus, setSosStatus] = useState(null);
  const [sosLoading, setSosLoading] = useState(false);

  const [category, setCategory] = useState('DELIVERY_SAFETY');
  const [priority, setPriority] = useState('HIGH');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [ticketStatus, setTicketStatus] = useState(null);
  const [ticketLoading, setTicketLoading] = useState(false);

  const [gpsAttachConsent, setGpsAttachConsent] = useState(true);

  const captureForegroundGps = () =>
    new Promise((resolve) => {
      if (!gpsAttachConsent || typeof navigator === 'undefined' || !navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: Math.round(pos.coords.accuracy || 0),
            capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
          }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 4000, maximumAge: 15000 }
      );
    });

  const handleTriggerSos = async () => {
    setSosLoading(true);
    setSosStatus(null);
    try {
      const gps = await captureForegroundGps();
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `sos-${crypto.randomUUID()}`
          : `sos-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
      const gpsSuffix = gps
        ? ` [Device GPS ±${gps.accuracyMeters}m at ${gps.capturedAt}]`
        : gpsAttachConsent
          ? ' [Device GPS unavailable or permission denied]'
          : '';
      const res = await deliveryApi.triggerSos({
        deliveryTaskId: activeTask?.id || undefined,
        batchId: activeTask?.batchId || undefined,
        incidentType,
        latitude: gps?.latitude,
        longitude: gps?.longitude,
        description: `${sosNotes.trim() || 'Emergency SOS triggered'}${gpsSuffix}`.trim(),
        idempotencyKey,
      });
      const responderMsg = res?.duplicateSuppressed
        ? `Active SOS already logged (${res.incident?.incidentNumber || 'open'}).`
        : res?.notificationStatus === 'QUEUED_FOR_RESPONDERS'
          ? `SOS incident ${res?.incident?.incidentNumber || ''} recorded and queued for ${res.respondersResolvedCount} authorized responder(s).`
          : `SOS incident ${res?.incident?.incidentNumber || ''} recorded, but responder notification is pending/unconfigured (no active geo-scoped responders found).`;
      setSosStatus({
        ok: true,
        message: `${responderMsg} Note: this is an in-app alert only — no automated call or SMS was placed; dial 112 for immediate physical emergencies.`,
      });
      setSosNotes('');
    } catch (err) {
      setSosStatus({ ok: false, message: err?.message || 'Unable to log SOS alert.' });
    } finally {
      setSosLoading(false);
    }
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    setTicketLoading(true);
    setTicketStatus(null);
    try {
      const res = await deliveryApi.createSupportTicket({
        deliveryTaskId: activeTask?.id || undefined,
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
      });
      setTicketStatus({
        ok: true,
        message: `Support ticket ${res?.ticket?.ticketNumber || ''} submitted.`,
      });
      setSubject('');
      setDescription('');
    } catch (err) {
      setTicketStatus({ ok: false, message: err?.message || 'Unable to submit support ticket.' });
    } finally {
      setTicketLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-rose-500/30 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-500" />
            <h3 className="text-sm font-extrabold font-['Outfit']">Safety &amp; SOS Escalation</h3>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500">
            Admin + Care Alert
          </span>
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">
          Triggering SOS creates an audited safety incident for WYNKIE Admin &amp; Customer Care. It does not place an automated phone call or SMS — call 112 for immediate physical emergencies.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <select
            value={incidentType}
            onChange={(e) => setIncidentType(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold"
          >
            <option value="SOS">SOS — Immediate Safety</option>
            <option value="ACCIDENT">Road Accident / Injury</option>
            <option value="THREAT">Harassment / Threat</option>
            <option value="MEDICAL">Medical Emergency</option>
            <option value="VEHICLE_BREAKDOWN">Vehicle Breakdown</option>
          </select>
          <input
            type="text"
            value={sosNotes}
            onChange={(e) => setSosNotes(e.target.value)}
            placeholder="Optional details (location landmark, issue)"
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          />
        </div>

        <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] cursor-pointer">
          <input
            type="checkbox"
            checked={gpsAttachConsent}
            onChange={(e) => setGpsAttachConsent(e.target.checked)}
            className="rounded"
          />
          <span>Attach current foreground device GPS coordinates (if permitted)</span>
        </label>

        <button
          type="button"
          disabled={sosLoading}
          onClick={handleTriggerSos}
          className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-60"
        >
          <AlertTriangle className="w-4 h-4" />
          <span>{sosLoading ? 'Logging SOS...' : 'Trigger Safety SOS Alert'}</span>
        </button>

        {sosStatus && (
          <p className={`text-[11px] font-semibold ${sosStatus.ok ? 'text-emerald-600' : 'text-rose-500'}`}>
            {sosStatus.message}
          </p>
        )}
      </div>

      <form onSubmit={handleCreateTicket} className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex items-center gap-2">
          <LifeBuoy className="w-4 h-4 text-[#FF5722]" />
          <h3 className="text-sm font-extrabold font-['Outfit']">Partner Support Ticket</h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          >
            <option value="DELIVERY_SAFETY">Delivery Safety</option>
            <option value="PAYOUT_EARNINGS">Payout &amp; Earnings</option>
            <option value="TASK_ISSUE">Task / Handover Issue</option>
            <option value="OTHER">Other</option>
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          >
            <option value="NORMAL">Normal</option>
            <option value="HIGH">High</option>
            <option value="URGENT">Urgent</option>
          </select>
        </div>

        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Ticket subject"
          required
          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
        />
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe your issue..."
          required
          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
        />

        <button
          type="submit"
          disabled={ticketLoading}
          className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{ticketLoading ? 'Submitting...' : 'Submit Support Ticket'}</span>
        </button>

        {ticketStatus && (
          <p className={`text-[11px] font-semibold ${ticketStatus.ok ? 'text-emerald-600' : 'text-rose-500'}`}>
            {ticketStatus.message}
          </p>
        )}
      </form>
    </div>
  );
}
