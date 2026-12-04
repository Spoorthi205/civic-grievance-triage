import { haversineMeters } from './triage.js';

const USER_AGENT = 'CivicPulse/1.0 (Municipal Grievance Portal)';

function formatNominatimAddress(addr, fallbackName) {
  if (!addr) return fallbackName || null;
  const street = [addr.house_number, addr.road || addr.pedestrian || addr.footway || addr.path]
    .filter(Boolean)
    .join(' ');
  const parts = [
    street || addr.amenity || addr.building || addr.residential,
    addr.neighbourhood || addr.suburb || addr.quarter || addr.city_district,
    addr.city || addr.town || addr.village || addr.county,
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
    // Fall through to secondary IP provider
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
  const [nomRes, photonRes] = await Promise.allSettled([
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
  ]);

  const nom = nomRes.status === 'fulfilled' ? nomRes.value : null;
  const photonFeatures =
    photonRes.status === 'fulfilled' && Array.isArray(photonRes.value?.features)
      ? photonRes.value.features
      : [];

  const nomAddr = nom?.address || {};
  let street =
    nomAddr.road || nomAddr.pedestrian || nomAddr.footway || nomAddr.path || null;

  // Collect nearby street candidates from Photon + Nominatim
  const nearbyStreetMap = new Map();
  if (street) {
    nearbyStreetMap.set(street.toLowerCase(), { name: street, lat, lng });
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
    nomAddr.house_number || placeFeat.housenumber,
    nomAddr.amenity ||
      nomAddr.building ||
      (placeFeat.name && placeFeat.name !== street ? placeFeat.name : null),
  ]
    .filter(Boolean)
    .join(' ');

  const locality =
    nomAddr.neighbourhood ||
    nomAddr.suburb ||
    nomAddr.quarter ||
    placeFeat.locality ||
    placeFeat.district ||
    null;
  const city =
    nomAddr.city || nomAddr.town || nomAddr.village || placeFeat.city || null;
  const state = nomAddr.state || placeFeat.state || null;
  const postcode = nomAddr.postcode || placeFeat.postcode || null;

  const parts = [houseOrPlace, street, locality, city, state, postcode].filter(Boolean);
  const unique = [...new Set(parts)];
  const nearbyStreets = [...nearbyStreetMap.values()].slice(0, 5);

  if (unique.length > 0) {
    return {
      address: unique.join(', '),
      street,
      nearbyStreets,
      source: 'nominatim+photon',
    };
  }

  if (nom?.display_name) {
    return {
      address: nom.display_name,
      street,
      nearbyStreets,
      source: 'nominatim',
    };
  }

  return {
    address: `Coordinates (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
    street: null,
    nearbyStreets: [],
    source: 'coords',
  };
}

export async function searchStreetLocations(query, nearLat = null, nearLng = null) {
  const q = String(query || '').trim();
  if (!q) return [];

  const hasBias = Number.isFinite(nearLat) && Number.isFinite(nearLng);

  const photonUrl = new URL('https://photon.komoot.io/api/');
  photonUrl.searchParams.set('q', q);
  photonUrl.searchParams.set('limit', '8');
  if (hasBias) {
    photonUrl.searchParams.set('lat', String(nearLat));
    photonUrl.searchParams.set('lon', String(nearLng));
  }

  // Dedicated street-only Photon query so specific streets aren't drowned out by landmarks
  const photonStreetUrl = new URL('https://photon.komoot.io/api/');
  photonStreetUrl.searchParams.set('q', q);
  photonStreetUrl.searchParams.set('limit', '6');
  photonStreetUrl.searchParams.set('osm_tag', 'highway');
  if (hasBias) {
    photonStreetUrl.searchParams.set('lat', String(nearLat));
    photonStreetUrl.searchParams.set('lon', String(nearLng));
  }

  const nominatimUrl = new URL('https://nominatim.openstreetmap.org/search');
  nominatimUrl.searchParams.set('format', 'jsonv2');
  nominatimUrl.searchParams.set('addressdetails', '1');
  nominatimUrl.searchParams.set('limit', '6');
  nominatimUrl.searchParams.set('q', q);
  if (hasBias) {
    const delta = 0.25;
    nominatimUrl.searchParams.set(
      'viewbox',
      `${nearLng - delta},${nearLat + delta},${nearLng + delta},${nearLat - delta}`
    );
  }

  const [photonRes, photonStreetRes, nominatimRes] = await Promise.allSettled([
    fetch(photonUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }).then((r) => (r.ok ? r.json() : null)),
    fetch(photonStreetUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }).then((r) => (r.ok ? r.json() : null)),
    fetch(nominatimUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }).then((r) => (r.ok ? r.json() : null)),
  ]);

  const candidates = [];

  for (const res of [photonStreetRes, photonRes]) {
    if (res.status === 'fulfilled' && Array.isArray(res.value?.features)) {
      for (const f of res.value.features) {
        const [lng, lat] = f.geometry?.coordinates || [];
        const props = f.properties || {};
        const label = formatPhotonProps(props);
        if (Number.isFinite(lat) && Number.isFinite(lng) && label) {
          candidates.push({
            label,
            shortName: props.name || props.street || label,
            type: props.type || props.osm_value || 'place',
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            isStreet:
              props.type === 'street' ||
              props.osm_key === 'highway',
          });
        }
      }
    }
  }

  if (nominatimRes.status === 'fulfilled' && Array.isArray(nominatimRes.value)) {
    for (const item of nominatimRes.value) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      const label = formatNominatimAddress(item.address, item.display_name);
      if (Number.isFinite(lat) && Number.isFinite(lng) && label) {
        candidates.push({
          label,
          shortName: item.name || item.address?.road || label,
          type: item.addresstype || item.type || 'place',
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          isStreet:
            item.addresstype === 'road' ||
            item.category === 'highway',
        });
      }
    }
  }

  if (hasBias) {
    candidates.sort((a, b) => {
      const distA = haversineMeters(nearLat, nearLng, a.lat, a.lng);
      const distB = haversineMeters(nearLat, nearLng, b.lat, b.lng);
      const localA = distA < 30000 ? 0 : 1;
      const localB = distB < 30000 ? 0 : 1;
      if (localA !== localB) return localA - localB;
      if (a.isStreet !== b.isStreet) return a.isStreet ? -1 : 1;
      return distA - distB;
    });
  }

  const deduped = [];
  for (const c of candidates) {
    const dup = deduped.some((d) => haversineMeters(d.lat, d.lng, c.lat, c.lng) < 40);
    if (!dup) deduped.push(c);
  }

  return deduped.slice(0, 8);
}
