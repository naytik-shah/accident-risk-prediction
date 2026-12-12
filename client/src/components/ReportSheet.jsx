import { useEffect, useState } from 'react';
import Modal, { ChipButton, FormError, PrimaryButton } from './Modal';
import Icon from './Icon';
import { createReport } from '../api/client';

const ORDER = ['accident', 'traffic', 'waterlogging', 'landslide', 'roadwork', 'pothole'];

/**
 * v3 "Report" form (TRD §22): what it is, where it is (the phone's GPS or a tapped point) and an
 * optional note. Reports are shown to everyone as unverified and fade out on their own.
 */
export default function ReportSheet({ open, onClose, desktop, types, picked, onPick, onSent }) {
  const [type, setType] = useState(null);
  const [where, setWhere] = useState(null); // { lat, lng, source, device? }
  const [note, setNote] = useState('');
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (picked) setWhere({ lat: picked.lat, lng: picked.lng, source: 'map' });
  }, [picked]);

  const useMyLocation = () => {
    setError(null);
    if (!('geolocation' in navigator) || !window.isSecureContext) {
      setError('Your browser only shares your location on a secure (https) link. Tap "Pick on map" instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        setWhere({ lat, lng, source: 'gps', device: { lat, lng, accuracy: Math.round(accuracy) } });
        setLocating(false);
      },
      (err) => {
        setError(err.code === 1 ? 'You did not allow location access. Tap "Pick on map" instead.' : 'We could not find your location. Tap "Pick on map".');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { report } = await createReport({ type, lat: where.lat, lng: where.lng, source: where.source, device: where.device, note: note.trim() || undefined });
      setType(null);
      setWhere(null);
      setNote('');
      onSent?.(report);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} desktop={desktop} caption="Tell others" title="What's happening on the road?">
      <form onSubmit={submit} className="space-y-3.5">
        <div className="grid grid-cols-3 gap-1.5">
          {ORDER.filter((k) => types?.[k]).map((k) => {
            const on = type === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setType(k)}
                aria-pressed={on}
                className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-[11.5px] font-medium transition active:scale-95 ${
                  on ? 'bg-[var(--text)] text-[var(--card)]' : 'chip hover:border-[var(--line-2)]'
                }`}
              >
                <Icon name={types[k].icon} size={18} stroke={2} />
                <span className="leading-tight">{types[k].label}</span>
              </button>
            );
          })}
        </div>

        <div>
          <div className="t2 mb-1 text-[12px] font-medium">Where</div>
          <div className="grid grid-cols-2 gap-1.5">
            <ChipButton onClick={useMyLocation} disabled={locating}>
              {locating ? <span className="probe-spin" /> : <Icon name="nav" size={14} stroke={2} />} My location
            </ChipButton>
            <ChipButton onClick={onPick}>
              <Icon name="tap" size={14} stroke={2} /> Pick on map
            </ChipButton>
          </div>
          {where && (
            <p className="t2 mt-1.5 flex items-center gap-1.5 text-[12px]">
              <Icon name="check" size={13} stroke={2.4} className="shrink-0 text-[var(--accent)]" />
              {where.source === 'gps' ? `Your location (±${where.device.accuracy} m)` : 'Point picked on the map'}
              <span className="t3 mono">
                {where.lat.toFixed(4)}, {where.lng.toFixed(4)}
              </span>
            </p>
          )}
        </div>

        <label className="block">
          <span className="t2 mb-1 block text-[12px] font-medium">Note (optional)</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={140}
            placeholder="e.g. left lane blocked near the flyover"
            className="chip w-full rounded-xl px-3 py-2.5 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)] focus:border-[var(--accent)]"
          />
        </label>

        <FormError>{error}</FormError>
        <PrimaryButton disabled={busy || !type || !where}>{busy ? <span className="probe-spin" /> : 'Send report'}</PrimaryButton>
        <p className="t3 text-[11px] leading-snug">
          Nobody checks reports before they appear, so the map marks them <span className="t2">not checked</span>. They disappear on their own: heavy
          traffic after 15 minutes, a pothole after a day. Others can say it is still there, or that it is gone.
        </p>
      </form>
    </Modal>
  );
}
