import { useCallback, useEffect, useRef, useState } from 'react';
import { endTrip, sendTripPings } from '../api/client';

const SEND_EVERY_MS = 10 * 1000;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/**
 * v3 "Share my trip" (TRD §24): while on, the phone's GPS position is sent every ~10 s so the server
 * can work out road speeds. The page must stay open (browsers stop GPS for background tabs), so the
 * screen is kept awake where the browser allows it. Needs https or localhost.
 */
export function useTrip() {
  const [sharing, setSharing] = useState(false);
  const [fix, setFix] = useState(null); // { lat, lng, accuracy }
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(0);
  const [tripId, setTripId] = useState(null);
  const st = useRef({ id: null, watch: null, timer: null, buffer: [], lock: null });

  const flush = useCallback(async () => {
    const s = st.current;
    if (!s.id || !s.buffer.length) return;
    const points = s.buffer.splice(0);
    try {
      await sendTripPings(s.id, points);
      setSent((n) => n + points.length);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const stop = useCallback(async () => {
    const s = st.current;
    if (s.watch != null) navigator.geolocation.clearWatch(s.watch);
    clearInterval(s.timer);
    s.lock?.release?.().catch(() => {});
    await flush();
    if (s.id) endTrip(s.id).catch(() => {});
    st.current = { id: null, watch: null, timer: null, buffer: [], lock: null };
    setTripId(null);
    setSharing(false);
    setFix(null);
  }, [flush]);

  const start = useCallback(async () => {
    if (!('geolocation' in navigator) || !window.isSecureContext) {
      setError('Your browser only shares your location on a secure (https) link. On your phone, open the app with the share link.');
      return false;
    }
    const s = st.current;
    s.id = newId();
    setTripId(s.id);
    s.buffer = [];
    setSent(0);
    setError(null);
    s.watch = navigator.geolocation.watchPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy), t: pos.timestamp || Date.now() };
        setFix(p);
        s.buffer.push(p);
      },
      (err) => setError(err.code === 1 ? 'You did not allow location access.' : 'We could not find your location.'),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    s.timer = setInterval(flush, SEND_EVERY_MS);
    try {
      s.lock = await navigator.wakeLock?.request('screen');
    } catch {
      // not supported: fine
    }
    setSharing(true);
    return true;
  }, [flush]);

  useEffect(() => () => {
    const s = st.current;
    if (s.watch != null) navigator.geolocation.clearWatch(s.watch);
    clearInterval(s.timer);
  }, []);

  return { sharing, fix, error, sent, tripId, start, stop };
}
