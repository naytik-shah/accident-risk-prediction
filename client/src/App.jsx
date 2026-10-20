import { useEffect, useState } from 'react';
import MmrApp from './MmrApp';
import StateApp from './StateApp';

// MMR is the project and the default view; ?region=state opens the statewide v1 app (TRD §18).
const initial = () => (new URLSearchParams(window.location.search).get('region') === 'state' ? 'state' : 'mmr');

export default function App() {
  const [region, setRegionState] = useState(initial);

  useEffect(() => {
    document.title = region === 'state' ? 'Maharashtra Risk Map · Mumbai Region Risk Map' : 'Mumbai Region Risk Map';
  }, [region]);

  const setRegion = (r) => {
    if (r === region) return;
    // A region switch is a fresh view: drop the other region's deep-link params and hash.
    const q = r === 'state' ? '?region=state' : '';
    window.history.replaceState(null, '', `${window.location.pathname}${q}`);
    setRegionState(r);
  };

  return region === 'state' ? <StateApp region={region} setRegion={setRegion} /> : <MmrApp region={region} setRegion={setRegion} />;
}
