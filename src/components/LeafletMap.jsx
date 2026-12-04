import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { URGENCY_STYLES } from '../lib/api';

if (typeof window !== 'undefined') {
  window.L = L;
}

const FALLBACK_CENTER = [20.5937, 78.9629];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createPinIcon(color = '#4f46e5', label = '') {
  const html = `
    <div style="position:relative;width:30px;height:38px;transform:translate(-15px,-36px);cursor:grab;">
      <svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 4px rgba(15,23,42,0.35));">
        <path d="M15 0C6.716 0 0 6.716 0 15C0 25.5 15 38 15 38C15 38 30 25.5 30 15C30 6.716 23.284 0 15 0Z" fill="${color}"/>
        <circle cx="15" cy="14" r="6" fill="#ffffff"/>
      </svg>
      ${
        label
          ? `<span style="position:absolute;top:39px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#0f172a;color:#fff;font-size:10px;font-weight:600;padding:1px 6px;border-radius:4px;">${escapeHtml(
              label
            )}</span>`
          : ''
      }
    </div>
  `;
  return L.divIcon({
    className: 'civicpulse-leaflet-pin',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export default function LeafletMap({
  mode = 'heatmap', // 'picker' | 'heatmap' | 'pin'
  lat = null,
  lng = null,
  address = '',
  liveGps = null, // { lat, lng, accuracy, source }
  recenterTick = 0,
  onPickLocation,
  onLiveLocationFound,
  onLiveLocationError,
  nearbyHotspots = [],
  hotspots = [],
  selectedHotspotId = null,
  onSelectHotspot,
  showHeatmap = true,
  heightClass = 'h-80',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({
    markers: null,
    heat: null,
    pickerMarker: null,
    pickerHalo: null,
    gpsLayer: null,
  });
  const hasCenteredRef = useRef(false);
  const lastViewRef = useRef({ lat: null, lng: null, tick: 0 });

  // Latest callback refs so Leaflet listeners never capture stale closures
  const pickCbRef = useRef(onPickLocation);
  const selectCbRef = useRef(onSelectHotspot);
  const liveFoundCbRef = useRef(onLiveLocationFound);
  const liveErrCbRef = useRef(onLiveLocationError);
  const modeRef = useRef(mode);

  useEffect(() => {
    pickCbRef.current = onPickLocation;
    selectCbRef.current = onSelectHotspot;
    liveFoundCbRef.current = onLiveLocationFound;
    liveErrCbRef.current = onLiveLocationError;
    modeRef.current = mode;
  }, [onPickLocation, onSelectHotspot, onLiveLocationFound, onLiveLocationError, mode]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter =
      typeof lat === 'number' && typeof lng === 'number'
        ? [lat, lng]
        : liveGps
        ? [liveGps.lat, liveGps.lng]
        : FALLBACK_CENTER;
    const initialZoom =
      typeof lat === 'number' && typeof lng === 'number'
        ? 16
        : liveGps
        ? 14
        : 5;

    const streetLayer = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }
    );

    const satelliteLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
      }
    );

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
      layers: [streetLayer],
    });

    L.control
      .layers(
        { 'Street Map': streetLayer, Satellite: satelliteLayer },
        undefined,
        { position: 'topleft' }
      )
      .addTo(map);

    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

    layersRef.current.markers = L.layerGroup().addTo(map);
    layersRef.current.gpsLayer = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Native Leaflet Locate Me control on picker & heatmap views
    if (mode !== 'pin') {
      const LocateControl = L.Control.extend({
        options: { position: 'topright' },
        onAdd() {
          const btn = L.DomUtil.create('button', 'leaflet-bar leaflet-control');
          btn.type = 'button';
          btn.title = 'Locate my current GPS position';
          btn.setAttribute('aria-label', 'Locate my current position');
          btn.style.cssText =
            'background:#fff;color:#0f172a;border:2px solid rgba(0,0,0,0.2);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:5px;box-shadow:0 1px 4px rgba(0,0,0,0.15);';
          btn.innerHTML =
            '<span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:#2563eb;"></span> Locate Me';

          L.DomEvent.disableClickPropagation(btn);
          L.DomEvent.on(btn, 'click', () => {
            btn.style.opacity = '0.7';
            map.locate({
              setView: true,
              maxZoom: 17,
              enableHighAccuracy: true,
              timeout: 9000,
            });
            setTimeout(() => {
              btn.style.opacity = '1';
            }, 1500);
          });
          return btn;
        },
      });
      new LocateControl().addTo(map);
    }

    map.on('locationfound', (e) => {
      const foundLat = Number(e.latlng.lat.toFixed(6));
      const foundLng = Number(e.latlng.lng.toFixed(6));
      const accuracy = Math.round(e.accuracy || 50);
      liveFoundCbRef.current?.({
        lat: foundLat,
        lng: foundLng,
        accuracy,
        source: 'gps',
      });
      if (modeRef.current === 'picker') {
        pickCbRef.current?.(foundLat, foundLng);
      }
    });

    map.on('locationerror', (e) => {
      liveErrCbRef.current?.(e?.message || 'Unable to acquire device GPS from browser.');
    });

    if (mode === 'picker') {
      map.on('click', (e) => {
        pickCbRef.current?.(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6))
        );
      });
    }

    // Keep Leaflet tiles cleanly sized across tab switches, modals, and layout shifts
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(containerRef.current);
    }
    setTimeout(() => map.invalidateSize({ animate: false }), 150);

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      layersRef.current = {
        markers: null,
        heat: null,
        pickerMarker: null,
        pickerHalo: null,
        gpsLayer: null,
      };
      hasCenteredRef.current = false;
    };
  }, []);

  // Render Live GPS / Network indicator (blue dot + accuracy ring)
  useEffect(() => {
    const map = mapRef.current;
    const gpsLayer = layersRef.current.gpsLayer;
    if (!map || !gpsLayer) return;

    gpsLayer.clearLayers();
    if (!liveGps || typeof liveGps.lat !== 'number' || typeof liveGps.lng !== 'number') {
      return;
    }

    const isNetwork = liveGps.source === 'network-ip';
    if (liveGps.accuracy && liveGps.accuracy < 4000) {
      L.circle([liveGps.lat, liveGps.lng], {
        radius: liveGps.accuracy,
        color: isNetwork ? '#64748b' : '#2563eb',
        weight: 1,
        dashArray: isNetwork ? '4 4' : undefined,
        fillColor: isNetwork ? '#94a3b8' : '#60a5fa',
        fillOpacity: isNetwork ? 0.08 : 0.14,
      }).addTo(gpsLayer);
    }

    const gpsDot = L.circleMarker([liveGps.lat, liveGps.lng], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: isNetwork ? '#475569' : '#2563eb',
      fillOpacity: 1,
    }).addTo(gpsLayer);

    gpsDot.bindTooltip(
      isNetwork
        ? `Network Area Center${liveGps.city ? ` (${escapeHtml(liveGps.city)})` : ''} · ±${Math.round(liveGps.accuracy || 3500)}m`
        : `Live GPS (±${Math.round(liveGps.accuracy || 0)}m)`,
      { direction: 'top', offset: [0, -6] }
    );

    if (
      (!hasCenteredRef.current || recenterTick > lastViewRef.current.tick) &&
      hotspots.length === 0 &&
      (lat === null || recenterTick > lastViewRef.current.tick)
    ) {
      map.setView([liveGps.lat, liveGps.lng], isNetwork ? 13 : 16, { animate: true });
      hasCenteredRef.current = true;
      lastViewRef.current.tick = recenterTick;
    }
  }, [liveGps, hotspots.length, lat, recenterTick]);

  // Picker & Read-Only Pin modes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || (mode !== 'picker' && mode !== 'pin')) return;

    if (layersRef.current.pickerMarker) {
      layersRef.current.pickerMarker.remove();
      layersRef.current.pickerMarker = null;
    }
    if (layersRef.current.pickerHalo) {
      layersRef.current.pickerHalo.remove();
      layersRef.current.pickerHalo = null;
    }
    layersRef.current.markers?.clearLayers();

    if (mode === 'picker') {
      for (const nh of nearbyHotspots) {
        const style = URGENCY_STYLES[nh.urgency] || URGENCY_STYLES.Medium;
        const m = L.circleMarker([nh.lat, nh.lng], {
          radius: 8,
          color: '#ffffff',
          weight: 2,
          fillColor: style.hex,
          fillOpacity: 0.9,
        }).addTo(layersRef.current.markers);
        m.bindTooltip(
          `<div style="font-size:11px;line-height:1.3">
            <strong>${escapeHtml(nh.id)}</strong> · ${nh.reportCount} report${nh.reportCount > 1 ? 's' : ''}<br/>
            <span>${escapeHtml(nh.title.slice(0, 48))}${nh.title.length > 48 ? '…' : ''}</span>
          </div>`,
          { direction: 'top', offset: [0, -6] }
        );
      }
    }

    if (typeof lat !== 'number' || typeof lng !== 'number') return;

    const halo = L.circle([lat, lng], {
      radius: 260,
      color: '#4f46e5',
      weight: 1.5,
      dashArray: '4 4',
      fillColor: '#4f46e5',
      fillOpacity: 0.08,
    }).addTo(map);
    layersRef.current.pickerHalo = halo;
    halo.bringToBack();

    const pin = L.marker([lat, lng], {
      draggable: mode === 'picker',
      icon: createPinIcon('#4f46e5'),
    }).addTo(map);

    if (mode === 'picker') {
      pin.on('dragend', () => {
        const pos = pin.getLatLng();
        pickCbRef.current?.(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
      pin.bindTooltip('Drag pin or click map to adjust exact spot (260m cluster ring)', {
        direction: 'top',
        offset: [0, -34],
      });
    } else if (address) {
      pin.bindPopup(
        `<div style="font-size:12px;line-height:1.35"><strong>Pinned Location</strong><br/>${escapeHtml(
          address
        )}</div>`
      );
    }

    layersRef.current.pickerMarker = pin;

    const prev = lastViewRef.current;
    const moved =
      prev.lat === null ||
      Math.abs(prev.lat - lat) > 0.00025 ||
      Math.abs(prev.lng - lng) > 0.00025 ||
      recenterTick !== prev.tick;
    if (moved) {
      map.setView([lat, lng], Math.max(map.getZoom(), 16), { animate: true });
      lastViewRef.current = { lat, lng, tick: recenterTick };
    }
    hasCenteredRef.current = true;
  }, [mode, lat, lng, address, nearbyHotspots, recenterTick]);

  // Render heatmap + hotspot markers in Admin & Public Transparency modes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== 'heatmap') return;

    let cancelled = false;

    async function renderHeatAndMarkers() {
      const markerGroup = layersRef.current.markers;
      if (!markerGroup) return;
      markerGroup.clearLayers();

      if (layersRef.current.heat) {
        map.removeLayer(layersRef.current.heat);
        layersRef.current.heat = null;
      }

      const active = hotspots.filter((h) => h.status !== 'Resolved');
      const hasSize =
        containerRef.current &&
        containerRef.current.clientWidth > 0 &&
        containerRef.current.clientHeight > 0;

      if (showHeatmap && active.length > 0 && hasSize) {
        if (!L.heatLayer) {
          try {
            await import('leaflet.heat');
          } catch {
            // Optional fallback
          }
        }

        if (!cancelled && L.heatLayer) {
          const points = active.map((h) => {
            const intensity = Math.min(
              1.0,
              (h.urgencyScore / 100) * (1 + (h.reportCount - 1) * 0.22)
            );
            return [h.lat, h.lng, intensity];
          });
          layersRef.current.heat = L.heatLayer(points, {
            radius: 34,
            blur: 24,
            maxZoom: 15,
            minOpacity: 0.35,
            gradient: {
              0.2: '#22c55e',
              0.5: '#f59e0b',
              0.75: '#f97316',
              1.0: '#dc2626',
            },
          }).addTo(map);
        }
      }

      if (cancelled) return;

      let selectedSpot = null;
      for (const hs of hotspots) {
        const style = URGENCY_STYLES[hs.urgency] || URGENCY_STYLES.Medium;
        const isSelected = hs.id === selectedHotspotId;
        if (isSelected) selectedSpot = hs;
        const isResolved = hs.status === 'Resolved';
        const baseRadius = 8 + Math.min(14, (hs.reportCount - 1) * 4);

        if (!isResolved && (hs.reportCount > 1 || hs.escalated)) {
          L.circleMarker([hs.lat, hs.lng], {
            radius: baseRadius + 7,
            color: hs.escalated ? '#991b1b' : style.hex,
            weight: hs.escalated ? 2.5 : 1.5,
            dashArray: hs.escalated ? undefined : '4 3',
            fillColor: style.hex,
            fillOpacity: 0.14,
          }).addTo(markerGroup);
        }

        const marker = L.circleMarker([hs.lat, hs.lng], {
          radius: baseRadius,
          color: isSelected ? '#0f172a' : '#ffffff',
          weight: isSelected ? 3.5 : 2,
          fillColor: isResolved ? '#94a3b8' : style.hex,
          fillOpacity: isResolved ? 0.65 : 0.92,
        }).addTo(markerGroup);

        marker.bindTooltip(
          `<div style="font-size:12px;line-height:1.35">
            <strong>${escapeHtml(hs.id)}</strong> · ${escapeHtml(hs.urgency)} (${hs.urgencyScore}/100)<br/>
            <span>${escapeHtml(hs.title.slice(0, 56))}${hs.title.length > 56 ? '…' : ''}</span><br/>
            <span style="color:#475569">${hs.reportCount} report${hs.reportCount > 1 ? 's' : ''} · ${escapeHtml(hs.category)}</span>
          </div>`,
          { direction: 'top', offset: [0, -6] }
        );

        marker.on('click', () => {
          selectCbRef.current?.(hs);
        });
      }

      if (selectedSpot) {
        map.panTo([selectedSpot.lat, selectedSpot.lng], { animate: true });
      } else if (hotspots.length > 0 && !hasCenteredRef.current) {
        const bounds = L.latLngBounds(hotspots.map((h) => [h.lat, h.lng]));
        map.fitBounds(bounds.pad(0.25), { maxZoom: 14 });
        hasCenteredRef.current = true;
      } else if (hotspots.length === 0 && liveGps && !hasCenteredRef.current) {
        map.setView([liveGps.lat, liveGps.lng], 13);
        hasCenteredRef.current = true;
      }
    }

    renderHeatAndMarkers();

    return () => {
      cancelled = true;
    };
  }, [mode, hotspots, selectedHotspotId, showHeatmap, liveGps]);

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-100 ${heightClass}`}
    />
  );
}
