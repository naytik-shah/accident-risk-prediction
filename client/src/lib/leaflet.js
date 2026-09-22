// leaflet.heat is a classic plugin that patches the global `L`, so expose it
// before the plugin module evaluates (ES imports run in order).
import L from 'leaflet';

window.L = L;

export default L;
