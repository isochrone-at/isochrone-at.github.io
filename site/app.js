(() => {
  'use strict';

  const TU_SECONDS = 10;
  const WALK_DETOUR = 1.3;
  const WALK_SPEED = 1.25;
  const METRES_PER_DEGREE = 111320;
  const UNREACHABLE = 65535;
  const DAY_MS = 86400000;
  const RESOLUTIONS = [300, 500, 750, 1000, 1500, 2500];
  const AUTO_RESOLUTIONS = [300, 500, 750, 1000, 1500, 2500, 4000, 6000];
  const MODE_KEYS = ['tram', 'subway', 'rail', 'bus', 'ferry', 'lift', 'funicular', 'other'];
  const TILE_BOUNDS = [[46.35, 9.5], [49.05, 17.2]];
  const TILES = {
    map: ['geolandbasemap', 'png'],
    grey: ['bmapgrau', 'png'],
    aerial: ['bmaporthofoto30cm', 'jpeg']
  };

  const STRINGS = {
    en: {
      documentTitle: 'Austria transit isochrones',
      title: 'Austria by public transport',
      subtitle: 'How far you get from one place, by train, tram and bus',
      mapLabel: 'Transit isochrone map', controlsLabel: 'Isochrone controls',
      about: 'About', options: 'Options', language: 'Language', theme: 'Theme',
      themeSystem: 'System', themeLight: 'Light', themeDark: 'Dark',
      loading: 'Loading timetable…', loadingFiles: 'Loading timetable… {loaded}/{total} files',
      from: 'From', searchStations: 'Search stations', locateMe: 'Locate me',
      locating: 'Locating…', locationError: 'Location unavailable. Choose a station instead.',
      locationUnsupported: 'Location is not supported by this browser.',
      date: 'Date', departAt: 'Depart at', within: 'Within', minutesShort: '{minutes} min',
      departureTimeline: 'Departure timeline', departureHandle: 'Departure time', windowHandle: 'Departure window',
      timelineText: 'at {time}, depart within {minutes} min', timelineArrival: 'leaving at {time}, earliest arrival',
      maxDuration: 'Max duration', thirtyMin: '30 min', sixHours: '6 h', optimize: 'Optimize',
      duration: 'Duration', arrival: 'Arrival', filters: 'Filters', map: 'Map', diff: 'Diff',
      settingsTabs: 'Settings tabs', maxTransfers: 'Max transfers', any: 'Any', transfers: 'Transfers',
      modes: 'Transport modes', modeTram: 'Tram', modeSubway: 'Subway', modeRail: 'Rail',
      modeBus: 'Bus', modeFerry: 'Ferry', modeLift: 'Lift', modeFunicular: 'Cable car / funicular', modeOther: 'Other',
      resolution: 'Resolution', auto: 'Auto', metres: '{metres} m', colours: 'Colours', viz: 'Viz',
      squares: 'Squares', dots: 'Dots', background: 'Background', plain: 'Plain', grey: 'Grey', aerial: 'Aerial',
      tilesUnavailable: 'Basemap tiles are unavailable; only Plain can be used.',
      diffExplanation: 'Compare travel times on the active date with another date.',
      enableDiff: 'Enable comparison', activeDate: 'Active date', compareTo: 'Compare to',
      walkingOnly: 'Walking only', oneVehicle: '1 vehicle', twoVehicles: '2 vehicles',
      threeVehicles: '3 vehicles', fourVehicles: '4 vehicles', fiveVehicles: '5+ vehicles',
      activeOnly: 'Active date only', compareOnly: 'Compare date only',
      diffMinus60: '−60 min', diffMinus30: '−30 min', diffPlus30: '+30 min', diffPlus60: '+60 min',
      mapOnly: 'Map only', mapHint: 'Drag the pin to change the start · click the map to see the connection',
      connection: 'Connection', preview: 'Preview', findingConnection: 'Finding connection…',
      closeConnection: 'Close connection', mapLegend: 'Map legend',
      dataCredit: 'Data source: Mobilitätsverbünde Österreich OG - data.mobilitaetsverbuende.at',
      dataLicence: 'Licence, changes made and disclaimer for the timetable data', basemapCredit: 'Basemap:', licence: 'CC BY 4.0', bordersCredit: 'Borders: Natural Earth', ideaCredit: 'Based entirely on the idea of', ideaBy: 'by', ideaNote: 'This is an independent project for Austria, not affiliated with isochrone.ch.',
      introTitle: 'Explore Austria by public transport', close: 'Close',
      introStartTitle: 'Choose a start', introStart: 'Search for a station, use your location, or drag the pin.',
      introTimeTitle: 'Set a time', introTime: 'Choose a date, departure time and travel options.',
      introExploreTitle: 'Explore', introExplore: 'Hover over the map to preview a connection and click to pin it.',
      exploreMap: 'Explore the map', timetableLoading: 'Timetable loading…',
      timetableRange: 'Timetable dates: {start} to {end}',
      estimateNote: 'Times are from stop to stop on the planned timetable. Walking is only counted for changes between stops up to 400 m apart. Abroad, local transport is included for a strip along the border (Bavaria, South Tyrol, Czechia, the Bratislava region, eastern Switzerland, Liechtenstein); farther away only railway stations appear. Bavarian data covers about one month ahead.',
      startPoint: 'Start point', destination: 'Destination', chooseOrigin: 'Choose an origin to begin.',
      computing: 'Computing…', resultStatus: '{elapsed} · {count} stations reached',
      hoursMinutes: '{hours} h {minutes} min', hours: '{hours} h', minutes: '{minutes} min',
      tickHoursMinutes: '{hours} h {minutes}', vehiclesUnknown: 'vehicles unknown',
      vehicles: '{count} vehicle', vehiclesPlural: '{count} vehicles',
      notReachable: 'Not reachable within {duration}',
      notReachableNote: 'Try increasing the maximum duration or changing the travel settings.',
      walkingOnlyTitle: 'Walking only · {time}',
      walkingOnlyNote: 'Walking only from the start. No ride is needed for this cell.',
      compareReachableOnly: 'Reachable on the comparison date only · {time}',
      noConnection: 'No connection found', noConnectionNote: 'No journey was found with the selected settings.',
      stopsReachable: '{count} {noun} reachable in {time}', stop: 'stop', stops: 'stops',
      journeySummary: 'Depart {depart} · arrive {arrival} · {changes}',
      changes: '{count} change', changesPlural: '{count} changes',
      rideLeg: '{duration} · {stops}', walkLeg: 'Walk {duration}', platform: 'Pl. {platform}',
      openScotty: 'Open in ÖBB Scotty', openVao: 'Open in VAO route planner', connectionError: 'Connection error',
      error: 'Error: {message}', workerError: 'Worker error: {message}', unknownError: 'unknown error',
      responseError: 'Could not read a worker response.'
    },
    de: {
      documentTitle: 'Österreich-Fahrzeitkarte',
      title: 'Österreich mit öffentlichen Verkehrsmitteln',
      subtitle: 'Wie weit du von einem Ort mit Zug, Straßenbahn und Bus kommst',
      mapLabel: 'Fahrzeitkarte des öffentlichen Verkehrs', controlsLabel: 'Einstellungen der Fahrzeitkarte',
      about: 'Über', options: 'Optionen', language: 'Sprache', theme: 'Design',
      themeSystem: 'System', themeLight: 'Hell', themeDark: 'Dunkel',
      loading: 'Fahrplan wird geladen…', loadingFiles: 'Fahrplan wird geladen… {loaded}/{total} Dateien',
      from: 'Von', searchStations: 'Stationen suchen', locateMe: 'Meinen Standort verwenden',
      locating: 'Standort wird bestimmt…', locationError: 'Standort nicht verfügbar. Bitte eine Station wählen.',
      locationUnsupported: 'Dieser Browser unterstützt keine Standortbestimmung.',
      date: 'Datum', departAt: 'Abfahrt', within: 'Innerhalb', minutesShort: '{minutes} Min.',
      departureTimeline: 'Abfahrts-Zeitleiste', departureHandle: 'Abfahrtszeit', windowHandle: 'Abfahrtsfenster',
      timelineText: 'ab {time}, Abfahrt innerhalb von {minutes} Min.', timelineArrival: 'Abfahrt {time}, früheste Ankunft',
      maxDuration: 'Maximale Dauer', thirtyMin: '30 Min.', sixHours: '6 Std.', optimize: 'Optimieren',
      duration: 'Dauer', arrival: 'Ankunft', filters: 'Filter', map: 'Karte', diff: 'Vergleich',
      settingsTabs: 'Einstellungsbereiche', maxTransfers: 'Maximale Umstiege', any: 'Beliebig', transfers: 'Umstiege',
      modes: 'Verkehrsmittel', modeTram: 'Straßenbahn', modeSubway: 'U-Bahn', modeRail: 'Zug',
      modeBus: 'Bus', modeFerry: 'Fähre', modeLift: 'Seilbahn', modeFunicular: 'Seilbahn / Standseilbahn', modeOther: 'Andere',
      resolution: 'Auflösung', auto: 'Auto', metres: '{metres} m', colours: 'Farben', viz: 'Darstellung',
      squares: 'Quadrate', dots: 'Punkte', background: 'Hintergrund', plain: 'Einfarbig', grey: 'Grau', aerial: 'Luftbild',
      tilesUnavailable: 'Basemap-Kacheln sind nicht verfügbar; nur Einfarbig kann verwendet werden.',
      diffExplanation: 'Vergleiche die Fahrzeiten am aktiven Datum mit einem anderen Datum.',
      enableDiff: 'Vergleich aktivieren', activeDate: 'Aktives Datum', compareTo: 'Vergleichen mit',
      walkingOnly: 'Nur zu Fuß', oneVehicle: '1 Fahrzeug', twoVehicles: '2 Fahrzeuge',
      threeVehicles: '3 Fahrzeuge', fourVehicles: '4 Fahrzeuge', fiveVehicles: '5+ Fahrzeuge',
      activeOnly: 'Nur aktives Datum', compareOnly: 'Nur Vergleichsdatum',
      diffMinus60: '−60 Min.', diffMinus30: '−30 Min.', diffPlus30: '+30 Min.', diffPlus60: '+60 Min.',
      mapOnly: 'Nur Karte', mapHint: 'Pin verschieben, um den Start zu ändern · Karte anklicken, um die Verbindung zu sehen',
      connection: 'Verbindung', preview: 'Vorschau', findingConnection: 'Verbindung wird gesucht…',
      closeConnection: 'Verbindung schließen', mapLegend: 'Kartenlegende',
      dataCredit: 'Data source: Mobilitätsverbünde Österreich OG - data.mobilitaetsverbuende.at',
      dataLicence: 'Lizenz, Änderungen und Haftungsausschluss zu den Fahrplandaten', basemapCredit: 'Basemap:', licence: 'CC BY 4.0', bordersCredit: 'Grenzen: Natural Earth', ideaCredit: 'Beruht vollständig auf der Idee von', ideaBy: 'von', ideaNote: 'Dies ist ein unabhängiges Projekt für Österreich, ohne Verbindung zu isochrone.ch.',
      introTitle: 'Österreich mit öffentlichen Verkehrsmitteln entdecken', close: 'Schließen',
      introStartTitle: 'Start wählen', introStart: 'Suche eine Station, verwende deinen Standort oder verschiebe den Pin.',
      introTimeTitle: 'Zeit einstellen', introTime: 'Wähle Datum, Abfahrtszeit und Reiseoptionen.',
      introExploreTitle: 'Entdecken', introExplore: 'Bewege den Zeiger über die Karte für eine Vorschau und klicke, um sie anzuheften.',
      exploreMap: 'Karte entdecken', timetableLoading: 'Fahrplan wird geladen…',
      timetableRange: 'Fahrplandaten: {start} bis {end}',
      estimateNote: 'Zeiten gelten von Haltestelle zu Haltestelle laut Planfahrplan. Fußwege zählen nur beim Umsteigen zwischen Haltestellen bis 400 m Abstand. Im Ausland ist der Nahverkehr in einem Streifen entlang der Grenze enthalten (Bayern, Südtirol, Tschechien, Region Bratislava, Ostschweiz, Liechtenstein); weiter entfernt erscheinen nur Bahnhöfe. Die bayerischen Daten reichen etwa einen Monat voraus.',
      startPoint: 'Startpunkt', destination: 'Ziel', chooseOrigin: 'Wähle einen Startpunkt.',
      computing: 'Wird berechnet…', resultStatus: '{elapsed} · {count} Stationen erreicht',
      hoursMinutes: '{hours} Std. {minutes} Min.', hours: '{hours} Std.', minutes: '{minutes} Min.',
      tickHoursMinutes: '{hours} Std. {minutes}', vehiclesUnknown: 'Fahrzeuge unbekannt',
      vehicles: '{count} Fahrzeug', vehiclesPlural: '{count} Fahrzeuge',
      notReachable: 'Nicht erreichbar innerhalb von {duration}',
      notReachableNote: 'Erhöhe die maximale Dauer oder ändere die Reiseeinstellungen.',
      walkingOnlyTitle: 'Nur zu Fuß · {time}',
      walkingOnlyNote: 'Vom Start nur zu Fuß erreichbar. Für diese Zelle ist kein Fahrzeug nötig.',
      compareReachableOnly: 'Nur am Vergleichsdatum erreichbar · {time}',
      noConnection: 'Keine Verbindung gefunden', noConnectionNote: 'Mit den gewählten Einstellungen wurde keine Verbindung gefunden.',
      stopsReachable: '{count} {noun} in {time} erreichbar', stop: 'Station', stops: 'Stationen',
      journeySummary: 'Abfahrt {depart} · Ankunft {arrival} · {changes}',
      changes: '{count} Umstieg', changesPlural: '{count} Umstiege',
      rideLeg: '{duration} · {stops}', walkLeg: 'Zu Fuß {duration}', platform: 'Steig {platform}',
      openScotty: 'In ÖBB Scotty öffnen', openVao: 'Im VAO-Routenplaner öffnen', connectionError: 'Verbindungsfehler',
      error: 'Fehler: {message}', workerError: 'Worker-Fehler: {message}', unknownError: 'unbekannter Fehler',
      responseError: 'Antwort des Workers konnte nicht gelesen werden.'
    }
  };

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (_) {}
  }

  function readParams() {
    try { return new URLSearchParams(window.location.search); } catch (_) { return new URLSearchParams(); }
  }

  const params = readParams();
  const savedLanguage = storageGet('isochrone-language');
  let language = params.get('lang') || savedLanguage || (navigator.language || 'en');
  language = language.toLowerCase().startsWith('de') ? 'de' : 'en';

  function t(key, values = {}) {
    const text = (STRINGS[language] && STRINGS[language][key]) || STRINGS.en[key] || key;
    return text.replace(/\{(\w+)\}/g, (_, name) => values[name] === undefined ? `{${name}}` : String(values[name]));
  }

  function applyTranslations() {
    document.documentElement.lang = language;
    document.title = t('documentTitle');
    document.querySelectorAll('[data-i18n]').forEach(element => { element.textContent = t(element.dataset.i18n); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
      element.placeholder = t(element.dataset.i18nPlaceholder);
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
      element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(element => {
      element.title = t(element.dataset.i18nTitle);
    });
  }

  const ui = {
    drawer: document.getElementById('settings-drawer'), drawerClose: document.getElementById('drawer-close'),
    panelToggle: document.getElementById('panel-toggle'), timeControls: document.getElementById('time-controls'),
    timeSection: document.getElementById('time-section'), aboutButton: document.getElementById('about-button'),
    language: document.getElementById('language'), languageToggle: document.getElementById('language-toggle'),
    theme: document.getElementById('theme'), from: document.getElementById('from'),
    locate: document.getElementById('locate-button'), suggestions: document.getElementById('suggestions'),
    date: document.getElementById('date'), depart: document.getElementById('depart'),
    window: document.getElementById('window'), timelineText: document.getElementById('timeline-text'),
    timeTrack: document.getElementById('time-track'), timeTicks: document.getElementById('time-ticks'),
    timeBand: document.getElementById('time-band'), timeLeft: document.getElementById('time-band-left'),
    timeRight: document.getElementById('time-band-right'), timeLabels: document.getElementById('time-labels'),
    maxDuration: document.getElementById('max-duration'), durationValue: document.getElementById('duration-value'),
    filtersDot: document.getElementById('filters-dot'), maxTransfers: document.getElementById('max-transfers'),
    transfersValue: document.getElementById('transfers-value'), modeButtons: document.getElementById('mode-buttons'),
    resolution: document.getElementById('resolution'), resolutionAuto: document.getElementById('resolution-auto'),
    resolutionValue: document.getElementById('resolution-value'), colour: document.getElementById('colour'),
    diffEnabled: document.getElementById('diff-enabled'), diffActiveDate: document.getElementById('diff-active-date'),
    compareDate: document.getElementById('compare-date'), loading: document.getElementById('loading'),
    loadingProgress: document.getElementById('loading-progress'), loadingText: document.getElementById('loading-text'),
    durationLegend: document.getElementById('duration-legend'), durationSteps: document.getElementById('duration-steps'),
    durationScale: document.getElementById('duration-scale'), ridesLegend: document.getElementById('rides-legend'),
    diffLegend: document.getElementById('diff-legend'), diffSteps: document.getElementById('diff-steps'),
    status: document.getElementById('status'), tooltip: document.getElementById('cell-tooltip'),
    hint: document.getElementById('map-hint'), connectionCard: document.getElementById('connection-card'),
    connectionState: document.getElementById('connection-state'), connectionTitle: document.getElementById('connection-title'),
    connectionBody: document.getElementById('connection-body'), connectionClose: document.getElementById('connection-close'),
    tileCredit: document.getElementById('tile-credit'), timetableDates: document.getElementById('timetable-dates'),
    intro: document.getElementById('intro-dialog'), introExplore: document.getElementById('intro-explore'),
    introX: document.getElementById('intro-x')
  };

  const state = {
    ready: false, map: null, meta: null, lat: null, lon: null, weight: null, names: null,
    normalisedNames: null, stationOrder: null, origin: null, originMarker: null,
    labelLayer: null, backgroundLayer: null, railLayer: null, borders: null, railLines: null,
    overlay: null, grid: null, cellMetres: 750, result: null, lastQuery: null,
    pendingJourney: null, queuedHover: null, journeyLayer: null, pinned: false,
    hoverActive: false, previewKey: null, hasTiles: false, tilesAvailable: false,
    tileLayer: null, europeLayer: null, gridBox: null, defaultDate: '', resultStats: null, lastJourneyMessage: null,
    lastJourneyPending: null
  };

  let querySerial = 0;
  let latestQuerySent = 0;
  let journeySerial = 0;
  let latestJourneySent = 0;
  let queryTimer = null;
  let labelFrame = null;
  let activeSuggestion = -1;
  let timelineDrag = null;
  let palette = null;

  function readPalette() {
    const styles = getComputedStyle(document.documentElement);
    const names = [
      'panel', 'land', 'ink', 'muted', 'line', 'railLine', 'accent', 'accent-ink', 'walk',
      ...MODE_KEYS,
      'ramp-0', 'ramp-1', 'ramp-2', 'ramp-3', 'ramp-4', 'ramp-5',
      'ride-walk', 'ride-1', 'ride-2', 'ride-3', 'ride-4', 'ride-5',
      'diff-faster-1', 'diff-faster-2', 'diff-faster-3', 'diff-neutral',
      'diff-slower-1', 'diff-slower-2', 'diff-slower-3', 'diff-active-only', 'diff-compare-only'
    ];
    const hex = {};
    for (const name of names) hex[name] = styles.getPropertyValue(`--${name}`).trim();
    const flat = list => new Uint8Array(list.flatMap(name => hexToRGB(hex[name])));
    return {
      hex,
      duration: flat(['ramp-0', 'ramp-1', 'ramp-2', 'ramp-3', 'ramp-4', 'ramp-5']),
      rides: flat(['ride-walk', 'ride-1', 'ride-2', 'ride-3', 'ride-4', 'ride-5']),
      diffFaster: flat(['diff-faster-1', 'diff-faster-2', 'diff-faster-3']),
      diffSlower: flat(['diff-slower-1', 'diff-slower-2', 'diff-slower-3']),
      diffNeutral: flat(['diff-neutral']), diffActiveOnly: flat(['diff-active-only']),
      diffCompareOnly: flat(['diff-compare-only'])
    };
  }

  function hexToRGB(value) {
    const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
    if (!match) throw new Error(`Invalid colour custom property: ${value}`);
    return match.slice(1).map(part => parseInt(part, 16));
  }

  const worker = new Worker('worker.js', {type: 'module'});

  function setStatus(text, error = false) {
    ui.status.textContent = text;
    ui.status.classList.toggle('error', error);
  }

  function formatMinutes(minutes) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours && rest) return t('hoursMinutes', {hours, minutes: rest});
    if (hours) return t('hours', {hours});
    return t('minutes', {minutes: rest});
  }

  function formatTU(tu) {
    return formatMinutes(Math.round(tu * TU_SECONDS / 60));
  }

  function formatTick(minutes) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours && rest) return t('tickHoursMinutes', {hours, minutes: rest});
    if (hours) return t('hours', {hours});
    return t('minutesShort', {minutes: rest});
  }

  function formatClock(tu) {
    const minutes = ((Math.floor(tu / 6) % 1440) + 1440) % 1440;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }

  function formatDate(iso) {
    const date = parseISODate(iso);
    if (date === null) return iso;
    try {
      return new Intl.DateTimeFormat(language === 'de' ? 'de-AT' : 'en-GB', {
        year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'
      }).format(new Date(date));
    } catch (_) { return iso; }
  }

  function walkTU(metres) {
    return Math.ceil(metres * WALK_DETOUR / WALK_SPEED / TU_SECONDS);
  }

  function distanceMetres(latA, lonA, latB, lonB) {
    const cos = Math.cos((latA + latB) * 0.5 * Math.PI / 180);
    const dx = (lonA - lonB) * METRES_PER_DEGREE * cos;
    const dy = (latA - latB) * METRES_PER_DEGREE;
    return Math.hypot(dx, dy);
  }

  function normalise(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function escapeHTML(text) {
    return text.replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function radioValue(name) {
    const checked = document.querySelector(`input[name="${name}"]:checked`);
    return checked ? checked.value : '';
  }

  function setRadio(name, value) {
    const input = document.querySelector(`input[name="${name}"][value="${value}"]`);
    if (input) input.checked = true;
  }

  function parseISODate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    const time = Date.parse(`${iso}T00:00:00Z`);
    return Number.isFinite(time) ? time : null;
  }

  function isoDate(time) {
    return new Date(time).toISOString().slice(0, 10);
  }

  function addDays(iso, days) {
    const time = parseISODate(iso);
    return time === null ? '' : isoDate(time + days * DAY_MS);
  }

  function dayIndex(iso) {
    if (!state.meta) return 0;
    const date = parseISODate(iso);
    const start = parseISODate(state.meta.date_start);
    if (date === null || start === null) return 0;
    return Math.round((date - start) / DAY_MS);
  }

  function todayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function clampDate(iso) {
    if (!state.meta) return iso;
    const minimum = state.meta.date_start;
    const maximum = addDays(minimum, state.meta.n_days - 1);
    const time = parseISODate(iso);
    if (time === null) return state.meta.reference_date || minimum;
    if (time < parseISODate(minimum)) return minimum;
    if (time > parseISODate(maximum)) return maximum;
    return iso;
  }

  function inputMinutes() {
    const match = /^(\d{2}):(\d{2})/.exec(ui.depart.value);
    if (!match) return 480;
    return clamp(Number(match[1]) * 60 + Number(match[2]), 0, 1439);
  }

  function timelineDeparture() {
    const minutes = inputMinutes();
    return minutes < 240 ? minutes + 1440 : minutes;
  }

  function parseTime(value) {
    const match = /^(\d{2}):(\d{2})/.exec(value);
    const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : 480;
    // 00:00–03:59 belong to the night after the selected calendar date.
    return minutes * 6 + (minutes < 240 ? 8640 : 0);
  }

  function selectedDay() {
    return dayIndex(ui.date.value);
  }

  function selectedModes() {
    let modes = 128; // Mode 7 (other) is always included; the mask is eight bits.
    ui.modeButtons.querySelectorAll('button[data-mode][aria-pressed="true"]').forEach(button => {
      modes |= 1 << Number(button.dataset.mode);
    });
    // The feeds file gondolas and funiculars alike under mode 6: one toggle covers 5 and 6.
    if (modes & 64) modes |= 32;
    return modes & 255;
  }

  function maxRides() {
    const transfers = Number(ui.maxTransfers.value);
    return transfers >= 6 ? 0 : transfers + 1;
  }

  function querySettings() {
    const windowMinutes = clamp(Number(ui.window.value) || 0, 0, 240);
    const compareDay = ui.diffEnabled.checked && ui.compareDate.value ? dayIndex(ui.compareDate.value) : -1;
    return {
      day: selectedDay(), compareDay,
      lat: state.origin.lat, lon: state.origin.lon,
      depart: parseTime(ui.depart.value), window: windowMinutes * 6,
      step: (windowMinutes <= 60 ? 2 : 5) * 6,
      maxDuration: Number(ui.maxDuration.value) * 6,
      maxRides: maxRides(), modes: selectedModes(), optimize: radioValue('optimize') || 'duration'
    };
  }

  function updateTimeline() {
    const departure = timelineDeparture();
    const windowMinutes = clamp(Number(ui.window.value) || 0, 0, 240);
    const arrival = radioValue('optimize') === 'arrival';
    ui.timelineText.textContent = arrival ? t('timelineArrival', {time: formatClock(parseTime(ui.depart.value))}) :
      t('timelineText', {time: formatClock(parseTime(ui.depart.value)), minutes: windowMinutes});
    const left = clamp((departure - 240) / 1440, 0, 1) * 100;
    const right = clamp((departure + windowMinutes - 240) / 1440, 0, 1) * 100;
    ui.timeBand.style.left = `${left}%`;
    ui.timeBand.style.width = `${Math.max(0.3, right - left)}%`;
    ui.timeBand.classList.toggle('disabled', arrival);
    ui.timeBand.setAttribute('aria-disabled', String(arrival));
    ui.timeLeft.setAttribute('aria-valuemin', '04:00');
    ui.timeLeft.setAttribute('aria-valuemax', '04:00');
    ui.timeLeft.setAttribute('aria-valuenow', ui.depart.value);
    ui.timeRight.setAttribute('aria-valuemin', '0');
    ui.timeRight.setAttribute('aria-valuemax', '240');
    ui.timeRight.setAttribute('aria-valuenow', String(windowMinutes));
  }

  function createTimelineTicks() {
    ui.timeTicks.replaceChildren();
    ui.timeLabels.replaceChildren();
    for (let hour = 4; hour <= 28; hour++) {
      const position = (hour - 4) / 24 * 100;
      const tick = document.createElement('i');
      tick.className = `time-tick${hour % 4 === 0 ? ' major' : ''}`;
      tick.style.left = `${position}%`;
      ui.timeTicks.appendChild(tick);
      if (hour % 4 === 0 || hour === 28) {
        const label = document.createElement('span');
        label.className = 'time-label';
        label.style.left = `${position}%`;
        label.textContent = `${String(hour % 24).padStart(2, '0')}:00`;
        ui.timeLabels.appendChild(label);
      }
    }
  }

  function updateOptimizeState() {
    const arrival = radioValue('optimize') === 'arrival';
    ui.window.disabled = arrival;
    updateTimeline();
  }

  function updateDurationLabels() {
    const minutes = Number(ui.maxDuration.value);
    ui.durationValue.textContent = formatMinutes(minutes);
    ui.durationSteps.replaceChildren();
    for (let i = 0; i < 6; i++) {
      const step = document.createElement('i');
      step.style.background = `var(--ramp-${i})`;
      ui.durationSteps.appendChild(step);
    }
    ui.durationScale.replaceChildren();
    for (let tick = 0; tick <= minutes; tick += 30) {
      const label = document.createElement('span');
      label.textContent = tick === 0 ? '0' : formatTick(tick);
      ui.durationScale.appendChild(label);
    }
    if (minutes % 30) {
      const label = document.createElement('span');
      label.textContent = formatTick(minutes);
      ui.durationScale.appendChild(label);
    }
  }

  function buildDiffLegend() {
    ui.diffSteps.replaceChildren();
    const colours = ['diff-faster-3', 'diff-faster-2', 'diff-faster-1', 'diff-neutral',
      'diff-slower-1', 'diff-slower-2', 'diff-slower-3'];
    for (const colour of colours) {
      const step = document.createElement('i');
      step.style.background = `var(--${colour})`;
      ui.diffSteps.appendChild(step);
    }
  }

  function updateLegend() {
    const diff = Boolean(ui.diffEnabled.checked && state.result && state.result.dur2 !== null && state.result.dur2 !== undefined);
    ui.diffLegend.hidden = !diff;
    ui.durationLegend.hidden = diff || ui.colour.value === 'rides';
    ui.ridesLegend.hidden = diff || ui.colour.value !== 'rides';
  }

  function updateFilterIndicators() {
    const transfers = Number(ui.maxTransfers.value);
    ui.transfersValue.textContent = transfers >= 6 ? t('any') : String(transfers);
    let excluded = 0;
    ui.modeButtons.querySelectorAll('button[data-mode]').forEach(button => {
      if (button.getAttribute('aria-pressed') !== 'true') excluded++;
    });
    ui.filtersDot.hidden = transfers < 6 ? false : excluded === 0;
  }

  function updateResolution() {
    const auto = ui.resolutionAuto.checked;
    ui.resolution.disabled = auto;
    ui.resolutionValue.textContent = auto ? t('auto') : t('metres', {metres: RESOLUTIONS[Number(ui.resolution.value)]});
  }

  function effectiveCellMetres() {
    if (!ui.resolutionAuto.checked) return RESOLUTIONS[Number(ui.resolution.value)];
    // Auto: the finest size whose squares are still a few pixels wide
    // (larger on small touch screens, where they must be tappable).
    if (!state.map) return 1500;
    const centre = state.map.getCenter();
    const metresPerPixel = 156543.03 * Math.cos(centre.lat * Math.PI / 180) / Math.pow(2, state.map.getZoom());
    const wanted = (window.innerWidth <= 700 ? 7 : 3) * metresPerPixel;
    for (const size of AUTO_RESOLUTIONS) if (size >= wanted) return size;
    return AUTO_RESOLUTIONS[AUTO_RESOLUTIONS.length - 1];
  }

  function activeBackground() {
    return radioValue('bg') || 'plain';
  }

  function syncURL() {
    try {
      const query = new URLSearchParams();
      if (state.origin) {
        query.set('lat', state.origin.lat.toFixed(5));
        query.set('lon', state.origin.lon.toFixed(5));
      }
      if (state.meta && ui.date.value && ui.date.value !== state.defaultDate) query.set('date', ui.date.value);
      if (inputMinutes() !== 480) query.set('time', String(inputMinutes()));
      const windowMinutes = clamp(Number(ui.window.value) || 0, 0, 240);
      if (windowMinutes !== 60) query.set('window', String(windowMinutes));
      if (Number(ui.maxDuration.value) !== 120) query.set('max', ui.maxDuration.value);
      if (radioValue('optimize') !== 'duration') query.set('optimize', radioValue('optimize'));
      if (Number(ui.maxTransfers.value) !== 6) query.set('transfers', ui.maxTransfers.value);
      const excluded = [];
      ui.modeButtons.querySelectorAll('button[data-mode]').forEach(button => {
        if (button.getAttribute('aria-pressed') !== 'true') excluded.push(button.dataset.mode);
      });
      if (excluded.length) query.set('excludedModes', excluded.join('-'));
      if (!ui.resolutionAuto.checked) query.set('res', String(RESOLUTIONS[Number(ui.resolution.value)]));
      if (ui.colour.value !== 'duration') query.set('colors', ui.colour.value);
      if (radioValue('viz') !== 'squares') query.set('viz', radioValue('viz'));
      const defaultBackground = state.tilesAvailable ? 'map' : 'plain';
      if (activeBackground() !== defaultBackground) query.set('bg', activeBackground());
      if (ui.theme.value !== 'system') query.set('theme', ui.theme.value);
      if (language !== 'en') query.set('lang', language);
      if (ui.diffEnabled.checked && ui.compareDate.value) query.set('diff', ui.compareDate.value);
      const search = query.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
    } catch (_) {}
  }

  function applyInitialControls() {
    const time = params.get('time');
    if (time !== null && /^\d+$/.test(time)) {
      const minutes = clamp(Number(time), 0, 1439);
      ui.depart.value = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }
    for (const [key, element, minimum, maximum] of [
      ['window', ui.window, 0, 240], ['max', ui.maxDuration, 30, 360], ['transfers', ui.maxTransfers, 0, 6]
    ]) {
      const value = Number(params.get(key));
      if (params.has(key) && Number.isFinite(value)) element.value = String(clamp(value, minimum, maximum));
    }
    if (['duration', 'arrival'].includes(params.get('optimize'))) setRadio('optimize', params.get('optimize'));
    { const c = params.get('colors') === 'transfers' ? 'rides' : params.get('colors'); if (['duration', 'rides'].includes(c)) ui.colour.value = c; }
    if (['squares', 'dots'].includes(params.get('viz'))) setRadio('viz', params.get('viz'));
    if (['plain', 'map', 'grey', 'aerial'].includes(params.get('bg'))) setRadio('bg', params.get('bg'));
    else setRadio('bg', 'map');
    const resolution = Number(params.get('res'));
    const index = RESOLUTIONS.indexOf(resolution);
    if (params.get('res') === 'auto' || !params.has('res') || index < 0) {
      ui.resolutionAuto.checked = true;
    } else {
      ui.resolutionAuto.checked = false;
      ui.resolution.value = String(index);
    }
    const excluded = (params.get('excludedModes') || '').split('-').filter(value => /^\d$/.test(value));
    ui.modeButtons.querySelectorAll('button[data-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(!excluded.includes(button.dataset.mode)));
    });
    updateOptimizeState();
    updateResolution();
    updateFilterIndicators();
  }

  function hideHint() {
    ui.hint.hidden = true;
  }

  function setOptionsOpen(open) {
    ui.drawer.hidden = !open;
    ui.panelToggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('options-open', open);
  }

  const timeMedia = window.matchMedia('(max-width: 700px)');
  function moveTimeControls() {
    if (timeMedia.matches) ui.timeSection.appendChild(ui.timeControls);
    else ui.panelToggle.before(ui.timeControls);
  }
  if (timeMedia.addEventListener) timeMedia.addEventListener('change', moveTimeControls);
  else if (timeMedia.addListener) timeMedia.addListener(moveTimeControls);

  function setTheme(value, save = true) {
    if (!['system', 'light', 'dark'].includes(value)) value = 'system';
    ui.theme.value = value;
    const dark = value === 'dark' || (value === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.background = activeBackground();
    palette = readPalette();
    if (save) storageSet('isochrone-theme', value);
    if (state.map) {
      drawBackground();
      drawRailLines();
      updateTiles();
      paintGrid();
      scheduleLabels();
    }
    updateDurationLabels();
    buildDiffLegend();
    updateLegend();
    syncURL();
  }

  function createPanes() {
    const panes = [
      ['backgroundPane', 150], ['railPane', 300], ['isochronePane', 400],
      ['journeyPane', 500], ['labelsPane', 600], ['pinPane', 700]
    ];
    for (const [name, zIndex] of panes) {
      state.map.createPane(name);
      state.map.getPane(name).style.zIndex = String(zIndex);
    }
  }

  function initialiseMap() {
    state.map = L.map('map', {
      preferCanvas: true, attributionControl: false, minZoom: 5.5, maxZoom: 15,
      zoomSnap: 0.25, zoomControl: false
    });
    L.control.zoom({position: 'topright'}).addTo(state.map);
    createPanes();
    state.labelLayer = L.layerGroup().addTo(state.map);
    state.backgroundLayer = L.layerGroup().addTo(state.map);
    state.railLayer = L.layerGroup().addTo(state.map);
    const wide = window.innerWidth > 700;
    state.map.fitBounds(TILE_BOUNDS, {paddingTopLeft: [12, wide ? 84 : 70], paddingBottomRight: [12, wide ? 150 : 170]});
    state.map.on('zoomend', handleZoom);
    state.map.on('moveend', scheduleLabels);
    state.map.on('moveend', () => {
      // After panning beyond the computed cells (e.g. abroad), draw them for the new view.
      if (state.grid && state.result && state.lastQuery && state.result.id === latestQuerySent && !gridCoversView(state.grid)) renderResult(state.result);
    });
    state.map.on('mousemove', handleMapMouseMove);
    state.map.on('mouseout', handleMapMouseOut);
    state.map.on('dragstart zoomstart', () => { hideTooltip(); clearPreview(); });
    state.map.on('click', handleMapClick);
    drawBackground();
    drawRailLines();
    scheduleLabels();
    updateTiles();
    addTilesIfAllowed();
  }

  // Europe-wide base map of the European Commission (Eurostat GISCO), drawn
  // under the Austrian tiles so the map does not end at the border.
  function europeURL(dark) {
    return `https://gisco-services.ec.europa.eu/maps/tiles/${dark ? 'OSMDarkGrayComposite' : 'OSMPositronComposite'}/EPSG3857/{z}/{x}/{y}.png`;
  }

  function tileURL(background) {
    const [layer, extension] = TILES[background];
    return `https://mapsneu.wien.gv.at/basemap/${layer}/normal/google3857/{z}/{y}/{x}.${extension}`;
  }

  function setTileControls() {
    document.querySelectorAll('input[name="bg"]').forEach(input => {
      input.disabled = input.value !== 'plain' && !state.tilesAvailable;
      const title = input.disabled ? t('tilesUnavailable') : '';
      input.title = title;
      input.parentElement.title = title;
    });
  }

  function updateTiles() {
    if (!state.map) return;
    let background = activeBackground();
    if (background !== 'plain' && (!state.tilesAvailable || !TILES[background])) background = 'plain';
    for (const layer of [state.tileLayer, state.europeLayer]) if (layer) layer.remove();
    state.tileLayer = null;
    state.europeLayer = null;
    state.hasTiles = background !== 'plain';
    document.body.classList.toggle('has-tiles', state.hasTiles);
    document.documentElement.dataset.background = background;
    ui.tileCredit.hidden = !state.hasTiles;
    if (state.hasTiles) {
      const dark = document.documentElement.dataset.theme === 'dark';
      state.europeLayer = L.tileLayer(europeURL(dark), {maxZoom: 18, zIndex: 1}).addTo(state.map);
      // Dark theme: the dark European map is used everywhere (the Austrian
      // colour and grey maps would glare); only the aerial photo is kept.
      if (!dark || background === 'aerial') {
        state.tileLayer = L.tileLayer(tileURL(background), {maxZoom: 19, bounds: TILE_BOUNDS, zIndex: 2}).addTo(state.map);
      }
    }
    drawBackground();
    updateLabels();
    syncURL();
  }

  function addTilesIfAllowed() {
    const probe = new Image();
    probe.onload = () => {
      if (!state.map) return;
      state.tilesAvailable = true;
      setTileControls();
      updateTiles();
      syncURL();
    };
    probe.onerror = () => {
      state.tilesAvailable = false;
      setRadio('bg', 'plain');
      setTileControls();
      updateTiles();
      syncURL();
    };
    probe.src = tileURL('map').replace('{z}', 7).replace('{y}', 44).replace('{x}', 69);
  }

  function flatCoordinatesToLatLngs(flat) {
    const points = [];
    for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i + 1], flat[i]]);
    return points;
  }

  function drawBackground() {
    if (!state.map || !state.backgroundLayer || !state.borders || !palette) return;
    state.backgroundLayer.clearLayers();
    // With map tiles the neighbours' borders come from the tiles themselves.
    for (const ring of state.hasTiles ? [] : state.borders.others || []) {
      const points = flatCoordinatesToLatLngs(ring);
      if (points.length < 2) continue;
      L.polyline(points, {pane: 'backgroundPane', color: palette.hex.line, weight: 0.7, opacity: 0.75, interactive: false}).addTo(state.backgroundLayer);
    }
    for (const ring of state.borders.austria || []) {
      const points = flatCoordinatesToLatLngs(ring);
      if (points.length < 3) continue;
      L.polygon(points, {
        pane: 'backgroundPane', color: palette.hex.muted, weight: 1.4,
        fillColor: palette.hex.land, fillOpacity: 1, interactive: false
      }).addTo(state.backgroundLayer);
    }
  }

  function drawRailLines() {
    if (!state.map || !state.railLayer || !state.railLines || !palette) return;
    state.railLayer.clearLayers();
    for (const line of state.railLines) {
      const points = flatCoordinatesToLatLngs(line);
      if (points.length < 2) continue;
      L.polyline(points, {
        pane: 'railPane', color: palette.hex.railLine, weight: 1, opacity: 0.9, interactive: false
      }).addTo(state.railLayer);
    }
  }

  function scheduleLabels() {
    if (!state.map) return;
    if (labelFrame !== null) cancelAnimationFrame(labelFrame);
    labelFrame = requestAnimationFrame(() => { labelFrame = null; updateLabels(); });
  }

  function updateLabels() {
    if (!state.map || !state.labelLayer || !state.stationOrder) return;
    state.labelLayer.clearLayers();
    if (state.hasTiles) return;
    const zoom = state.map.getZoom();
    let target;
    if (zoom < 7.5) target = 14;
    else if (zoom < 8.5) target = 28;
    else if (zoom < 9.5) target = 50;
    else if (zoom < 10.5) target = 90;
    else if (zoom < 11.5) target = 160;
    else target = 260;
    const size = state.map.getSize();
    const shownX = [];
    const shownY = [];
    let shown = 0;
    for (const station of state.stationOrder) {
      if (shown >= target) break;
      const point = state.map.latLngToContainerPoint([state.lat[station], state.lon[station]]);
      if (point.x < -80 || point.x > size.x + 80 || point.y < -30 || point.y > size.y + 30) continue;
      let tooClose = false;
      for (let i = 0; i < shown; i++) {
        const dx = point.x - shownX[i];
        const dy = point.y - shownY[i];
        if (dx * dx + dy * dy < 3600) { tooClose = true; break; }
      }
      if (tooClose) continue;
      const displayName = state.names[station].replace(/ (Hauptbahnhof|Hbf|Bahnhof)$/, '').replace(/\/Donau$/, '');
      const icon = L.divIcon({
        className: 'station-label', html: `<span class="station-label-text">${escapeHTML(displayName)}</span>`,
        iconSize: null, iconAnchor: [0, 0]
      });
      L.marker([state.lat[station], state.lon[station]], {
        pane: 'labelsPane', icon, interactive: false, keyboard: false
      }).addTo(state.labelLayer);
      shownX[shown] = point.x;
      shownY[shown] = point.y;
      shown++;
    }
  }

  function makeOriginMarker(lat, lon) {
    const icon = L.divIcon({className: 'origin-pin', html: '<span class="pin-shape"><svg viewBox="0 0 26 34" aria-hidden="true"><path d="M13 1.5C6.6 1.5 1.5 6.6 1.5 13c0 8.2 9.2 17.300 11.500 19.500 2.300-2.200 11.500-11.300 11.500-19.500C24.500 6.600 19.400 1.500 13 1.500z"/><circle cx="13" cy="13" r="4.200"/></svg></span>', iconSize: [26, 34], iconAnchor: [13, 33]});
    const marker = L.marker([lat, lon], {
      pane: 'pinPane', icon, draggable: true, autoPan: true, keyboard: true, title: t('startPoint')
    }).addTo(state.map);
    marker.on('dragstart', () => { hideHint(); hideTooltip(); clearPreview(); });
    marker.on('dragend', () => {
      const point = marker.getLatLng();
      const station = nearestStation(point.lat, point.lng);
      if (station >= 0) setOrigin(state.lat[station], state.lon[station], state.names[station]);
      else setOrigin(point.lat, point.lng);
    });
    return marker;
  }

  // The start is always a stop: the pin snaps to the nearest one.
  function nearestStation(lat, lon) {
    let best = -1;
    let bestDistance = Infinity;
    const cos = Math.cos(lat * Math.PI / 180);
    for (let i = 0; i < state.lat.length; i++) {
      const dy = state.lat[i] - lat;
      const dx = (state.lon[i] - lon) * cos;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) { bestDistance = distance; best = i; }
    }
    return best;
  }

  function setOrigin(lat, lon, label) {
    state.origin = {lat, lon};
    if (label !== undefined) ui.from.value = label;
    if (state.originMarker) state.originMarker.setLatLng([lat, lon]);
    else state.originMarker = makeOriginMarker(lat, lon);
    scheduleQuery();
    syncURL();
  }

  function hideSuggestions() {
    ui.suggestions.hidden = true;
    ui.from.setAttribute('aria-expanded', 'false');
    activeSuggestion = -1;
  }

  function chooseStation(station) {
    hideSuggestions();
    const lat = state.lat[station];
    const lon = state.lon[station];
    setOrigin(lat, lon, state.names[station]);
    state.map.panTo([lat, lon]);
  }

  function updateSuggestions() {
    const query = normalise(ui.from.value.trim());
    activeSuggestion = -1;
    if (!query || !state.ready) { hideSuggestions(); return; }
    const matches = [];
    for (let station = 0; station < state.normalisedNames.length; station++) {
      if (state.normalisedNames[station].includes(query)) matches.push(station);
    }
    matches.sort((a, b) => state.weight[b] - state.weight[a] || a - b);
    const suggestions = matches.slice(0, 8);
    ui.suggestions.replaceChildren();
    for (const station of suggestions) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'option');
      button.textContent = state.names[station];
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => chooseStation(station));
      item.appendChild(button);
      ui.suggestions.appendChild(item);
    }
    ui.suggestions.hidden = suggestions.length === 0;
    ui.from.setAttribute('aria-expanded', suggestions.length ? 'true' : 'false');
  }

  function markActiveSuggestion(index) {
    const buttons = ui.suggestions.querySelectorAll('button');
    if (!buttons.length) return;
    activeSuggestion = (index + buttons.length) % buttons.length;
    buttons.forEach((button, i) => button.classList.toggle('active', i === activeSuggestion));
  }

  function chooseDefaultOrigin() {
    const wanted = normalise('Wien Hauptbahnhof');
    let best = -1;
    for (let station = 0; station < state.names.length; station++) {
      if (state.normalisedNames[station] === wanted && (best < 0 || state.weight[station] > state.weight[best])) best = station;
    }
    if (best >= 0) setOrigin(state.lat[best], state.lon[best], state.names[best]);
    else setStatus(t('chooseOrigin'));
  }

  function clearJourney() {
    journeySerial++;
    latestJourneySent = 0;
    state.pendingJourney = null;
    state.queuedHover = null;
    state.pinned = false;
    state.hoverActive = false;
    state.previewKey = null;
    state.lastJourneyMessage = null;
    state.lastJourneyPending = null;
    ui.connectionCard.hidden = true;
    document.body.classList.remove('connection-open');
    if (state.journeyLayer) { state.journeyLayer.remove(); state.journeyLayer = null; }
  }

  function clearPreview() {
    state.hoverActive = false;
    if (state.pinned) return;
    state.queuedHover = null;
    if (state.pendingJourney && state.pendingJourney.preview) {
      journeySerial++;
      latestJourneySent = 0;
      state.pendingJourney = null;
    }
    state.previewKey = null;
    state.lastJourneyMessage = null;
    state.lastJourneyPending = null;
    ui.connectionCard.hidden = true;
    document.body.classList.remove('connection-open');
    if (state.journeyLayer) { state.journeyLayer.remove(); state.journeyLayer = null; }
  }

  function scheduleQuery() {
    if (!state.ready || !state.origin) return;
    clearTimeout(queryTimer);
    clearJourney();
    state.result = null;
    hideTooltip();
    updateLegend();
    const id = ++querySerial;
    setStatus(t('computing'));
    queryTimer = setTimeout(() => sendQuery(id), 150);
    syncURL();
  }

  function sendQuery(id) {
    if (id !== querySerial || !state.origin) return;
    const message = {type: 'query', id, ...querySettings()};
    state.lastQuery = message;
    latestQuerySent = id;
    worker.postMessage(message);
  }

  function mercatorY(latitude) {
    return Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360));
  }

  function inverseMercatorY(y) {
    return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
  }

  function rowAt(grid, latitude) {
    return Math.floor((grid.yNorth - mercatorY(latitude)) / grid.yStep);
  }

  // The area cells may cover: all stations (also those abroad), capped to
  // central Europe so a far outlier cannot blow the raster up.
  const GRID_CAP = [5.0, 43.0, 25.0, 53.6];
  const GRID_MAX_CELLS = 4000000;

  function gridBox() {
    if (state.gridBox) return state.gridBox;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (let station = 0; station < state.lat.length; station++) {
      const lat = state.lat[station], lon = state.lon[station];
      if (lon < GRID_CAP[0] || lon > GRID_CAP[2] || lat < GRID_CAP[1] || lat > GRID_CAP[3]) continue;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
    if (!(west < east)) [west, south, east, north] = state.meta.bbox;
    state.gridBox = [west - 0.05, south - 0.05, east + 0.05, north + 0.05];
    return state.gridBox;
  }

  // The part of the grid box that is on screen, padded by a share of the screen each way.
  function viewBox(pad) {
    const box = gridBox();
    if (!state.map) return box;
    const bounds = state.map.getBounds().pad(pad);
    const west = Math.max(box[0], bounds.getWest()), east = Math.min(box[2], bounds.getEast());
    const south = Math.max(box[1], bounds.getSouth()), north = Math.min(box[3], bounds.getNorth());
    if (!(west < east) || !(south < north)) return box;
    return [west, south, east, north];
  }

  function gridCoversView(grid) {
    const box = viewBox(0);
    return grid.west <= box[0] + 1e-9 && grid.south <= box[1] + 1e-9 && grid.east >= box[2] - 1e-9 && grid.north >= box[3] - 1e-9;
  }

  function createGrid(cellMetres) {
    const reference = state.meta.bbox;
    const centreLatitude = (reference[1] + reference[3]) * 0.5 * Math.PI / 180;
    const latStep = cellMetres / METRES_PER_DEGREE;
    const lonStep = cellMetres / (METRES_PER_DEGREE * Math.cos(centreLatitude));
    // Rows are equal steps in Web-Mercator y, not in latitude: the overlay
    // image is stretched linearly on the (Mercator) map, so equal-latitude
    // rows would be drawn up to ~2 km away from where they were computed.
    const yStep = lonStep * Math.PI / 180;
    const cellsIn = box => Math.ceil((box[2] - box[0]) / lonStep) * Math.ceil((mercatorY(box[3]) - mercatorY(box[1])) / yStep);
    // Whole area if it is small enough, else only what is on screen (plus a margin).
    let bbox = gridBox();
    for (const pad of [1, 0.5, 0.1]) {
      if (cellsIn(bbox) <= GRID_MAX_CELLS) break;
      bbox = viewBox(pad);
    }
    // Cell edges sit on multiples of the step, so cells do not shift when the grid is rebuilt after panning.
    const west = Math.floor(bbox[0] / lonStep) * lonStep;
    const ySouth = Math.floor(mercatorY(bbox[1]) / yStep) * yStep;
    const south = inverseMercatorY(ySouth);
    const rows = Math.max(1, Math.ceil((mercatorY(bbox[3]) - ySouth) / yStep));
    const yNorth = ySouth + rows * yStep;
    const cols = Math.max(1, Math.ceil((bbox[2] - west) / lonStep));
    const north = inverseMercatorY(yNorth);
    const east = west + cols * lonStep;
    const size = rows * cols;
    const rowLat = new Float64Array(rows);
    const rowCos = new Float64Array(rows);
    for (let row = 0; row < rows; row++) {
      const latitude = inverseMercatorY(yNorth - (row + 0.5) * yStep);
      rowLat[row] = latitude;
      rowCos[row] = Math.cos(latitude * Math.PI / 180);
    }
    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    const context = canvas.getContext('2d', {alpha: true});
    if (!context) throw new Error('Canvas is unavailable.');
    const cellTime = new Uint16Array(size);
    const cellTime2 = new Uint16Array(size);
    const cellRides = new Uint8Array(size);
    const bestStation = new Int32Array(size);
    cellTime.fill(UNREACHABLE);
    cellTime2.fill(UNREACHABLE);
    cellRides.fill(255);
    bestStation.fill(-1);
    return {
      cellMetres, west, south, north, east, rows, cols, latStep, lonStep, yStep, yNorth,
      bounds: [[south, west], [north, east]], canvas, context, image: context.createImageData(cols, rows),
      cellTime, cellTime2, cellRides, bestStation, rowLat, rowCos, hasCompare: false, dotCanvas: null
    };
  }

  function updateCell(grid, index, time, rides, station, compare = false) {
    const times = compare ? grid.cellTime2 : grid.cellTime;
    if (time < times[index] || (!compare && time === times[index] && rides < grid.cellRides[index])) {
      times[index] = time;
      if (!compare) {
        grid.cellRides[index] = rides;
        grid.bestStation[index] = station;
      }
    }
  }

  function stampStationCell(grid, latitude, longitude, time, rides, station, compare = false) {
    if (station < 0) return;
    const row = rowAt(grid, latitude);
    const col = Math.floor((longitude - grid.west) / grid.lonStep);
    if (row < 0 || row >= grid.rows || col < 0 || col >= grid.cols) return;
    updateCell(grid, row * grid.cols + col, time, rides, station, compare);
  }

  // The nested stamping loops use only numbers and typed arrays.
  function stampDisc(grid, latitude, longitude, baseTime, rides, radius, station, compare = false) {
    stampStationCell(grid, latitude, longitude, baseTime, rides, station, compare);
    if (radius <= 0) return;
    const latRadius = radius / METRES_PER_DEGREE;
    const centreCos = Math.max(0.01, Math.cos(latitude * Math.PI / 180));
    const lonRadius = radius / (METRES_PER_DEGREE * centreCos);
    let firstRow = rowAt(grid, latitude + latRadius);
    let lastRow = rowAt(grid, latitude - latRadius);
    let firstCol = Math.floor((longitude - lonRadius - grid.west) / grid.lonStep);
    let lastCol = Math.floor((longitude + lonRadius - grid.west) / grid.lonStep);
    if (lastRow < 0 || firstRow >= grid.rows || lastCol < 0 || firstCol >= grid.cols) return;
    firstRow = Math.max(0, firstRow);
    lastRow = Math.min(grid.rows - 1, lastRow);
    firstCol = Math.max(0, firstCol);
    lastCol = Math.min(grid.cols - 1, lastCol);
    const radiusSquared = radius * radius;
    for (let row = firstRow; row <= lastRow; row++) {
      const dy = (latitude - grid.rowLat[row]) * METRES_PER_DEGREE;
      const dySquared = dy * dy;
      if (dySquared > radiusSquared) continue;
      const cos = grid.rowCos[row];
      const offset = row * grid.cols;
      for (let col = firstCol; col <= lastCol; col++) {
        const cellLongitude = grid.west + (col + 0.5) * grid.lonStep;
        const dx = (longitude - cellLongitude) * METRES_PER_DEGREE * cos;
        const distanceSquared = dx * dx + dySquared;
        if (distanceSquared > radiusSquared) continue;
        const distance = Math.sqrt(distanceSquared);
        const time = baseTime; // cells only show the stop's time: no walking is added
        updateCell(grid, offset + col, time, rides, station, compare);
      }
    }
  }

  function setPixel(pixels, pixel, colour, offset = 0) {
    pixels[pixel] = colour[offset];
    pixels[pixel + 1] = colour[offset + 1];
    pixels[pixel + 2] = colour[offset + 2];
  }

  function colourCells(grid, maxDuration, colourByRides, useDiff) {
    const pixels = grid.image.data;
    const times = grid.cellTime;
    const times2 = grid.cellTime2;
    const rides = grid.cellRides;
    const rampStops = palette.duration.length / 3;
    for (let index = 0; index < times.length; index++) {
      const pixel = index * 4;
      const time = times[index];
      const time2 = times2[index];
      if (useDiff) {
        if (time === UNREACHABLE && time2 === UNREACHABLE) { pixels[pixel + 3] = 0; continue; }
        pixels[pixel + 3] = 255;
        if (time2 === UNREACHABLE) { setPixel(pixels, pixel, palette.diffActiveOnly); continue; }
        if (time === UNREACHABLE) { setPixel(pixels, pixel, palette.diffCompareOnly); continue; }
        const difference = time2 - time;
        if (difference === 0) { setPixel(pixels, pixel, palette.diffNeutral); continue; }
        const faster = difference < 0;
        const magnitude = Math.min(360, Math.abs(difference));
        const bucket = Math.min(2, Math.floor((magnitude - 1) / 120));
        setPixel(pixels, pixel, faster ? palette.diffFaster : palette.diffSlower, bucket * 3);
        continue;
      }
      if (time === UNREACHABLE) { pixels[pixel + 3] = 0; continue; }
      pixels[pixel + 3] = 255;
      if (colourByRides) {
        const count = rides[index];
        const bucket = count === 0 || count === 255 ? 0 : Math.max(1, Math.min(5, count));
        setPixel(pixels, pixel, palette.rides, bucket * 3);
      } else {
        const position = Math.min(1, time / maxDuration) * (rampStops - 1);
        const lower = Math.floor(position);
        const upper = Math.min(rampStops - 1, lower + 1);
        const fraction = position - lower;
        const a = lower * 3;
        const b = upper * 3;
        pixels[pixel] = palette.duration[a] + (palette.duration[b] - palette.duration[a]) * fraction;
        pixels[pixel + 1] = palette.duration[a + 1] + (palette.duration[b + 1] - palette.duration[a + 1]) * fraction;
        pixels[pixel + 2] = palette.duration[a + 2] + (palette.duration[b + 2] - palette.duration[a + 2]) * fraction;
      }
    }
  }

  function paintGrid() {
    if (!state.grid || !state.result || !state.lastQuery || !state.map || !palette) return;
    const grid = state.grid;
    const useDiff = Boolean(grid.hasCompare && state.result.dur2 !== null && ui.diffEnabled.checked);
    colourCells(grid, state.lastQuery.maxDuration, ui.colour.value === 'rides', useDiff);
    grid.context.putImageData(grid.image, 0, 0);
    let canvas = grid.canvas;
    let dots = radioValue('viz') === 'dots' && grid.cols * 8 <= 4096 && grid.rows * 8 <= 4096;
    if (dots) {
      if (!grid.dotCanvas) {
        grid.dotCanvas = document.createElement('canvas');
        grid.dotCanvas.width = grid.cols * 8;
        grid.dotCanvas.height = grid.rows * 8;
      }
      const context = grid.dotCanvas.getContext('2d', {alpha: true});
      if (context) {
        context.clearRect(0, 0, grid.dotCanvas.width, grid.dotCanvas.height);
        const pixels = grid.image.data;
        for (let row = 0; row < grid.rows; row++) {
          for (let col = 0; col < grid.cols; col++) {
            const pixel = (row * grid.cols + col) * 4;
            if (!pixels[pixel + 3]) continue;
            context.fillStyle = `rgb(${pixels[pixel]} ${pixels[pixel + 1]} ${pixels[pixel + 2]})`;
            context.beginPath();
            context.arc(col * 8 + 4, row * 8 + 4, 3.6, 0, Math.PI * 2);
            context.fill();
          }
        }
        canvas = grid.dotCanvas;
      } else dots = false;
    }
    const url = canvas.toDataURL('image/png');
    if (state.overlay) state.overlay.remove();
    state.overlay = L.imageOverlay(url, grid.bounds, {
      pane: 'isochronePane', className: `isochrone-overlay${dots ? ' dots-overlay' : ''}`,
      interactive: false, alt: t('mapLabel'), opacity: 0.8
    }).addTo(state.map);
    updateLegend();
    hideTooltip();
  }

  function renderResult(result) {
    if (!state.lastQuery || !state.origin) return;
    const cellMetres = effectiveCellMetres();
    const newGrid = !state.grid || state.grid.cellMetres !== cellMetres || !gridCoversView(state.grid);
    if (newGrid) state.grid = createGrid(cellMetres);
    state.cellMetres = cellMetres;
    const grid = state.grid;
    grid.cellTime.fill(UNREACHABLE);
    grid.cellTime2.fill(UNREACHABLE);
    grid.cellRides.fill(255);
    grid.bestStation.fill(-1);
    grid.hasCompare = result.dur2 !== null && result.dur2 !== undefined;
    const maxDuration = state.lastQuery.maxDuration;
    // A stop colours its own cell and the directly adjacent ones (so thin lines stay visible).
    const nominalRadius = 0.75 * cellMetres;
    for (let station = 0; station < result.dur.length; station++) {
      const stationDuration = result.dur[station];
      if (stationDuration !== UNREACHABLE) {
        const remaining = Math.max(0, maxDuration - stationDuration);
        const remainingMetres = remaining * TU_SECONDS * WALK_SPEED / WALK_DETOUR;
        const radius = nominalRadius;
        stampDisc(grid, state.lat[station], state.lon[station], stationDuration, result.rides[station], radius, station);
      }
      if (grid.hasCompare) {
        const compareDuration = result.dur2[station];
        if (compareDuration === UNREACHABLE) continue;
        const remaining = Math.max(0, maxDuration - compareDuration);
        const remainingMetres = remaining * TU_SECONDS * WALK_SPEED / WALK_DETOUR;
        const radius = nominalRadius;
        stampDisc(grid, state.lat[station], state.lon[station], compareDuration, 0, radius, -1, true);
      }
    }
    paintGrid();
  }

  function handleZoom() {
    scheduleLabels();
    const cellMetres = effectiveCellMetres();
    if (cellMetres === state.cellMetres) return;
    state.cellMetres = cellMetres;
    syncURL();
    if (state.result && state.lastQuery && state.result.id === latestQuerySent) renderResult(state.result);
    else if (state.grid && state.grid.cellMetres !== cellMetres) {
      state.grid = null;
      if (state.overlay) { state.overlay.remove(); state.overlay = null; }
    }
  }

  function cellIndexAt(lat, lon) {
    const grid = state.grid;
    if (!state.result || !grid || lat < grid.south || lat >= grid.north || lon < grid.west || lon >= grid.east) return -1;
    const row = rowAt(grid, lat);
    const col = Math.floor((lon - grid.west) / grid.lonStep);
    if (row < 0 || row >= grid.rows || col < 0 || col >= grid.cols) return -1;
    return row * grid.cols + col;
  }

  function hideTooltip() {
    ui.tooltip.hidden = true;
  }

  function showTooltip(event, index) {
    const time = state.grid.cellTime[index];
    if (time === UNREACHABLE) {
      ui.tooltip.textContent = t('compareReachableOnly', {time: formatTU(state.grid.cellTime2[index])});
    } else {
      const vehicles = state.grid.cellRides[index];
      const rideText = vehicles === 0 ? t('walkingOnly') : vehicles === 255 ? t('vehiclesUnknown') :
        t(vehicles === 1 ? 'vehicles' : 'vehiclesPlural', {count: vehicles});
      ui.tooltip.textContent = `${formatTU(time)}, ${rideText}`;
    }
    ui.tooltip.style.left = `${event.containerPoint.x + 14}px`;
    ui.tooltip.style.top = `${event.containerPoint.y + 14}px`;
    ui.tooltip.hidden = false;
  }

  function handleMapMouseMove(event) {
    if (event.originalEvent && event.originalEvent.buttons) { hideTooltip(); clearPreview(); return; }
    const index = cellIndexAt(event.latlng.lat, event.latlng.lng);
    if (index < 0 || (state.grid.cellTime[index] === UNREACHABLE && state.grid.cellTime2[index] === UNREACHABLE)) {
      hideTooltip();
      clearPreview();
      return;
    }
    showTooltip(event, index);
    if (state.grid.cellTime[index] === UNREACHABLE || state.grid.bestStation[index] < 0) {
      clearPreview();
      return;
    }
    state.hoverActive = true;
    requestHover(state.grid.bestStation[index], event.latlng.lat, event.latlng.lng);
  }

  function handleMapMouseOut() {
    hideTooltip();
    clearPreview();
  }

  function openConnectionCard(title, preview = false) {
    if (window.innerWidth <= 700) setOptionsOpen(false);
    ui.connectionTitle.textContent = title;
    ui.connectionBody.replaceChildren();
    ui.connectionCard.hidden = false;
    ui.connectionCard.dataset.state = preview ? 'preview' : 'pinned';
    ui.connectionState.hidden = !preview;
    ui.connectionState.textContent = t('preview');
    document.body.classList.add('connection-open');
    hideTooltip();
  }

  function showNotReachable(preview = false) {
    openConnectionCard(t('notReachable', {duration: formatMinutes(Number(ui.maxDuration.value))}), preview);
    const note = document.createElement('p');
    note.className = 'connection-note';
    note.textContent = t('notReachableNote');
    ui.connectionBody.appendChild(note);
  }

  function showWalkingOnly(time) {
    openConnectionCard(t('walkingOnlyTitle', {time: formatTU(time)}));
    const note = document.createElement('p');
    note.className = 'connection-note';
    note.textContent = t('walkingOnlyNote');
    ui.connectionBody.appendChild(note);
  }

  function countStationsInCell(index) {
    if (!state.grid || !state.result) return 1;
    const row = Math.floor(index / state.grid.cols);
    const col = index % state.grid.cols;
    let count = 0;
    for (let station = 0; station < state.result.dur.length; station++) {
      if (state.result.dur[station] === UNREACHABLE) continue;
      if (rowAt(state.grid, state.lat[station]) !== row) continue;
      const stationCol = Math.floor((state.lon[station] - state.grid.west) / state.grid.lonStep);
      if (stationCol === col) count++;
    }
    return Math.max(1, count);
  }

  // A click or tap that misses a coloured square by a little still counts:
  // take the closest reachable square within about 22 screen pixels.
  function nearestReachableCell(lat, lon) {
    const index = cellIndexAt(lat, lon);
    const grid = state.grid;
    if (index < 0 || grid.cellTime[index] !== UNREACHABLE) return index;
    const a = state.map.latLngToContainerPoint([lat, lon]);
    const b = state.map.latLngToContainerPoint([lat, lon + grid.lonStep]);
    const cellPixels = Math.max(0.5, Math.abs(b.x - a.x));
    const reach = Math.min(12, Math.ceil(22 / cellPixels));
    const row = Math.floor(index / grid.cols);
    const col = index - row * grid.cols;
    let best = index;
    let bestDistance = Infinity;
    for (let dr = -reach; dr <= reach; dr++) {
      const r = row + dr;
      if (r < 0 || r >= grid.rows) continue;
      for (let dc = -reach; dc <= reach; dc++) {
        const c = col + dc;
        if (c < 0 || c >= grid.cols) continue;
        const distance = dr * dr + dc * dc;
        if (distance >= bestDistance || distance > reach * reach) continue;
        if (grid.cellTime[r * grid.cols + c] === UNREACHABLE) continue;
        best = r * grid.cols + c;
        bestDistance = distance;
      }
    }
    return best;
  }

  function handleMapClick(event) {
    hideHint();
    // Clicking inspects a connection only; it must never move the origin pin.
    if (!state.ready || !state.result || !state.lastQuery) return;
    const index = nearestReachableCell(event.latlng.lat, event.latlng.lng);
    clearJourney();
    state.pinned = true;
    if (index < 0 || state.grid.cellTime[index] === UNREACHABLE) { showNotReachable(); return; }
    const target = state.grid.bestStation[index];
    if (target < 0) { showWalkingOnly(state.grid.cellTime[index]); return; }
    // Route to the centre of the clicked square: that is the point its colour
    // (and the duration limit) refers to, so card and map always agree.
    const grid = state.grid;
    const row = Math.floor(index / grid.cols);
    const col = index - row * grid.cols;
    // A station inside the square gives the square its own time: end there.
    if (rowAt(grid, state.lat[target]) === row &&
        Math.floor((state.lon[target] - grid.west) / grid.lonStep) === col) {
      requestJourney(target, state.lat[target], state.lon[target]);
      return;
    }
    requestJourney(target, grid.rowLat[row], grid.west + (col + 0.5) * grid.lonStep);
  }

  function makeJourneyDescriptor(target, lat, lon, preview) {
    const index = cellIndexAt(lat, lon);
    return {
      target, lat, lon, preview, queryId: state.lastQuery.id,
      cellTime: index >= 0 ? state.grid.cellTime[index] : state.result.dur[target],
      stationCount: index >= 0 ? countStationsInCell(index) : 1,
      key: `${state.lastQuery.id}:${target}:${lat.toFixed(5)}:${lon.toFixed(5)}`
    };
  }

  function sendJourney(descriptor) {
    const query = state.lastQuery;
    if (!query || !state.result || state.result.id !== latestQuerySent || descriptor.queryId !== query.id) return;
    const departure = state.result.dep[descriptor.target];
    if (departure === UNREACHABLE) { if (!descriptor.preview) showNotReachable(); return; }
    const id = ++journeySerial;
    descriptor.id = id;
    latestJourneySent = id;
    state.pendingJourney = descriptor;
    if (descriptor.preview) state.previewKey = descriptor.key;
    if (state.journeyLayer) { state.journeyLayer.remove(); state.journeyLayer = null; }
    openConnectionCard(t('findingConnection'), descriptor.preview);
    worker.postMessage({
      type: 'journey', id, day: query.day, lat: query.lat, lon: query.lon, depart: departure,
      maxDuration: query.maxDuration, maxRides: query.maxRides, modes: query.modes, target: descriptor.target
    });
  }

  function requestJourney(target, lat, lon) {
    if (!state.lastQuery || !state.result) return;
    state.pinned = true;
    sendJourney(makeJourneyDescriptor(target, lat, lon, false));
  }

  function requestHover(target, lat, lon) {
    if (state.pinned || !state.hoverActive || !state.lastQuery || !state.result) return;
    const descriptor = makeJourneyDescriptor(target, lat, lon, true);
    if (state.previewKey === descriptor.key && !ui.connectionCard.hidden) return;
    // There is at most one hover journey in flight. Keep only the latest target.
    if (state.pendingJourney) { state.queuedHover = descriptor; return; }
    sendJourney(descriptor);
  }

  function flushHoverQueue() {
    const descriptor = state.queuedHover;
    state.queuedHover = null;
    if (!descriptor || state.pinned || !state.hoverActive || descriptor.key === state.previewKey) return;
    sendJourney(descriptor);
  }

  function addFinalWalk(legs, pending) {
    return legs; // no walking beyond the last stop

    if (!legs.length) return legs;
    const target = pending.target;
    const stationLat = state.lat[target];
    const stationLon = state.lon[target];
    const metres = distanceMetres(pending.lat, pending.lon, stationLat, stationLon);
    if (metres * WALK_DETOUR / WALK_SPEED < 60) return legs;
    const previous = legs[legs.length - 1];
    const duration = walkTU(metres);
    return legs.concat([{
      type: 'walk', fromName: previous.toName, toName: t('destination'),
      dep: previous.arr, arr: previous.arr + duration, line: '', mode: -1,
      fromPlatform: '', toPlatform: '', nStops: 0,
      path: [[stationLat, stationLon], [pending.lat, pending.lon]]
    }]);
  }

  function appendPlatform(row, platform) {
    if (!platform) return;
    const chip = document.createElement('span');
    chip.className = 'platform-chip';
    chip.textContent = t('platform', {platform});
    row.querySelector('.timeline-stop').appendChild(chip);
  }

  function appendTimeline(body, legs) {
    const timeline = document.createElement('ol');
    timeline.className = 'journey-timeline';
    let previous = null;
    for (const leg of legs) {
      const row = document.createElement('li');
      row.className = 'timeline-row';
      const time = document.createElement('span');
      time.className = 'timeline-time';
      // At a change show both the arrival and the onward departure.
      time.textContent = previous && formatClock(previous.arr) !== formatClock(leg.dep)
        ? `${formatClock(previous.arr)}\n${formatClock(leg.dep)}` : formatClock(leg.dep);
      previous = leg;
      const dot = document.createElement('span');
      dot.className = 'timeline-dot';
      const stop = document.createElement('span');
      stop.className = 'timeline-stop';
      stop.textContent = leg.fromName;
      row.append(time, dot, stop);
      appendPlatform(row, leg.fromPlatform);
      const detail = document.createElement('div');
      detail.className = 'leg-detail';
      if (leg.type === 'ride') {
        const badge = document.createElement('span');
        const modeKey = MODE_KEYS[leg.mode] || 'other';
        badge.className = 'line-badge';
        badge.style.background = palette.hex[modeKey];
        badge.style.color = palette.hex['accent-ink'];
        badge.textContent = leg.line || t(`mode${modeKey[0].toUpperCase()}${modeKey.slice(1)}`);
        detail.appendChild(badge);
        detail.appendChild(document.createTextNode(t('rideLeg', {
          duration: formatTU(leg.arr - leg.dep),
          stops: `${leg.nStops} ${t(leg.nStops === 1 ? 'stop' : 'stops')}`
        })));
      } else detail.textContent = t('walkLeg', {duration: formatTU(leg.arr - leg.dep)});
      row.appendChild(detail);
      timeline.appendChild(row);
    }
    if (legs.length) {
      const last = legs[legs.length - 1];
      const row = document.createElement('li');
      row.className = 'timeline-row';
      const time = document.createElement('span');
      time.className = 'timeline-time';
      time.textContent = formatClock(last.arr);
      const dot = document.createElement('span');
      dot.className = 'timeline-dot';
      const stop = document.createElement('span');
      stop.className = 'timeline-stop';
      stop.textContent = last.toName;
      row.append(time, dot, stop);
      appendPlatform(row, last.toPlatform);
      timeline.appendChild(row);
    }
    body.appendChild(timeline);
  }

  function scottyURL(legs) {
    const firstRide = legs.find(leg => leg.type === 'ride');
    const rides = legs.filter(leg => leg.type === 'ride');
    if (!firstRide || !state.lastQuery) return null;
    const lastRide = rides[rides.length - 1];
    const iso = addDays(state.meta.date_start, state.lastQuery.day);
    const [year, month, day] = iso.split('-');
    const date = `${day}.${month}.${year}`;
    const when = `&date=${encodeURIComponent(date)}&time=${formatClock(firstRide.dep - 12)}&timeSel=depart`;
    // Phones: the OeBB Scotty app takes over every fahrplan.oebb.at link and
    // opens without the trip, so link to the national planner VAO instead.
    // VAO needs plain names; with coordinates it returned a later train.
    if (isPhone()) {
      return {
        label: t('openVao'),
        url: 'https://routenplaner.verkehrsauskunft.at/webapp/?start=1' +
          `&S=${encodeURIComponent(firstRide.fromName)}&Z=${encodeURIComponent(lastRide.toName)}` + when
      };
    }
    // Scotty: name plus coordinates. By name alone it picks the wrong stop
    // for some stations ("Wien Hauptbahnhof" became "Meidling (Wien)").
    const place = (name, point) => point
      ? encodeURIComponent(`A=1@O=${name}@X=${Math.round(point[1] * 1e6)}@Y=${Math.round(point[0] * 1e6)}@`)
      : null;
    const fromPath = firstRide.path || [];
    const toPath = lastRide.path || [];
    const fromId = place(firstRide.fromName, fromPath[0]);
    const toId = place(lastRide.toName, toPath[toPath.length - 1]);
    return {
      label: t('openScotty'),
      url: 'https://fahrplan.oebb.at/webapp/?start=1' +
        (fromId ? `&SID=${fromId}` : `&S=${encodeURIComponent(firstRide.fromName)}`) +
        (toId ? `&ZID=${toId}` : `&Z=${encodeURIComponent(lastRide.toName)}`) + when
    };
  }

  function isPhone() {
    const data = navigator.userAgentData;
    if (data && data.mobile) return true;
    // Tablets count too: the app can be installed there. iPadOS reports a Mac.
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  }

  function drawJourney(legs, pending) {
    if (state.journeyLayer) state.journeyLayer.remove();
    state.journeyLayer = L.layerGroup().addTo(state.map);
    for (const leg of legs) {
      if (!leg.path || leg.path.length < 2) continue;
      if (leg.type === 'ride') {
        L.polyline(leg.path, {pane: 'journeyPane', color: palette.hex.panel, weight: 8, opacity: 1, interactive: false}).addTo(state.journeyLayer);
        L.polyline(leg.path, {
          pane: 'journeyPane', color: palette.hex[MODE_KEYS[leg.mode]] || palette.hex.other,
          weight: 4, opacity: 1, interactive: false
        }).addTo(state.journeyLayer);
      } else {
        L.polyline(leg.path, {
          pane: 'journeyPane', color: palette.hex.walk, weight: 3, opacity: 1, dashArray: '5 6', interactive: false
        }).addTo(state.journeyLayer);
      }
    }
    for (let i = 1; i < legs.length; i++) {
      const leg = legs[i];
      if (!leg.path || !leg.path.length || leg.fromName === 'Start') continue;
      L.circleMarker(leg.path[0], {
        pane: 'journeyPane', radius: 4, color: palette.hex.ink,
        weight: 2, fillColor: palette.hex.panel, fillOpacity: 1, interactive: false
      }).addTo(state.journeyLayer);
    }
    const icon = L.divIcon({className: 'journey-destination', html: '<span class="destination-dot"></span>', iconSize: [14, 14], iconAnchor: [7, 7]});
    L.marker([pending.lat, pending.lon], {pane: 'journeyPane', icon, interactive: false, keyboard: false}).addTo(state.journeyLayer);
  }

  function showJourney(message, pending) {
    if (!message.ok) {
      openConnectionCard(t('noConnection'), pending.preview);
      const note = document.createElement('p');
      note.className = 'connection-note';
      note.textContent = t('noConnectionNote');
      ui.connectionBody.appendChild(note);
      return;
    }
    const legs = addFinalWalk(message.legs, pending);
    const arrival = legs.length ? legs[legs.length - 1].arr : message.arrival;
    const changes = Math.max(0, legs.filter(leg => leg.type === 'ride').length - 1);
    openConnectionCard(t('stopsReachable', {
      count: Math.max(1, pending.stationCount), noun: t(pending.stationCount === 1 ? 'stop' : 'stops'),
      time: formatTU(pending.cellTime)
    }), pending.preview);
    const summary = document.createElement('p');
    summary.className = 'connection-summary';
    summary.textContent = t('journeySummary', {
      depart: formatClock(message.depart), arrival: formatClock(arrival),
      changes: t(changes === 1 ? 'changes' : 'changesPlural', {count: changes})
    });
    ui.connectionBody.appendChild(summary);
    appendTimeline(ui.connectionBody, legs);
    const planner = scottyURL(legs);
    if (planner) {
      const link = document.createElement('a');
      link.className = 'scotty-link';
      link.href = planner.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = planner.label;
      ui.connectionBody.appendChild(link);
    }
    drawJourney(legs, pending);
    if (!pending.preview) revealJourney(legs, pending);
  }

  // The cards float over the map: if part of the route sits under them (or
  // off screen), move the map so the whole connection is in the free area.
  function revealJourney(legs, pending) {
    const points = [[pending.lat, pending.lon]];
    for (const leg of legs) for (const point of leg.path || []) points.push(point);
    const bounds = L.latLngBounds(points);
    const size = state.map.getSize();
    const phone = size.x <= 700;
    const topLeft = L.point(phone ? 12 : 374, phone ? 70 : 84);
    const drawerWidth = document.body.classList.contains('options-open') ? 354 : 12;
    const bottomRight = L.point(phone ? 12 : drawerWidth, phone ? Math.round(size.y * 0.6) : 150);
    const a = state.map.latLngToContainerPoint(bounds.getNorthWest());
    const b = state.map.latLngToContainerPoint(bounds.getSouthEast());
    const visible = a.x >= topLeft.x && a.y >= topLeft.y && b.x <= size.x - bottomRight.x && b.y <= size.y - bottomRight.y;
    if (visible) return;
    state.map.fitBounds(bounds, {
      paddingTopLeft: topLeft, paddingBottomRight: bottomRight, maxZoom: Math.max(state.map.getZoom(), 11)
    });
  }

  function handleReady(message) {
    state.meta = message.meta;
    state.lat = message.lat;
    state.lon = message.lon;
    state.weight = message.weight;
    state.names = message.names;
    state.normalisedNames = state.names.map(normalise);
    state.stationOrder = Array.from({length: state.weight.length}, (_, index) => index);
    const rank = Float64Array.from(state.stationOrder, station => {
      const name = state.names[station];
      const boost = /Hauptbahnhof|Hbf/.test(name) ? 20 : /Bahnhof|Bf/.test(name) ? 3 : 0.2;
      return state.weight[station] * boost;
    });
    state.stationOrder.sort((a, b) => rank[b] - rank[a] || a - b);
    const minimum = state.meta.date_start;
    const maximum = addDays(minimum, state.meta.n_days - 1);
    const today = todayISO();
    state.defaultDate = clampDate(parseISODate(today) >= parseISODate(minimum) && parseISODate(today) <= parseISODate(maximum) ?
      today : (state.meta.reference_date || minimum));
    const requestedDate = params.get('date');
    ui.date.min = minimum;
    ui.date.max = maximum;
    ui.date.value = requestedDate && parseISODate(requestedDate) !== null ? clampDate(requestedDate) : state.defaultDate;
    let comparison = addDays(ui.date.value, 7);
    if (parseISODate(comparison) > parseISODate(maximum)) comparison = addDays(ui.date.value, -7);
    ui.compareDate.min = minimum;
    ui.compareDate.max = maximum;
    ui.compareDate.value = params.get('diff') && parseISODate(params.get('diff')) !== null ?
      clampDate(params.get('diff')) : clampDate(comparison);
    ui.diffEnabled.checked = Boolean(params.get('diff'));
    ui.diffActiveDate.value = ui.date.value;
    ui.diffActiveDate.textContent = formatDate(ui.date.value);
    ui.timetableDates.textContent = t('timetableRange', {start: formatDate(minimum), end: formatDate(maximum)});
    ui.loading.hidden = true;
    state.ready = true;
    setStatus('');
    initialiseMap();
    const initialLat = Number(params.get('lat'));
    const initialLon = Number(params.get('lon'));
    if (params.has('lat') && params.has('lon') && Number.isFinite(initialLat) && Number.isFinite(initialLon)) {
      setOrigin(initialLat, initialLon);
    } else chooseDefaultOrigin();
    updateLegend();
    updateDurationLabels();
    syncURL();
  }

  function updateResultStatus(message) {
    let reached = 0;
    for (let i = 0; i < message.dur.length; i++) if (message.dur[i] !== UNREACHABLE) reached++;
    const elapsed = message.ms < 1000 ? `${Math.round(message.ms)} ms` : `${(message.ms / 1000).toFixed(1)} s`;
    state.resultStats = {reached, ms: message.ms};
    setStatus(t('resultStatus', {elapsed, count: reached.toLocaleString(language === 'de' ? 'de-AT' : 'en-GB')}));
  }

  function handleJourneyReply(message) {
    if (message.id !== journeySerial || message.id !== latestJourneySent || !state.pendingJourney) return;
    const pending = state.pendingJourney;
    state.pendingJourney = null;
    latestJourneySent = 0;
    if (!pending.preview || (!state.pinned && state.hoverActive)) {
      state.lastJourneyMessage = message;
      state.lastJourneyPending = pending;
      showJourney(message, pending);
    }
    if (pending.preview) flushHoverQueue();
  }

  worker.onmessage = event => {
    const message = event.data;
    if (message.type === 'progress') {
      ui.loadingProgress.max = message.total;
      ui.loadingProgress.value = message.loaded;
      ui.loadingText.textContent = t('loadingFiles', {loaded: message.loaded, total: message.total});
    } else if (message.type === 'ready') {
      handleReady(message);
    } else if (message.type === 'result') {
      if (message.id !== querySerial || message.id !== latestQuerySent) return;
      state.result = message;
      renderResult(message);
      updateResultStatus(message);
    } else if (message.type === 'journey') {
      handleJourneyReply(message);
    } else if (message.type === 'error') {
      if (message.id === undefined) setStatus(t('error', {message: message.message}), true);
      else if (message.id === querySerial && message.id === latestQuerySent) setStatus(t('error', {message: message.message}), true);
      else if (message.id === journeySerial && message.id === latestJourneySent && state.pendingJourney) {
        const pending = state.pendingJourney;
        state.pendingJourney = null;
        latestJourneySent = 0;
        openConnectionCard(t('connectionError'), pending.preview);
        ui.connectionBody.textContent = message.message;
        if (pending.preview) flushHoverQueue();
      }
    }
  };

  worker.onerror = event => setStatus(t('workerError', {message: event.message || t('unknownError')}), true);
  worker.onmessageerror = () => setStatus(t('responseError'), true);

  function loadOptionalBackground() {
    fetch('data/borders.json').then(response => {
      if (!response.ok) throw new Error('Optional borders unavailable.');
      return response.json();
    }).then(borders => { state.borders = borders; drawBackground(); }).catch(() => {});
    fetch('data/lines.json').then(response => {
      if (!response.ok) throw new Error('Optional rail lines unavailable.');
      return response.json();
    }).then(lines => { state.railLines = lines.rail || []; drawRailLines(); }).catch(() => {});
  }

  function changeTravelSettings() {
    updateTimeline();
    updateFilterIndicators();
    ui.diffActiveDate.value = ui.date.value;
    ui.diffActiveDate.textContent = formatDate(ui.date.value);
    scheduleQuery();
    syncURL();
  }

  function locateOrigin() {
    if (!state.ready || !state.map) { setStatus(t('loading')); return; }
    if (!navigator.geolocation) { setStatus(t('locationUnsupported'), true); return; }
    setStatus(t('locating'));
    try {
      navigator.geolocation.getCurrentPosition(position => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        setOrigin(lat, lon);
        state.map.panTo([lat, lon]);
        setStatus('');
      }, () => setStatus(t('locationError'), true), {enableHighAccuracy: true, timeout: 10000, maximumAge: 60000});
    } catch (_) { setStatus(t('locationError'), true); }
  }

  function departureFromTimeline(minutes) {
    const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
    ui.depart.value = `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
  }

  function updateTimelineAfterDrag() {
    updateTimeline();
    syncURL();
  }

  function timelinePointerDown(event) {
    if (radioValue('optimize') === 'arrival' || event.button > 0) return;
    const kind = event.target === ui.timeRight ? 'right' : event.target === ui.timeLeft ? 'left' : 'band';
    timelineDrag = {
      pointerId: event.pointerId, kind, startX: event.clientX,
      departure: timelineDeparture(), window: clamp(Number(ui.window.value) || 0, 0, 240)
    };
    ui.timeTrack.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function timelinePointerMove(event) {
    if (!timelineDrag || timelineDrag.pointerId !== event.pointerId) return;
    const width = Math.max(1, ui.timeTrack.getBoundingClientRect().width);
    const delta = (event.clientX - timelineDrag.startX) / width * 1440;
    if (timelineDrag.kind === 'right') {
      ui.window.value = String(clamp(Math.round((timelineDrag.window + delta) / 15) * 15, 0, 240));
    } else {
      const departure = clamp(Math.round((timelineDrag.departure + delta) / 5) * 5, 240, 1680);
      departureFromTimeline(departure);
    }
    updateTimelineAfterDrag();
    event.preventDefault();
  }

  function timelinePointerUp(event) {
    if (!timelineDrag || timelineDrag.pointerId !== event.pointerId) return;
    timelineDrag = null;
    scheduleQuery();
    event.preventDefault();
  }

  function openIntro() {
    try { if (!ui.intro.open) ui.intro.showModal(); } catch (_) { ui.intro.setAttribute('open', ''); }
  }

  function closeIntro() {
    storageSet('isochrone-intro-seen', '1');
    try { ui.intro.close(); } catch (_) { ui.intro.removeAttribute('open'); }
  }

  ui.from.addEventListener('input', updateSuggestions);
  ui.from.addEventListener('blur', () => setTimeout(hideSuggestions, 100));
  ui.from.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (ui.suggestions.hidden) updateSuggestions();
      markActiveSuggestion(activeSuggestion + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && !ui.suggestions.hidden) {
      event.preventDefault();
      const buttons = ui.suggestions.querySelectorAll('button');
      const button = buttons[activeSuggestion >= 0 ? activeSuggestion : 0];
      if (button) button.click();
    } else if (event.key === 'Escape') hideSuggestions();
  });
  ui.locate.addEventListener('click', locateOrigin);
  ui.panelToggle.addEventListener('click', () => setOptionsOpen(ui.drawer.hidden));
  ui.drawerClose.addEventListener('click', () => setOptionsOpen(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !ui.drawer.hidden) setOptionsOpen(false);
  });
  ui.connectionClose.addEventListener('click', clearJourney);
  ui.aboutButton.addEventListener('click', openIntro);
  ui.introExplore.addEventListener('click', closeIntro);
  ui.introX.addEventListener('click', closeIntro);
  ui.intro.addEventListener('close', () => storageSet('isochrone-intro-seen', '1'));

  function syncLanguageControls() {
    ui.language.value = language;
    ui.languageToggle.querySelectorAll('button').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.lang === language));
    });
  }

  ui.languageToggle.addEventListener('click', event => {
    const button = event.target.closest('button[data-lang]');
    if (!button || button.dataset.lang === language) return;
    ui.language.value = button.dataset.lang;
    ui.language.dispatchEvent(new Event('change'));
  });
  ui.language.addEventListener('change', () => {
    language = ui.language.value;
    storageSet('isochrone-language', language);
    syncLanguageControls();
    applyTranslations();
    updateDurationLabels();
    updateTimeline();
    updateFilterIndicators();
    updateResolution();
    ui.diffActiveDate.textContent = formatDate(ui.date.value);
    if (state.meta) ui.timetableDates.textContent = t('timetableRange', {
      start: formatDate(state.meta.date_start), end: formatDate(addDays(state.meta.date_start, state.meta.n_days - 1))
    });
    if (state.result) updateResultStatus(state.result);
    setTileControls();
    syncURL();
  });
  ui.theme.addEventListener('change', () => setTheme(ui.theme.value));

  // Map-only view: hide the panels, keep the colour scale and the credits.
  const mapOnlyToggle = document.getElementById('map-only-toggle');
  mapOnlyToggle.addEventListener('click', () => {
    const on = !document.body.classList.contains('map-only');
    if (on) setOptionsOpen(false);
    document.body.classList.toggle('map-only', on);
    mapOnlyToggle.setAttribute('aria-pressed', String(on));
  });

  // The credits line wraps on narrow screens; panels sit above its real height.
  function trackHeight(element, property) {
    const update = () => document.documentElement.style.setProperty(property, `${element.offsetHeight}px`);
    update();
    if (window.ResizeObserver) new ResizeObserver(update).observe(element);
    else window.addEventListener('resize', update);
  }
  trackHeight(document.getElementById('map-credits'), '--credits-h');
  trackHeight(document.getElementById('time-dock'), '--dock-h');
  const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
  if (themeMedia.addEventListener) themeMedia.addEventListener('change', () => {
    if (ui.theme.value === 'system') setTheme('system', false);
  });

  for (const control of [ui.date, ui.depart, ui.window]) control.addEventListener('change', changeTravelSettings);
  ui.date.addEventListener('change', () => {
    if (!ui.diffEnabled.checked && state.meta) {
      const comparison = addDays(ui.date.value, 7);
      ui.compareDate.value = clampDate(parseISODate(comparison) > parseISODate(ui.compareDate.max) ? addDays(ui.date.value, -7) : comparison);
    }
  });
  document.querySelectorAll('input[name="optimize"]').forEach(input => input.addEventListener('change', () => {
    updateOptimizeState();
    scheduleQuery();
    syncURL();
  }));
  ui.maxDuration.addEventListener('input', () => {
    updateDurationLabels();
    scheduleQuery();
  });
  ui.maxTransfers.addEventListener('input', () => {
    updateFilterIndicators();
    scheduleQuery();
  });
  ui.modeButtons.querySelectorAll('button[data-mode]').forEach(button => button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    updateFilterIndicators();
    scheduleQuery();
  }));
  ui.resolutionAuto.addEventListener('change', () => {
    updateResolution();
    if (state.result) renderResult(state.result);
    syncURL();
  });
  ui.resolution.addEventListener('input', () => {
    updateResolution();
    if (state.result) renderResult(state.result);
    syncURL();
  });
  ui.colour.addEventListener('change', () => { paintGrid(); updateLegend(); syncURL(); });
  document.querySelectorAll('input[name="viz"]').forEach(input => input.addEventListener('change', () => { paintGrid(); syncURL(); }));
  document.querySelectorAll('input[name="bg"]').forEach(input => input.addEventListener('change', () => {
    if (input.checked) { updateTiles(); syncURL(); }
  }));
  ui.diffEnabled.addEventListener('change', () => { scheduleQuery(); syncURL(); });
  ui.compareDate.addEventListener('change', () => {
    if (ui.diffEnabled.checked) scheduleQuery();
    syncURL();
  });
  ui.timeTrack.addEventListener('pointerdown', timelinePointerDown);
  ui.timeTrack.addEventListener('pointermove', timelinePointerMove);
  ui.timeTrack.addEventListener('pointerup', timelinePointerUp);
  ui.timeTrack.addEventListener('pointercancel', timelinePointerUp);
  for (const [handle, kind] of [[ui.timeLeft, 'left'], [ui.timeRight, 'right']]) {
    handle.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || radioValue('optimize') === 'arrival') return;
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      if (kind === 'right') ui.window.value = String(clamp((Number(ui.window.value) || 0) + direction * 15, 0, 240));
      else departureFromTimeline(timelineDeparture() + direction * 5);
      changeTravelSettings();
      event.preventDefault();
    });
  }

  moveTimeControls();
  setOptionsOpen(false);
  applyTranslations();
  syncLanguageControls();
  const initialTheme = params.get('theme') || storageGet('isochrone-theme') || 'system';
  setTheme(initialTheme, false);
  applyInitialControls();
  createTimelineTicks();
  updateDurationLabels();
  updateTimeline();
  buildDiffLegend();
  updateLegend();
  setTileControls();
  if (!storageGet('isochrone-intro-seen')) openIntro();
  loadOptionalBackground();
})();
