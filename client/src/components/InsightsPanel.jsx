import { useEffect, useState } from 'react';
import { getMmrInsights } from '../api/client';
import Icon from './Icon';
import { Columns, HBars, Lines } from './charts';

// "Why crashes happen" (PRD §8, TRD §17). Every number is read from insights.json / the model's
// meta at render time, and every block names its source; gaps are shown as gaps.

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const n = (v) => (v == null ? '–' : Number(v).toLocaleString('en-IN'));
const HOUR = (h) => `${String(h).padStart(2, '0')}:00`;
const MODEL_NAMES = { logreg: 'Logistic regression', logreg_inter: 'Logistic regression with interactions', random_forest: 'Random forest', gradient_boosting: 'Gradient boosting' };
const VEHICLE = {
  LV: 'Car / jeep / taxi',
  HV: 'Heavy vehicle',
  MHV: 'Truck / tempo',
  Bus: 'Bus',
  'Auto Rickshaw': 'Auto-rickshaw',
  'Two - Wheelers': 'Two-wheeler',
  'Single vehicle crash': 'No other vehicle (single-vehicle crash)',
  Cyclist: 'Cyclist',
  Missing: 'Vehicle not identified',
};
const UNIT = {
  'MUMBAI CITY': 'Mumbai City', 'THANE CITY': 'Thane City', 'NAVI MUMBAI': 'Navi Mumbai', 'M-B-V-V': 'Mira-Bhayandar Vasai-Virar',
  'THANE RURAL': 'Thane Rural', PALGHAR: 'Palghar', RAIGAD: 'Raigad',
};

function Section({ id, icon, title, lead, children }) {
  return (
    <section id={id} className="line border-t px-5 py-5">
      <div className="flex items-center gap-2">
        <Icon name={icon} size={15} stroke={2} className="t2" />
        <h3 className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">{title}</h3>
      </div>
      {lead && <p className="mt-2 text-[15px] leading-snug font-medium">{lead}</p>}
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  );
}

function Block({ title, children, src }) {
  return (
    <div>
      {title && <div className="mb-1.5 text-[12.5px] font-medium">{title}</div>}
      {children}
      {src}
    </div>
  );
}

function Src({ data, refs }) {
  const list = (Array.isArray(refs) ? refs : [refs]).filter(Boolean);
  return (
    <p className="t3 mt-1.5 text-[10.5px] leading-snug">
      Source:{' '}
      {list.map((r, i) => {
        const s = data.sources[r.source];
        return (
          <span key={i}>
            {i > 0 && '; '}
            {s ? (
              <a href={s.url} target="_blank" rel="noreferrer" className="underline decoration-[var(--line-2)] underline-offset-2 hover:text-[var(--text-2)]">
                {s.title}
              </a>
            ) : (
              r.source
            )}
            {r.page ? `, p. ${r.page}` : ''}
            {r.figure ? ` (${r.figure})` : ''}
            {r.table ? ` (${r.table})` : ''}
          </span>
        );
      })}
    </p>
  );
}

function Tile({ label, value, sub }) {
  return (
    <div className="chip rounded-xl px-3 py-2.5">
      <div className="t3 text-[11px]">{label}</div>
      <div className="mono mt-0.5 text-[19px] font-medium">{value}</div>
      {sub && <div className="t3 mt-0.5 text-[10.5px] leading-snug">{sub}</div>}
    </div>
  );
}

