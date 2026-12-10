import { useCallback, useEffect, useRef, useState } from 'react';
import { getReports, getTrips } from '../api/client';

/**
 * v3 live layer (TRD §25): reports and shared trips, kept current by the server's event stream.
 * New reports, votes and trip speeds arrive within a second on every open map; if the stream can't
 * get through (a Cloudflare quick tunnel holds it back) the same events are fetched every 3 s instead.
 * `onPatch` receives re-scored surface cells / black spots; `onNewReport` a just-posted report.
 */
export function useLive({ user, onPatch, onNewReport }) {
  const [reports, setReports] = useState([]);
  const [types, setTypes] = useState({});
  const [trips, setTrips] = useState({ dots: [], cells: [], simulating: false });
  const [version, setVersion] = useState(0); // bumps on every report change (cards re-score)
  const [connected, setConnected] = useState(false);
  const cb = useRef({ onPatch, onNewReport });
  useEffect(() => {
    cb.current = { onPatch, onNewReport };
  });

  const loadReports = useCallback(async () => {
    try {
      const r = await getReports();
      setReports(r.reports);
      setTypes(r.types);
      setVersion((v) => v + 1);
    } catch {
      // keep what we have
    }
  }, []);
  const loadTrips = useCallback(async () => {
    try {
      setTrips(await getTrips());
    } catch {
      // keep what we have
    }
  }, []);

  // Viewer-specific fields (mine, my vote, can remove) depend on who is logged in.
  useEffect(() => {
    loadReports();
    loadTrips();
  }, [user?.id, loadReports, loadTrips]);

  useEffect(() => {
    let es = null;
    let poll = null;
    let watchdog = null;
    let lastSeq = -1;
    let lastHeard = Date.now();
    let stopped = false;

    const handle = (event, data) => {
      if (event === 'report:new' || event === 'report:update' || event === 'report:remove') {
        loadReports();
        if (event === 'report:new') cb.current.onNewReport?.(data);
      } else if (event === 'surface:patch') cb.current.onPatch?.(data);
      else if (event === 'trips') setTrips((t) => ({ ...t, ...data }));
    };

    // Fallback: some links (a Cloudflare quick tunnel, some proxies) hold streamed events back, so
    // if the stream goes quiet, fetch the same numbered events every 3 s instead.
    const startPolling = () => {
      if (poll || stopped) return;
      es?.close();
      clearInterval(watchdog);
      setConnected(false);
      const tick = async () => {
        try {
          const r = await fetch(`/api/live/events?since=${lastSeq}`, { cache: 'no-store' }).then((x) => x.json());
          if (r.reset) {
            loadReports();
            loadTrips();
          } else for (const e of r.events) handle(e.event, e.data);
          lastSeq = r.seq;
        } catch {
          // try again next tick
        }
      };
      tick();
      poll = setInterval(tick, 3000);
    };

    try {
      es = new EventSource('/api/live/stream');
      const heard = (e) => {
        lastHeard = Date.now();
        if (e?.lastEventId) lastSeq = Number(e.lastEventId);
      };
      es.addEventListener('hello', (e) => {
        heard(e);
        lastSeq = JSON.parse(e.data).seq;
        setConnected(true);
      });
      es.addEventListener('ping', (e) => {
        heard(e);
        lastSeq = Math.max(lastSeq, Number(e.data));
      });
      for (const name of ['report:new', 'report:update', 'report:remove', 'surface:patch', 'trips']) {
        es.addEventListener(name, (e) => {
          heard(e);
          handle(name, JSON.parse(e.data));
        });
      }
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED) startPolling();
      };
      // No hello within 6 s, or silence for 45 s (pings come every 20 s): the stream is stuck.
      watchdog = setInterval(() => {
        if (lastSeq < 0 ? Date.now() - lastHeard > 6000 : Date.now() - lastHeard > 45000) startPolling();
      }, 2000);
    } catch {
      startPolling();
    }
    return () => {
      stopped = true;
      es?.close();
      clearInterval(poll);
      clearInterval(watchdog);
    };
  }, [loadReports, loadTrips]);

  return { reports, types, trips, version, connected, reloadReports: loadReports, reloadTrips: loadTrips };
}
