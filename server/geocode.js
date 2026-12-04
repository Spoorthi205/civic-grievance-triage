import { haversineMeters } from './triage.js';

const USER_AGENT = 'CivicPulse/1.0 (Municipal Grievance Portal)';

const NOMINATIM_STREET_TYPES = new Set([
  'road', 'residential', 'secondary', 'primary', 'tertiary', 'unclassified',
  'living_street', 'service', 'pedestrian', 'footway', 'track', 'path', 'cycleway',
]);

const ARCGIS_STREET_TYPES = new Set([
  'StreetName', 'StreetAddress', 'StreetAddressExt', 'StreetInt',
  'PointAddress', 'StreetMidBlock', 'DistanceMarker',
]);

function formatNominatimAddress(addr, fallbackName) {
  if (!addr) return fallbackName || null;
  const street = [addr.house_number, addr.road || addr.pedestrian || addr.footway || addr.path]
    .filter(Boolean)
    .join(' ');
  const parts = [
    street || addr.amenity || addr.building || addr.residential,
    addr.neighbourhood || addr.suburb || addr.quarter || addr.city_district,
    addr.city || addr.town || addr.village || addr.state_district || addr.county,
    addr.state,
    addr.postcode,
  ].filter(Boolean);

  const unique = [...new Set(parts)];
  return unique.length > 0 ? unique.join(', ') : fallbackName || null;
}

function formatPhotonProps(p) {
  if (!p) return '';
  const placeName = p.name && p.name !== p.street ? p.name : null;
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
  const parts = [
    placeName,
    streetLine || p.name,
    p.locality || p.district,
    p.city || p.town || p.village || p.county,
    p.state,
    p.postcode,
  ].filter(Boolean);
  return [...new Set(parts)].join(', ');
}

function formatArcGisCandidate(c) {
  const attr = c.attributes || {};
  if (c.address && c.address.includes(',')) {
    return c.address;
  }
  const parts = [
    c.address || attr.Match_addr || attr.StName || attr.ShortLabel,
    attr.District || attr.Neighborhood,
    attr.City || attr.MetroArea,
    attr.Subregion && attr.Subregion !== attr.City ? attr.Subregion : null,
    attr.Region,
    attr.Postal,
  ].filter(Boolean);
  return [...new Set(parts)].join(', ');
}