function Who({ d }) {
  const ru = d.roadUsers;
  const y = ru.years.length - 1;
  const last = Object.fromEntries(Object.entries(ru.series).map(([k, v]) => [k, v[y]]));
  const total = d.trend.deaths[d.trend.years.indexOf(ru.years[y])];
  const ped = last.Pedestrians;
  const two = last['Two- & three-wheeler riders'];
  const hr = d.hitAndRun;
  const hrLast = hr.shareOfFatalCrashes[hr.years.length - 1];
  return (
    <Section
      id="who"
      icon="walk"
      title="Who dies"
      lead={`${pct(ped + two, total)}% of the people killed on Mumbai's roads in ${ru.years[y]} were walking or on a two- or three-wheeler.`}
    >
      <Block title="Deaths by road user, Mumbai" src={<Src data={d} refs={{ source: ru.source, page: ru.page, figure: 'Figure 4' }} />}>
        <Lines x={ru.years.map(String)} series={Object.entries(ru.series).map(([label, values]) => ({ label, values }))} />
      </Block>
      <Block
        title={`Hit-and-run: ${hrLast}% of fatal crashes in ${hr.years[hr.years.length - 1]}`}
        src={<Src data={d} refs={Object.values(hr.refs)} />}
      >
        <p className="t2 text-[12px] leading-snug">
          The driver fled in {hr.shareOfFatalCrashes.filter((v) => v != null).join('%, ')}% of fatal crashes ({hr.years.filter((_, i) => hr.shareOfFatalCrashes[i] != null).join(', ')}). Most hit-and-run victims are pedestrians
          {hr.pedestrianShareOfVictims[hr.years.length - 1] ? ` (${hr.pedestrianShareOfVictims[hr.years.length - 1]}% in ${hr.years[hr.years.length - 1]})` : ''}. {hr.note}
        </p>
      </Block>
    </Section>
  );
}

function When({ d }) {
  const w = d.when;
  const peak = w.hours.indexOf(Math.max(...w.hours));
  const low = w.hours.indexOf(Math.min(...w.hours));
  const night = [22, 23, 0, 1, 2, 3, 4].reduce((s, h) => s + w.hours[h], 0);
  // Same years as the score's season factor (lockdown-distorted 2021 left out).
  const used = w.months.useForScore;
  const months = Object.entries(w.months.series).filter(([y]) => used.includes(y));
  const avg = w.monthLabels.map((_, i) => months.reduce((s, [, m]) => s + m.values[i], 0) / months.length);
  const hiM = avg.indexOf(Math.max(...avg));
  const loM = avg.indexOf(Math.min(...avg));
  return (
    <Section
      id="when"
      icon="moon"
      title="When"
      lead={`Deaths peak around ${HOUR(peak)}, but the night is no safe hour: 22:00 to 05:00 is 29% of the clock and ${pct(night, w.n)}% of deaths.`}
    >
      <Block title={`Road deaths by hour of day, Mumbai (n = ${n(w.n)})`} src={<Src data={d} refs={w.source} />}>
        <Lines
          x={w.hours.map((_, h) => (h % 3 === 0 ? String(h) : ''))}
          tipLabels={w.hours.map((_, h) => `${HOUR(h)}–${HOUR((h + 1) % 24)}`)}
          series={[
            { label: 'Weekdays (avg per weekday)', values: w.weekday.map((v) => Math.round((v / 5) * 10) / 10) },
            { label: 'Weekends (avg per weekend day)', values: w.weekend.map((v) => Math.round((v / 2) * 10) / 10) },
          ]}
          unit="deaths"
        />
        <p className="t3 mt-1 text-[11px] leading-snug">
          Fewest at {HOUR(low)}. Pooled 2019–21 and 2023 (2022's hourly table mixes deaths with injuries, so it's left out). The 2023 report
          notes deaths clustering on Monday nights 01:00–03:00 and Friday nights 21:00–23:00.
        </p>
      </Block>
      <Block
        title={`Fatal crashes by month (average of ${used.join(' and ')})`}
        src={<Src data={d} refs={months.map(([, m]) => ({ source: m.source, page: m.page, figure: m.figure }))} />}
      >
        <Columns labels={w.monthLabels.map((m) => m[0])} values={avg.map((v) => Math.round(v * 10) / 10)} unit="fatal crashes" highlight={[hiM]} />
        <p className="t3 mt-1 text-[11px] leading-snug">
          Most in {w.monthLabels[hiM]}, fewest in {w.monthLabels[loM]}. The Mumbai Traffic Police find no clear seasonal pattern and flag the
          July dip for further study. {w.months.note} Rain therefore raises the live score through the weather part, not the season part.
        </p>
      </Block>
    </Section>
  );
}

