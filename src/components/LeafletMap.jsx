import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { URGENCY_STYLES } from '../lib/api';

if (typeof window !== 'undefined') {
  window.L = L;
}

const FALLBACK_CENTER = [20.5937, 78.9629];

export default function LeafletMap({
  mode = 'heatmap', // 'picker' | 'heatmap'
  lat = null,
  lng = null,
  liveGps = null, // { lat, lng, accuracy }
  onPickLocation,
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
    gpsLayer: null,
  });
  const hasCenteredRef = useRef(false);

  // Initialize map once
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
        ? 15
        : liveGps
        ? 14
        : 5;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layersRef.current.markers = L.layerGroup().addTo(map);
    layersRef.current.gpsLayer = L.layerGroup().addTo(map);
    mapRef.current = map;

    if (mode === 'picker') {
      map.on('click', (e) => {
        onPickLocation?.(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6))
        );
      });
    }

    return () => {
      map.remove();
      mapRef.current = null;
      hasCenteredRef.current = false;
    };
  }, []);

  // Render Live GPS indicator (blue pulse dot + accuracy radius)
  useEffect(() => {
    const map = mapRef.current;
    const gpsLayer = layersRef.current.gpsLayer;
    if (!map || !gpsLayer) return;

    gpsLayer.clearLayers();
    if (!liveGps || typeof liveGps.lat !== 'number' || typeof liveGps.lng !== 'number') {
      return;
    }

    if (liveGps.accuracy && liveGps.accuracy < 2000) {
      L.circle([liveGps.lat, liveGps.lng], {
        radius: liveGps.accuracy,
        color: '#2563eb',
        weight: 1,
        fillColor: '#60a5fa',
        fillOpacity: 0.12,
      }).addTo(gpsLayer);
    }

    const gpsDot = L.circleMarker([liveGps.lat, liveGps.lng], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#2563eb',
      fillOpacity: 1,
    }).addTo(gpsLayer);

    gpsDot.bindTooltip(
      `Live GPS (±${Math.round(liveGps.accuracy || 0)}m)`,
      { direction: 'top', offset: [0, -6] }
    );

    if (!hasCenteredRef.current && hotspots.length === 0 && lat === null) {
      map.setView([liveGps.lat, liveGps.lng], 15, { animate: true });
      hasCenteredRef.current = true;
    }
  }, [liveGps, hotspots.length, lat]);

  const lastViewRef = useRef({ lat: null, lng: null });

  // Update picker pin + nearby reported hotspots when user/GPS coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== 'picker') return;

    if (layersRef.current.pickerMarker) {
      layersRef.current.pickerMarker.remove();
      layersRef.current.pickerMarker = null;
    }
    layersRef.current.markers?.clearLayers();

    // Render nearby active hotspots so citizens can confirm instead of refiling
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
          <strong>${nh.id}</strong> · ${nh.reportCount} report${nh.reportCount > 1 ? 's' : ''}<br/>
          <span>${nh.title.slice(0, 48)}${nh.title.length > 48 ? '…' : ''}</span>
        </div>`,
        { direction: 'top', offset: [0, -6] }
      );
    }

    if (typeof lat !== 'number' || typeof lng !== 'number') return;

    const halo = L.circle([lat, lng], {
      radius: 260,
      color: '#4f46e5',
      weight: 1.5,
      dashArray: '4 4',
      fillColor: '#4f46e5',
      fillOpacity: 0.08,
    }).addTo(layersRef.current.markers);

    const pin = L.circleMarker([lat, lng], {
      radius: 10,
      color: '#1e1b4b',
      weight: 3,
      fillColor: '#4f46e5',
      fillOpacity: 0.92,
    }).addTo(map);

    layersRef.current.pickerMarker = pin;
    halo.bringToBack();

    pin.bindTooltip('Pinned Complaint Location (260m cluster radius)', {
      direction: 'top',
      offset: [0, -8],
    });

    const prev = lastViewRef.current;
    const moved =
      prev.lat === null ||
      Math.abs(prev.lat - lat) > 0.00025 ||
      Math.abs(prev.lng - lng) > 0.00025;
    if (moved) {
      map.setView([lat, lng], Math.max(map.getZoom(), 16), { animate: true });
      lastViewRef.current = { lat, lng };
    }
    hasCenteredRef.current = true;
  }, [mode, lat, lng, nearbyHotspots]);

  // Render heatmap + hotspot markers in Admin mode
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

      if (showHeatmap && active.length > 0) {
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

      for (const hs of hotspots) {
        const style = URGENCY_STYLES[hs.urgency] || URGENCY_STYLES.Medium;
        const isSelected = hs.id === selectedHotspotId;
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
            <strong>${hs.id}</strong> · ${hs.urgency} (${hs.urgencyScore}/100)<br/>
            <span>${hs.title.slice(0, 56)}${hs.title.length > 56 ? '…' : ''}</span><br/>
            <span style="color:#475569">${hs.reportCount} report${hs.reportCount > 1 ? 's' : ''} · ${hs.category}</span>
          </div>`,
          { direction: 'top', offset: [0, -6] }
        );

        marker.on('click', () => {
          onSelectHotspot?.(hs);
        });
      }

      if (hotspots.length > 0 && !hasCenteredRef.current) {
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