export async function ipLocate() {
  try {
    const res = await fetch(
      'http://ip-api.com/json/?fields=status,city,regionName,country,lat,lon',
      { signal: AbortSignal.timeout(4000) }
    );
    if (res.ok) {
      const d = await res.json();
      if (d.status === 'success' && Number.isFinite(d.lat) && Number.isFinite(d.lon)) {
        return {
          lat: Number(d.lat),
          lng: Number(d.lon),
          accuracy: 3500,
          city: d.city || null,
          region: d.regionName || null,
          source: 'network-ip',
        };
      }
    }
  } catch {
    // Fall through
  }

  try {
    const res = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const d = await res.json();
      if (d.success && Number.isFinite(d.latitude) && Number.isFinite(d.longitude)) {
        return {
          lat: Number(d.latitude),
          lng: Number(d.longitude),
          accuracy: 3500,
          city: d.city || null,
          region: d.region || null,
          source: 'network-ip',
        };
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export async function reverseGeocodeCoords(lat, lng) {
  const [nomRes, photonRes, arcRes] = await Promise.allSettled([
    fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`,
      {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      }
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&limit=10`,
      {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      }
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=json&location=${encodeURIComponent(
        lng
      )},${encodeURIComponent(lat)}`,
      { signal: AbortSignal.timeout(5000) }
    ).then((r) => (r.ok ? r.json() : null)),
  ]);

  const nom = nomRes.status === 'fulfilled' ? nomRes.value : null;
  const photonFeatures =
    photonRes.status === 'fulfilled' && Array.isArray(photonRes.value?.features)
      ? photonRes.value.features
      : [];
  const arcAddr = arcRes.status === 'fulfilled' ? arcRes.value?.address || null : null;

  const nomAddr = nom?.address || {};
  let street =
    nomAddr.road ||
    nomAddr.pedestrian ||
    nomAddr.footway ||
    nomAddr.path ||
    arcAddr?.Address ||
    null;

  // Collect nearby street candidates across Nominatim, Photon & ArcGIS
  const nearbyStreetMap = new Map();
  if (street) {
    nearbyStreetMap.set(street.toLowerCase(), { name: street, lat, lng });
  }
  if (arcAddr?.Address && !nearbyStreetMap.has(arcAddr.Address.toLowerCase())) {
    nearbyStreetMap.set(arcAddr.Address.toLowerCase(), {
      name: arcAddr.Address,
      lat,
      lng,
    });
  }

  for (const f of photonFeatures) {
    const props = f.properties || {};
    const [fLng, fLat] = f.geometry?.coordinates || [];
    const candidateStreet =
      props.type === 'street' || props.osm_key === 'highway'
        ? props.name || props.street
        : props.street;
    if (candidateStreet && !nearbyStreetMap.has(candidateStreet.toLowerCase())) {
      nearbyStreetMap.set(candidateStreet.toLowerCase(), {
        name: candidateStreet,
        lat: Number.isFinite(fLat) ? Number(fLat.toFixed(6)) : lat,
        lng: Number.isFinite(fLng) ? Number(fLng.toFixed(6)) : lng,
      });
    }
  }

  if (!street && nearbyStreetMap.size > 0) {
    street = [...nearbyStreetMap.values()][0].name;
  }

  const placeFeat = photonFeatures[0]?.properties || {};
  const houseOrPlace = [
    nomAddr.house_number || placeFeat.housenumber || arcAddr?.AddNum,
    nomAddr.amenity ||
      nomAddr.building ||
      (arcAddr?.PlaceName && arcAddr.PlaceName !== street ? arcAddr.PlaceName : null) ||
      (placeFeat.name && placeFeat.name !== street ? placeFeat.name : null),
  ]
    .filter(Boolean)
    .join(' ');

  const locality =
    nomAddr.neighbourhood ||
    nomAddr.suburb ||
    nomAddr.quarter ||
    arcAddr?.District ||
    arcAddr?.Neighborhood ||
    placeFeat.locality ||
    placeFeat.district ||
    null;
  const city =
    nomAddr.city ||
    nomAddr.town ||
    nomAddr.village ||
    arcAddr?.MetroArea ||
    arcAddr?.City ||
    placeFeat.city ||
    arcAddr?.Subregion ||
    null;
  const district = nomAddr.state_district || nomAddr.county || arcAddr?.Subregion || null;
  const state = nomAddr.state || arcAddr?.Region || placeFeat.state || null;
  const postcode = nomAddr.postcode || arcAddr?.Postal || placeFeat.postcode || null;
  const country = nomAddr.country || arcAddr?.CntryName || null;

  const locationMeta = {
    city,
    town: nomAddr.town || null,
    village: nomAddr.village || null,
    district,
    county: nomAddr.county || null,
    locality,
    state,
    country,
    postcode,
  };

  const parts = [houseOrPlace, street, locality, city, state, postcode].filter(Boolean);
  const unique = [...new Set(parts)];
  const nearbyStreets = [...nearbyStreetMap.values()].slice(0, 8);

  if (unique.length > 0) {
    return {
      address: unique.join(', '),
      street,
      nearbyStreets,
      locationMeta,
      source: 'nominatim+photon+arcgis',
    };
  }

  if (arcAddr?.LongLabel || nom?.display_name) {
    return {
      address: arcAddr?.LongLabel || nom.display_name,
      street,
      nearbyStreets,
      locationMeta,
      source: 'arcgis+nominatim',
    };
  }

  return {
    address: `Coordinates (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
    street: null,
    nearbyStreets: [],
    locationMeta,
    source: 'coords',
  };
}

export async function searchStreetLocations(
  query,
  nearLat = null,
  nearLng = null,
  nearCity = ''
) {
  const q = String(query || '').trim();
  if (!q) return [];

  const hasBias = Number.isFinite(nearLat) && Number.isFinite(nearLng);
  const cityHint = String(nearCity || '').trim();
  const hasComma = q.includes(',');
  const shortQueryWithoutCity =
    cityHint && !hasComma && q.split(/\s+/).length <= 3 && !q.toLowerCase().includes(cityHint.toLowerCase());

  // 1. ArcGIS World Geocoder (indexes minor Indian streets, cross roads, layouts, and POIs)
  const arcBiasedUrl = new URL(
    'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates'
  );
  arcBiasedUrl.searchParams.set('SingleLine', q);
  arcBiasedUrl.searchParams.set('f', 'json');
  arcBiasedUrl.searchParams.set('maxLocations', '10');
  arcBiasedUrl.searchParams.set(
    'outFields',
    'Match_addr,LongLabel,ShortLabel,Addr_type,Type,StName,City,MetroArea,District,Subregion,Region,Country,Postal'
  );
  if (hasBias) {
    arcBiasedUrl.searchParams.set('location', `${nearLng},${nearLat}`);
  }

  // Optional contextual local street query ("5th Cross, Chikkaballapur") so short street queries prioritize local town
  const arcLocalPromise = shortQueryWithoutCity
    ? (() => {
        const u = new URL(arcBiasedUrl.toString());
        u.searchParams.set('SingleLine', `${q}, ${cityHint}`);
        u.searchParams.set('maxLocations', '6');
        return fetch(u, { signal: AbortSignal.timeout(4500) }).then((r) => (r.ok ? r.json() : null));
      })()
    : Promise.resolve(null);

  // 2. Photon (OSM streets + general)
  const photonUrl = new URL('https://photon.komoot.io/api/');
  photonUrl.searchParams.set('q', q);
  photonUrl.searchParams.set('limit', '10');
  if (hasBias) {
    photonUrl.searchParams.set('lat', String(nearLat));
    photonUrl.searchParams.set('lon', String(nearLng));
  }

  // 3. Nominatim (OSM full address details)
  const nominatimUrl = new URL('https://nominatim.openstreetmap.org/search');
  nominatimUrl.searchParams.set('format', 'jsonv2');
  nominatimUrl.searchParams.set('addressdetails', '1');
  nominatimUrl.searchParams.set('limit', '10');
  nominatimUrl.searchParams.set('q', q);
  if (hasBias) {
    const delta = 0.25;
    nominatimUrl.searchParams.set(
      'viewbox',
      `${nearLng - delta},${nearLat + delta},${nearLng + delta},${nearLat - delta}`
    );
  }

  const [arcRes, arcLocalRes, photonRes, nominatimRes] = await Promise.allSettled([
    fetch(arcBiasedUrl, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)),
    arcLocalPromise,
    fetch(photonUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }).then((r) => (r.ok ? r.json() : null)),
    fetch(nominatimUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }).then((r) => (r.ok ? r.json() : null)),
  ]);

  const candidates = [];

  for (const res of [arcLocalRes, arcRes]) {
    if (res.status === 'fulfilled' && Array.isArray(res.value?.candidates)) {
      for (const c of res.value.candidates) {
        const lat = Number(c.location?.y);
        const lng = Number(c.location?.x);
        const attr = c.attributes || {};
        const addrType = attr.Addr_type || '';
        const isStreet = ARCGIS_STREET_TYPES.has(addrType) || Boolean(attr.StName);
        const label = formatArcGisCandidate(c);
        if (Number.isFinite(lat) && Number.isFinite(lng) && label) {
          candidates.push({
            label,
            shortName: attr.StName || attr.ShortLabel || label,
            type: isStreet ? 'street' : attr.Type || addrType || 'place',
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            isStreet,
            score: Number(c.score || 80),
            meta: {
              city: attr.MetroArea || attr.City || attr.Subregion || null,
              district: attr.Subregion || null,
              locality: attr.District || null,
              state: attr.Region || null,
              country: attr.Country || null,
              postcode: attr.Postal || null,
            },
          });
        }
      }
    }
  }

  if (photonRes.status === 'fulfilled' && Array.isArray(photonRes.value?.features)) {
    for (const f of photonRes.value.features) {
      const [lng, lat] = f.geometry?.coordinates || [];
      const props = f.properties || {};
      const label = formatPhotonProps(props);
      const isStreet =
        props.type === 'street' ||
        props.osm_key === 'highway' ||
        NOMINATIM_STREET_TYPES.has(props.osm_value);
      if (Number.isFinite(lat) && Number.isFinite(lng) && label) {
        candidates.push({
          label,
          shortName: props.name || props.street || label,
          type: isStreet ? 'street' : props.type || props.osm_value || 'place',
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          isStreet,
          score: 85,
          meta: {
            city: props.city || props.town || props.village || props.county || null,
            district: props.county || null,
            locality: props.locality || props.district || null,
            state: props.state || null,
            country: props.country || null,
            postcode: props.postcode || null,
          },
        });
      }
    }
  }

  if (nominatimRes.status === 'fulfilled' && Array.isArray(nominatimRes.value)) {
    for (const item of nominatimRes.value) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      const addr = item.address || {};
      const label = formatNominatimAddress(addr, item.display_name);
      const isStreet =
        item.category === 'highway' ||
        NOMINATIM_STREET_TYPES.has(item.addresstype) ||
        NOMINATIM_STREET_TYPES.has(item.type);
      if (Number.isFinite(lat) && Number.isFinite(lng) && label) {
        candidates.push({
          label,
          shortName: item.name || addr.road || label,
          type: isStreet ? 'street' : item.addresstype || item.type || 'place',
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          isStreet,
          score: 84,
          meta: {
            city: addr.city || addr.town || addr.village || addr.county || null,
            district: addr.state_district || addr.county || null,
            locality: addr.neighbourhood || addr.suburb || addr.quarter || null,
            state: addr.state || null,
            country: addr.country || null,
            postcode: addr.postcode || null,
          },
        });
      }
    }
  }

  const qLower = q.toLowerCase();
  const qTokens = qLower.split(/\s+/).filter((t) => t.length >= 2);

  candidates.sort((a, b) => {
    // Reward closer token matches in label
    const aMatch = qTokens.filter((t) => a.label.toLowerCase().includes(t)).length;
    const bMatch = qTokens.filter((t) => b.label.toLowerCase().includes(t)).length;
    if (hasBias) {
      const distA = haversineMeters(nearLat, nearLng, a.lat, a.lng);
      const distB = haversineMeters(nearLat, nearLng, b.lat, b.lng);
      const localA = distA < 35000 ? 0 : 1;
      const localB = distB < 35000 ? 0 : 1;
      if (localA !== localB) return localA - localB;
    }
    if (bMatch !== aMatch) return bMatch - aMatch;
    if (a.isStreet !== b.isStreet) return a.isStreet ? -1 : 1;
    if (hasBias) {
      return haversineMeters(nearLat, nearLng, a.lat, a.lng) - haversineMeters(nearLat, nearLng, b.lat, b.lng);
    }
    return (b.score || 0) - (a.score || 0);
  });

  const deduped = [];
  for (const c of candidates) {
    const dup = deduped.some(
      (d) =>
        haversineMeters(d.lat, d.lng, c.lat, c.lng) < 35 &&
        d.shortName.toLowerCase() === c.shortName.toLowerCase()
    );
    if (!dup) deduped.push(c);
  }

  return deduped.slice(0, 12);
}