function Where({ d, onFocus }) {
  const w = d.where;
  const bs = w.blackspots;
  const nh = (bs.byRoadType.NH?.deaths ?? 0) + (bs.byRoadType.EW?.deaths ?? 0);
  return (
    <Section
      id="where"
      icon="mapPin"
      title="Where"
      lead={`MMR has ${bs.count} official black spots: ${n(bs.deaths)} deaths in 2021–23. ${pct(nh, bs.deaths)}% of those deaths were on national highways and expressways.`}
    >
      <Block title="Deadliest black spots, 2021–23 (tap to see on the map)" src={<Src data={d} refs={{ source: 'hp_blackspots' }} />}>
        <HBars
          rows={bs.top.slice(0, 8).map((t) => ({ label: t.place, value: t.deaths, sub: `${t.road} · ${t.unit.toLowerCase()} · ${t.crashes} crashes`, ...t }))}
          unit="deaths"
          onRowClick={(r) => onFocus?.({ lat: r.lat, lng: r.lng, spot: r.id })}
        />
        <p className="t3 mt-1 text-[11px]">{bs.note}</p>
      </Block>
      <Block title="Mumbai's deadliest junctions (deaths within 250 m, 2021–23)" src={<Src data={d} refs={{ source: w.junctions.source, page: w.junctions.page }} />}>
        <HBars rows={[...w.junctions.rows].sort((a, b) => b.deaths - a.deaths).slice(0, 6).map((j) => ({ label: j.name, value: j.deaths, sub: `${j.fatalSeriousCrashes} fatal or serious crashes` }))} unit="deaths" />
      </Block>
      <Block title="Most dangerous corridors (deaths + serious injuries per km, 2021–23)" src={<Src data={d} refs={{ source: w.corridors.source, page: w.corridors.page }} />}>
        <HBars rows={w.corridors.rows.slice(0, 6).map((c) => ({ label: `${c.name} (${c.km} km)`, value: c.perKm, sub: `${c.deaths} deaths and ${c.seriousInjuries} serious injuries in total` }))} unit="/km" color="var(--series-2)" />
      </Block>
      <Block title="MMR police units, 2022" src={<Src data={d} refs={{ source: w.policeUnits.source }} />}>
        <HBars rows={w.policeUnits.rows.map((u) => ({ label: u.unit, value: u.deaths, sub: `${n(u.crashes)} crashes · ${n(u.grievous)} seriously injured` }))} unit="deaths" color="var(--series-3)" />
        <p className="t3 mt-1 text-[11px]">{w.policeUnits.note}</p>
      </Block>
    </Section>
  );
}

function Why({ d }) {
  const v = d.why.violations;
  const iv = d.why.impactingVehicles;
  const ped = iv.rows.Pedestrians;
  const moto = iv.rows.Motorcyclists;
  const pedTotal = Object.values(ped).reduce((s, x) => s + x, 0);
  const motoTotal = Object.values(moto).reduce((s, x) => s + x, 0);
  const heavy = (r) => (r.HV ?? 0) + (r.MHV ?? 0) + (r.Bus ?? 0);
  const dd = d.why.drinkDriving;
  return (
    <Section
      id="why"
      icon="warning"
      title="Why"
      lead={`"${v.items[0][0].replace(/ \(.*\)/, '')}" is the charge in ${n(v.items[0][1])} crash cases — more than any other. Buses, trucks and other heavy vehicles killed ${pct(heavy(moto), motoTotal)}% of the motorcyclists who died in 2023.`}
    >
      <Block title="Charges filed in crash cases, Mumbai 2023" src={<Src data={d} refs={{ source: v.source, page: v.page, figure: v.figure }} />}>
        <HBars rows={v.items.map(([label, value]) => ({ label, value }))} unit="cases" />
        <p className="t3 mt-1 text-[11px] leading-snug">{v.note}</p>
      </Block>
      <Block title="Who hit them? Fatal crashes, Mumbai 2023" src={<Src data={d} refs={{ source: iv.source, page: iv.page }} />}>
        <div className="grid grid-cols-2 gap-2">
          {[
            ['Pedestrians killed', ped, pedTotal],
            ['Motorcyclists killed', moto, motoTotal],
          ].map(([title, row, total]) => (
            <div key={title} className="chip rounded-xl px-3 py-2.5 text-[11.5px]">
              <div className="t3 mb-1">{title} ({total})</div>
              {Object.entries(row)
                .filter(([, x]) => x > 0)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 4)
                .map(([k, x]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <span className="t2 truncate">{VEHICLE[k] ?? k}</span>
                    <span className="mono">{pct(x, total)}%</span>
                  </div>
                ))}
            </div>
          ))}
        </div>
        <p className="t3 mt-1 text-[11px] leading-snug">{iv.note}</p>
      </Block>
      <Block title="Deaths recorded as drink-driving, Mumbai" src={<Src data={d} refs={{ source: dd.source, page: dd.page, figure: dd.figure }} />}>
        <Columns labels={dd.years.map(String)} values={dd.deaths} unit="deaths" />
        <p className="t3 mt-1 text-[11px] leading-snug">{dd.note}</p>
      </Block>
    </Section>
  );
}

