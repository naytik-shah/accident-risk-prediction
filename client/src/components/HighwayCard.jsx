import Icon from './Icon';
import { levelFor } from '../lib/risk';
import { headline } from '../lib/why';

const n = (v) => (v == null ? '–' : v.toLocaleString('en-IN'));

function Years({ years }) {
  return (
    <div className="chip mt-3 grid grid-cols-4 gap-x-2 rounded-xl px-3 py-2 text-[11.5px]">
      <span className="t3" />
      {['2021', '2022', '2023'].map((y) => (
        <span key={y} className="t3 mono text-right">
          {y}
        </span>
      ))}
      <span className="t2">Crashes</span>
      {['2021', '2022', '2023'].map((y) => (
        <span key={y} className="mono text-right">
          {years[y]?.crashes ?? '–'}
        </span>
      ))}
      <span className="t2">Deaths</span>
      {['2021', '2022', '2023'].map((y) => (
        <span key={y} className="mono text-right">
          {years[y]?.deaths ?? '–'}
        </span>
      ))}
    </div>
  );
}

/** Popover for the statewide highways layer: a ~10 km segment or an official black spot (TRD §4d). */
export default function HighwayCard({ pick, highways, onClose }) {
  const { kind, data } = pick;
  const route = highways?.features.find((f) => f.properties.id === data.route)?.properties;
  const head = (icon, title, sub, color) => (
    <div className="flex items-start gap-3">
      <span className="chip grid h-10 w-10 shrink-0 place-items-center rounded-full" style={color ? { borderColor: color } : undefined}>
        <Icon name={icon} size={17} stroke={2} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] leading-tight font-semibold">{title}</div>
        <div className="t2 mt-0.5 truncate text-[12px]">{sub}</div>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 -mt-1 -mr-1 grid h-7 w-7 place-items-center rounded-full">
        <Icon name="close" size={14} stroke={2.2} />
      </button>
    </div>
  );

  if (kind === 'blackspot') {
    return (
      <div className="p-4">
        {head('warning', data.place, `${route?.short ?? ''} · official black spot · ${data.unit.toLowerCase()}`, '#ff453a')}
        <div className="mt-3.5 flex items-baseline gap-2">
          <span className="mono text-[34px] leading-none font-medium tracking-[-0.04em]">{n(data.deaths)}</span>
          <span className="t2 text-[12.5px]">deaths in {n(data.crashes)} crashes</span>
        </div>
        <Years years={data.years} />
        <p className="t3 mt-3 text-[11px] leading-snug">
          Highway Traffic Police, Maharashtra · Black Spot 2021–2023 (location-wise).
          {data.approx && ' Location approximate: the source gives no coordinates, so it is placed at its police station.'}
        </p>
      </div>
    );
  }

  const live = highways?.scores?.[data.id];
  const lvl = levelFor(live?.score ?? null, 'accident');
  return (
    <div className="p-4">
      {head('truck', route?.short ?? 'Highway', `${route?.name ?? ''}`, lvl.color)}
      <div className="mt-3.5 flex items-baseline gap-2">
        <span className="mono text-[34px] leading-none font-medium tracking-[-0.04em]">{live ? Math.round(live.score) : '–'}</span>
        <span className="text-[13px] font-medium" style={{ color: lvl.color }}>
          {lvl.label} risk
        </span>
        <span className="t3 text-[12px]">· this ~{Math.round(data.km)} km stretch</span>
      </div>
      {live && <p className="mt-2 text-[13.5px] leading-snug font-medium">{headline(live.summary)}.</p>}
      {live && (
        <p className="t2 mt-1 text-[12px]">
          {live.condition} · {live.precipitationRate} mm/h rain now
        </p>
      )}
      <p className="t3 mt-3 text-[11px] leading-snug">
        Same statewide score as the weather grid: live weather from the nearest grid point, the district's crash record and the road
        profile. Traffic isn't fetched for every stretch — tap the road itself for a live TomTom reading.
      </p>
    </div>
  );
}
