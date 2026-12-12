import Icon from './Icon';
import { districtValue, rampRGB } from '../lib/risk';

function Stat({ label, value }) {
  return (
    <div className="chip rounded-lg px-2.5 py-2">
      <div className="t3 text-[10.5px]">{label}</div>
      <div className="mono mt-0.5 text-[14px] font-medium">{value}</div>
    </div>
  );
}

/** Popover for a district in the Districts view: official 2022 history. */
export default function DistrictCard({ district: d, onClose }) {
  const color = `rgb(${rampRGB(districtValue(d.deathsPerLakh)).join(',')})`;
  const n = (v) => v.toLocaleString('en-IN');
  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span className="chip grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ borderColor: color }}>
          <Icon name="grid" size={16} stroke={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] leading-tight font-semibold">{d.name}</div>
          <div className="t2 mt-0.5 text-[12px]">
            District · <span className="font-medium" style={{ color }}>#{d.rank} of 35</span> for road deaths per person
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 -mt-1 -mr-1 grid h-7 w-7 place-items-center rounded-full">
          <Icon name="close" size={14} stroke={2.2} />
        </button>
      </div>

      <div className="mt-3.5 flex items-baseline gap-2">
        <span className="mono text-[34px] leading-none font-medium tracking-[-0.04em]">{d.deathsPerLakh}</span>
        <span className="t2 text-[12.5px]">road deaths per 1 lakh (100,000) people</span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <Stat label="Crashes" value={n(d.crashes)} />
        <Stat label="Deaths" value={n(d.deaths)} />
        <Stat label="Injured" value={n(d.grievous_injured + d.minor_injured)} />
        <Stat label="Black spots 21–23" value={n(d.blackspots)} />
      </div>

      <p className="t3 mt-3 text-[11px] leading-snug">
        Source: Maharashtra Road Crash Report 2022 & Black Spot list 2021–23 (Highway Police); population: Census 2011.
        {d.policeUnits.length > 1 && ` Combines ${d.policeUnits.length} police units.`}
      </p>
    </div>
  );
}