function Cases({ d, onFocus }) {
  return (
    <Section id="cases" icon="info" title="Major crashes and what caused them">
      {d.caseStudies.map((c) => (
        <article key={c.id} className="chip rounded-2xl p-3.5">
          <div className="t3 flex items-center justify-between text-[11px]">
            <span>
              {new Date(c.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              {c.afterDataPeriod && ' · after the data period'}
            </span>
            {c.lat != null && (
              <button type="button" onClick={() => onFocus?.({ lat: c.lat, lng: c.lng })} className="hover-row flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]">
                <Icon name="mapPin" size={12} stroke={2} /> Map
              </button>
            )}
          </div>
          <h4 className="mt-1 text-[13.5px] leading-snug font-semibold">{c.title}</h4>
          <div className="t2 mt-0.5 text-[11.5px]">
            {c.place} · {c.toll}
          </div>
          <p className="t2 mt-1.5 text-[12px] leading-snug">{c.what}</p>
          <ul className="mt-1.5 space-y-0.5 text-[12px]">
            {c.factors.map((f) => (
              <li key={f} className="flex gap-2">
                <span className="t3">•</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
          <p className="t3 mt-2 text-[10.5px] leading-snug">
            {c.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ' · '}
                <a href={s.url} target="_blank" rel="noreferrer" className="underline decoration-[var(--line-2)] underline-offset-2">
                  {s.org}
                </a>
              </span>
            ))}
          </p>
        </article>
      ))}
    </Section>
  );
}

function Model({ d }) {
  const m = d.model;
  if (!m) {
    return (
      <Section id="model" icon="brain" title="What the model learned">
        <p className="t2 text-[12.5px]">The model service isn't reachable right now, so its evaluation can't be shown.</p>
      </Section>
    );
  }
  const r = m.cv.results[m.model];
  const hold = m.holdout_check;
  return (
    <Section
      id="model"
      icon="brain"
      title="What the model learned"
      lead={`Checking just the riskiest 10% of MMR's road stretches would find ${Math.round(r.recall_top10[0] * 100)}% of the official black spots, and the model was only ever scored on parts of the map it hadn't trained on.`}
    >
      <div className="grid grid-cols-3 gap-2">
        <Tile label="ROC-AUC" value={r.roc_auc[0].toFixed(2)} sub={`± ${r.roc_auc[1].toFixed(2)} · 0.5 = chance`} />
        <Tile label="PR-AUC" value={r.pr_auc[0].toFixed(2)} sub={`chance = ${m.base_rate.toFixed(3)}`} />
        <Tile label="Top-10% recall" value={`${Math.round(r.recall_top10[0] * 100)}%`} sub="of black spots" />
      </div>
      {r.main_roc_auc && (
        <p className="t2 text-[12px] leading-snug">
          Harder test — main roads only (secondary road or bigger, chance = {r.main_base_rate[0].toFixed(3)}): ROC-AUC{' '}
          <span className="mono">{r.main_roc_auc[0].toFixed(2)}</span>, PR-AUC <span className="mono">{r.main_pr_auc[0].toFixed(2)}</span>. So it
          does more than spot "big roads".
        </p>
      )}
      <Block title="How it was tested">
        <p className="t2 text-[12px] leading-snug">
          {n(m.trained_cells)} road cells of ~500 m, {m.positives} with an official black spot (2021–23). Spatial cross-validation: whole ~5 km
          blocks are held out (5 folds × 3 ways of cutting the map), settings tuned only on training blocks. {MODEL_NAMES[m.model]} won on
          held-out PR-AUC:
        </p>
        <div className="mt-2 space-y-1 text-[12px]">
          {Object.entries(m.cv.results).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-2">
              <span className={k === m.model ? 'font-medium' : 't2'}>
                {MODEL_NAMES[k] ?? k}
                {k === m.model && ' ✓'}
              </span>
              <span className="mono t2 text-[11.5px]">
                ROC {v.roc_auc[0].toFixed(3)} · PR {v.pr_auc[0].toFixed(3)} · top-10% {Math.round(v.recall_top10[0] * 100)}%
              </span>
            </div>
          ))}
        </div>
      </Block>
      <Block title="Black spots found vs road checked">
        <Lines
          x={m.lift.map((l) => ([10, 20, 50, 100].includes(l.cells_pct) ? `${l.cells_pct}%` : ''))}
          xPos={m.lift.map((l) => l.cells_pct)}
          tipLabels={m.lift.map((l) => `riskiest ${l.cells_pct}% of road checked`)}
          series={[{ label: 'Model', values: m.lift.map((l) => Math.round(l.blackspots_pct)) }, { label: 'Random guess', values: m.lift.map((l) => l.cells_pct) }]}
          yMax={100}
          unit="% of black spots"
        />
        <p className="t3 mt-1 text-[11px]">Along the bottom: share of MMR road stretches checked, riskiest first.</p>
      </Block>
      {hold?.n > 0 && (
        <Block title="Independent check: junctions it never saw">
          <p className="t2 text-[12px] leading-snug">
            {hold.n} Mumbai Traffic Police high-risk junctions (2018–23 reports) that are <em>not</em> official black spots were kept out of
            training. The model ranks them at a median of the <span className="mono">{Math.round(hold.median_percentile)}</span>th percentile of MMR
            roads; <span className="mono">{Math.round(hold.share_top20 * 100)}%</span> land in its riskiest 20%.
          </p>
        </Block>
      )}
      <Block title="What makes a stretch risky (feature importance)">
        <HBars
          rows={m.importance.slice(0, 8).map((f) => ({ label: f.desc, value: Math.round(f.importance * 1000) / 10 }))}
          unit="pts"
          color="var(--series-1)"
        />
        <p className="t3 mt-1 text-[11px] leading-snug">Drop in held-out PR-AUC (×100) when the feature is shuffled.</p>
      </Block>
      {m.partial_dependence?.length > 0 && (
        <Block title="How the strongest features push risk">
          <div className="grid grid-cols-2 gap-3">
            {m.partial_dependence.slice(0, 4).map((p) => (
              <div key={p.feature}>
                <div className="t2 mb-0.5 truncate text-[11px]" title={p.desc}>
                  {p.desc}
                </div>
                <Lines x={p.x.map((v, i) => (i === 0 || i === p.x.length - 1 ? `${Math.round(v * 10) / 10}` : ''))} series={[{ label: 'Hotspot probability', values: p.y.map((v) => Math.round(v * 1000) / 10) }]} height={80} unit="%" />
              </div>
            ))}
          </div>
        </Block>
      )}
      {Object.keys(m.leave_one_unit_out ?? {}).length > 0 && (
        <Block title="Leave one police unit out">
          <div className="space-y-0.5 text-[12px]">
            {Object.entries(m.leave_one_unit_out).map(([u, v]) => (
              <div key={u} className="flex justify-between gap-2">
                <span className="t2">
                  {UNIT[u] ?? u} <span className="t3">({v.positives} black spots)</span>
                </span>
                <span className="mono t2 text-[11.5px]">
                  ROC {v.roc_auc.toFixed(2)} · top-10% {Math.round(v.recall_top10 * 100)}%
                </span>
              </div>
            ))}
          </div>
          <p className="t3 mt-1 text-[11px]">Trained without that unit's area, tested only on it.</p>
        </Block>
      )}
      {m.history?.length > 0 && (
        <Block title="What we tried (every training round, including the ones that didn't help)">
          <ol className="space-y-2 text-[12px]">
            {m.history.map((h, i) => {
              const lastKept = m.history.reduce((acc, x, j) => (x.kept === false ? acc : j), -1);
              const status = h.kept === false ? `Not kept: ${h.reason ?? 'no improvement'}.` : i === lastKept ? 'Kept: this is the served model.' : 'Kept at the time, then improved on.';
              return (
                <li key={h.round} className="flex gap-2">
                  <span className="t3 mono">{h.round}.</span>
                  <span className="min-w-0">
                    {h.note} <span className="t3 mono">PR-AUC {h.pr_auc.toFixed(3)}.</span>
                    <span className={h.kept === false ? 't3' : 'font-medium'}> {status}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="t3 mt-1.5 text-[11px] leading-snug">
            A round replaces the served model only if its held-out PR-AUC is higher <em>and</em> it does no worse on police units it never saw.
            Differences of about 0.01 PR-AUC are within the noise between block offsets.
          </p>
        </Block>
      )}
    </Section>
  );
}

const NAV = [
  ['trend', 'Trend'],
  ['who', 'Who'],
  ['when', 'When'],
  ['where', 'Where'],
  ['why', 'Why'],
  ['cases', 'Crashes'],
  ['model', 'Model'],
];

/** The panel. `onFocus({lat, lng, spot?})` flies the map there. */
export default function InsightsPanel({ onClose, onFocus }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    getMmrInsights().then(setD).catch((e) => setErr(e.message));
  }, []);

  if (err) return <p className="t2 p-5 text-[13px]">Couldn't load the analysis: {err}</p>;
  if (!d) {
    return (
      <div className="space-y-3 p-5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-24 rounded-xl" />
        ))}
      </div>
    );
  }
  const t = d.trend;
  const first = t.deaths[0];
  const last = t.deaths[t.deaths.length - 1];
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="pb-8">
      <div className="flex items-start justify-between px-5 pt-5">
        <div>
          <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">Mumbai Metropolitan Region · 2018–2023</div>
          <h2 className="mt-1 text-[22px] leading-tight font-semibold tracking-tight">Why crashes happen</h2>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close" className="hover-row t2 -mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full">
            <Icon name="close" size={16} stroke={2} />
          </button>
        )}
      </div>
      <nav className="no-scrollbar mt-3 flex gap-1 overflow-x-auto px-5">
        {NAV.map(([id, label]) => (
          <button key={id} type="button" onClick={() => jump(id)} className="chip shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium">
            {label}
          </button>
        ))}
      </nav>

      <Section
        id="trend"
        icon="chart"
        title="The trend"
        lead={`Mumbai lost ${n(last)} people on its roads in ${t.years[t.years.length - 1]} — ${pct(first - last, first)}% fewer than in ${t.years[0]}, but still one every day.`}
      >
        <Block src={<Src data={d} refs={{ source: t.source, page: t.page, figure: t.figure }} />}>
          <Lines x={t.years.map(String)} series={[{ label: 'Deaths', values: t.deaths }, { label: 'Fatal crashes', values: t.fatalCrashes }]} />
          <p className="t3 mt-1 text-[11px]">{t.note}</p>
        </Block>
      </Section>

      <Who d={d} />
      <When d={d} />
      <Where d={d} onFocus={onFocus} />
      <Why d={d} />
      <Cases d={d} onFocus={onFocus} />
      <Model d={d} />

      <Section id="gaps" icon="info" title="What the data can't tell us">
        <ul className="t2 space-y-1.5 text-[12px] leading-snug">
          {d.gaps.map((g) => (
            <li key={g} className="flex gap-2">
              <span className="t3">•</span>
              <span>{g}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

