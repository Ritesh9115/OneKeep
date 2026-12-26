import React, { useState } from 'react';
import { Phone } from 'lucide-react';
import { deliveryApi } from '../../services/api/deliveryApi';

const INCIDENTS = [
  ['SOS', 'I am not safe'],
  ['ACCIDENT', 'Road accident'],
  ['MEDICAL', 'Medical emergency'],
  ['THREAT', 'Someone is threatening me'],
  ['VEHICLE_BREAKDOWN', 'My vehicle broke down'],
];
const TOPICS = [
  ['TASK_ISSUE', 'An order'],
  ['PAYOUT_EARNINGS', 'My money'],
  ['DELIVERY_SAFETY', 'Safety'],
  ['OTHER', 'Something else'],
];

const findLocation = () =>
  new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: Math.round(position.coords.accuracy || 0),
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
    );
  });

export function PartnerSafetyPanel({ activeTask = null, getLocation = null }) {
  const [incidentType, setIncidentType] = useState('SOS');
  const [confirming, setConfirming] = useState(false);
  const [sosBusy, setSosBusy] = useState(false);
  const [sosResult, setSosResult] = useState(null);
  const [category, setCategory] = useState('TASK_ISSUE');
  const [description, setDescription] = useState('');
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketResult, setTicketResult] = useState(null);

  const handleSos = async () => {
    setSosBusy(true);
    setSosResult(null);
    try {
      const location = getLocation?.() || (await findLocation());
      const response = await deliveryApi.triggerSos({
        deliveryTaskId: activeTask?.id,
        incidentType,
        latitude: location?.latitude,
        longitude: location?.longitude,
        description: location
          ? `Rider asked for help. Location is accurate to ${Math.round(location.accuracyMeters)} m.`
          : 'Rider asked for help. Phone location was not available.',
        idempotencyKey: `sos-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`,
      });
      const reached = response?.duplicateSuppressed || response?.notificationStatus === 'QUEUED_FOR_RESPONDERS';
      setSosResult({
        ok: reached,
        text: reached
          ? 'WYNKIE team has your alert. If you are in danger, call 112 now.'
          : 'Your alert is saved, but no team member is available right now. Call 112 now.',
      });
      setConfirming(false);
    } catch {
      setSosResult({ ok: false, text: 'We could not send the alert. Call 112 now.' });
    } finally {
      setSosBusy(false);
    }
  };

  const handleTicket = async (e) => {
    e.preventDefault();
    const text = description.trim();
    if (!text) return;
    setTicketBusy(true);
    setTicketResult(null);
    try {
      const response = await deliveryApi.createSupportTicket({
        deliveryTaskId: activeTask?.id,
        category,
        priority: 'NORMAL',
        subject: `Help with: ${TOPICS.find(([id]) => id === category)[1]}`,
        description: text,
      });
      const number = response?.ticket?.ticketNumber;
      setTicketResult({ ok: true, text: `Message sent.${number ? ` Your number is ${number}.` : ''}` });
      setDescription('');
    } catch (err) {
      setTicketResult({ ok: false, text: err?.message || 'We could not send your message. Please try again.' });
    } finally {
      setTicketBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-3 border-rose-600/40 p-5">
        <h2 className="font-display text-xl font-bold">Emergency</h2>
        <a href="tel:112" className="btn w-full bg-rose-700 text-base text-white hover:bg-rose-800">
          <Phone className="h-5 w-5" /> Call 112
        </a>
        <p className="text-[15px] text-[var(--text-muted)]">
          Police, ambulance and fire. You can also alert the WYNKIE team. We send your location with it.
        </p>
        {confirming ? (
          <div className="space-y-3">
            <label className="block text-sm font-semibold">
              What happened?
              <select value={incidentType} onChange={(e) => setIncidentType(e.target.value)} className="field mt-1.5 font-normal">
                {INCIDENTS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setConfirming(false)} className="btn-plain">
                Cancel
              </button>
              <button type="button" disabled={sosBusy} onClick={handleSos} className="btn bg-rose-700 text-white">
                {sosBusy ? 'Sending…' : 'Send alert'}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="btn-plain w-full">
            Alert WYNKIE team
          </button>
        )}
        {sosResult && (
          <p role="alert" className={sosResult.ok ? 'note-good' : 'note-bad'}>
            {sosResult.text}
          </p>
        )}
      </section>

      <form onSubmit={handleTicket} className="card space-y-3 p-5">
        <h2 className="font-display text-xl font-bold">Ask for help</h2>
        <label className="block text-sm font-semibold">
          About
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="field mt-1.5 font-normal">
            {TOPICS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Your message
          <textarea
            rows={3}
            maxLength={1500}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="field mt-1.5 font-normal"
          />
        </label>
        <button type="submit" disabled={ticketBusy} className="btn-main w-full">
          {ticketBusy ? 'Sending…' : 'Send message'}
        </button>
        {ticketResult && (
          <p role="status" className={ticketResult.ok ? 'note-good' : 'note-bad'}>
            {ticketResult.text}
          </p>
        )}
      </form>
    </div>
  );
}
