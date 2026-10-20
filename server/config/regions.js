// The two map regions (TRD §12, §18). MMR is the project and the default view; the statewide
// view is the frozen v1 app, kept behind a toggle (plus the highways layer, TRD §4d).
// Adding Pune later means a new entry here plus its data under server/data/<region>/.

export const REGIONS = {
  mmr: {
    id: 'mmr',
    name: 'Mumbai Metropolitan Region',
    short: 'MMR',
    default: true,
    // Weather points every WEATHER_DEG inside the border; Open-Meteo is no sharper than ~5-10 km and
    // counts every location against its free quota (TRD §19).
    weatherDeg: 0.1,
  },
  state: {
    id: 'state',
    name: 'Maharashtra',
    short: 'Maharashtra',
    bounds: [
      [15.6, 72.6],
      [22.1, 80.9],
    ],
  },
};

export const DEFAULT_REGION = 'mmr';
