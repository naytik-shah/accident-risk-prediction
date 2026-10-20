import { Segmented } from './Controls';

const REGIONS = [
  { value: 'mmr', label: 'MMR' },
  { value: 'state', label: 'Maharashtra' },
];

/** MMR (the project, default) ↔ the statewide v1 view (TRD §18). */
export default function RegionToggle({ region, setRegion, compact }) {
  return (
    <Segmented
      id="region"
      options={compact ? REGIONS.map((r) => ({ ...r, label: r.value === 'state' ? 'State' : 'MMR' })) : REGIONS}
      value={region}
      onChange={setRegion}
    />
  );
}
