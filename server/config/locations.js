// The fixed 18 locations from PRD.md §4. Coordinates pin-verified 2026-09-23:
// located with OSM Nominatim, then snapped onto the road segment TomTom
// matches for traffic (so every point returns live flow data). roadType / speedLimit / locationDetail are
// demo estimates (PRD §4 "static model inputs"), not sourced data.
//
// Model mapping: junction → locationDetail "Intersection", ghat → "Curve";
// traffic signal → trafficControl "Signals", otherwise "None".
// `crossing` has no column in the dataset, so it is shown but not modelled.

const L = (o) => ({
  isLandslideZone: false,
  slopeRiskFactor: null,
  junction: false,
  trafficSignal: false,
  crossing: false,
  ...o,
});

export const LOCATIONS = [
  L({ slug: 'sion-circle', name: 'Sion Circle', region: 'Mumbai', lat: 19.04271, lng: 72.86347,
      junction: true, trafficSignal: true, crossing: true,
      roadType: 'Urban Road', speedLimit: 50, locationDetail: 'Intersection' }),
  L({ slug: 'weh-andheri', name: 'Western Express Hwy (Andheri)', region: 'Mumbai', lat: 19.11251, lng: 72.85445,
      junction: true, trafficSignal: true,
      roadType: 'National Highway', speedLimit: 70, locationDetail: 'Intersection' }),
  L({ slug: 'eeh-ghatkopar', name: 'Eastern Express Hwy (Ghatkopar)', region: 'Mumbai', lat: 19.08062, lng: 72.91812,
      roadType: 'National Highway', speedLimit: 70, locationDetail: 'Straight Road' }),
  L({ slug: 'bwsl-approach', name: 'Bandra–Worli Sea Link approach', region: 'Mumbai', lat: 19.03468, lng: 72.81656,
      roadType: 'Urban Road', speedLimit: 80, locationDetail: 'Bridge' }),
  L({ slug: 'mulund-check-naka', name: 'Mulund Check Naka', region: 'Mumbai', lat: 19.18555, lng: 72.95618,
      junction: true, trafficSignal: true, crossing: true,
      roadType: 'National Highway', speedLimit: 50, locationDetail: 'Intersection' }),
  L({ slug: 'katraj-ghat', name: 'Katraj Ghat / Pune–Satara Rd', region: 'Pune', lat: 18.41496, lng: 73.8562,
      roadType: 'National Highway', speedLimit: 40, locationDetail: 'Curve' }),
  L({ slug: 'hinjawadi', name: 'Hinjawadi IT Corridor', region: 'Pune', lat: 18.59127, lng: 73.73294,
      junction: true, trafficSignal: true, crossing: true,
      roadType: 'Urban Road', speedLimit: 50, locationDetail: 'Intersection' }),
  L({ slug: 'dwarka-circle', name: 'Dwarka Circle', region: 'Nashik', lat: 19.99423, lng: 73.797,
      junction: true, trafficSignal: true, crossing: true,
      roadType: 'Urban Road', speedLimit: 40, locationDetail: 'Intersection' }),
  L({ slug: 'zero-mile', name: 'Zero Mile / Variety Square', region: 'Nagpur', lat: 21.14525, lng: 79.08103,
      junction: true, trafficSignal: true, crossing: true,
      roadType: 'Urban Road', speedLimit: 40, locationDetail: 'Intersection' }),
  L({ slug: 'nagpur-wardha-road', name: 'Nagpur–Wardha Road', region: 'Nagpur', lat: 21.05993, lng: 79.05575,
      roadType: 'National Highway', speedLimit: 80, locationDetail: 'Straight Road' }),
  L({ slug: 'aurangabad-jalna', name: 'Aurangabad–Jalna Highway', region: 'Chhatrapati Sambhajinagar', lat: 19.87074, lng: 75.39106,
      roadType: 'National Highway', speedLimit: 80, locationDetail: 'Straight Road' }),
  L({ slug: 'mumbai-goa-mahad', name: 'Mumbai–Goa Highway near Mahad', region: 'Konkan', lat: 18.08543, lng: 73.43018,
      isLandslideZone: true, slopeRiskFactor: 0.55,
      roadType: 'National Highway', speedLimit: 60, locationDetail: 'Curve' }),
  L({ slug: 'malshej-ghat', name: 'Malshej Ghat', region: 'Thane–Pune border', lat: 19.33765, lng: 73.79162,
      isLandslideZone: true, slopeRiskFactor: 0.80,
      roadType: 'National Highway', speedLimit: 40, locationDetail: 'Curve' }),
  L({ slug: 'tamhini-ghat', name: 'Tamhini Ghat', region: 'Pune–Raigad border', lat: 18.44823, lng: 73.43199,
      isLandslideZone: true, slopeRiskFactor: 0.75,
      roadType: 'State Highway', speedLimit: 40, locationDetail: 'Curve' }),
  L({ slug: 'bhor-ghat', name: 'Bhor Ghat / Khandala', region: 'Pune district', lat: 18.7695, lng: 73.368,
      isLandslideZone: true, slopeRiskFactor: 0.70,
      roadType: 'National Highway', speedLimit: 50, locationDetail: 'Curve' }),
  L({ slug: 'kasara-ghat', name: 'Kasara Ghat', region: 'Thane–Nashik border', lat: 19.69009, lng: 73.49589,
      isLandslideZone: true, slopeRiskFactor: 0.75,
      roadType: 'National Highway', speedLimit: 40, locationDetail: 'Curve' }),
  L({ slug: 'varandha-ghat', name: 'Varandha Ghat', region: 'Pune–Konkan', lat: 18.11074, lng: 73.61236,
      isLandslideZone: true, slopeRiskFactor: 0.65,
      roadType: 'State Highway', speedLimit: 30, locationDetail: 'Curve' }),
  L({ slug: 'amboli-ghat', name: 'Amboli Ghat', region: 'Sindhudurg', lat: 15.95894, lng: 73.99742,
      isLandslideZone: true, slopeRiskFactor: 0.85,
      roadType: 'State Highway', speedLimit: 30, locationDetail: 'Curve' }),
];
