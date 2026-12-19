
import { useEffect, useState } from 'react';
import {
    MapContainer,
    TileLayer,
    CircleMarker,
    Popup,
    Polyline,
    useMap,
    useMapEvents
} from 'react-leaflet';

import 'leaflet/dist/leaflet.css';

function decodePolyline(encoded) {
    if (!encoded) return [];

    const points = [];
    let index = 0;
    let lat = 0;
    let lng = 0;

    function decodeValue() {
        let result = 0;
        let shift = 0;
        let byte;

        do {
            if (index >= encoded.length || shift > 30) {
                throw new Error('Invalid polyline');
            }

            byte = encoded.charCodeAt(index++) - 63;
            result |= (byte & 31) << shift;
            shift += 5;
        } while (byte >= 32);

        return result & 1
            ? ~(result >> 1)
            : result >> 1;
    }

    try {
        while (index < encoded.length) {
            lat += decodeValue();
            lng += decodeValue();

            points.push([
                lat / 100000,
                lng / 100000
            ]);
        }

        return points;
    } catch {
        return [];
    }
}

function LocationPicker({ editable, onLocationSelect }) {
    useMapEvents({
        click(e) {
            if (!editable) return;

            onLocationSelect?.({
                lat: Number(e.latlng.lat.toFixed(6)),
                lng: Number(e.latlng.lng.toFixed(6)),
                placeId: ''
            });
        }
    });

    return null;
}

function AdjustMap({ lat, lng, originLat, originLng, encodedPolyline, editable }) {
    const map = useMap();

    useEffect(() => {
        const points = decodePolyline(encodedPolyline);

        if (!editable && lat != null && lng != null) {
            map.fitBounds(
                [[originLat, originLng], [lat, lng], ...points],
                { padding: [30, 30], maxZoom: 15 }
            );
        } else if (lat != null && lng != null) {
            map.setView([lat, lng], 15);
        }
    }, [map, lat, lng, originLat, originLng, encodedPolyline, editable]);

    return null;
}

export default function OpenStreetMapView({
    editable = false,
    address,
    lat,
    lng,
    labOrigin,
    onLocationSelect,
    encodedPolyline = '',
    externalDirectionsUrl
}) {
    const routeCoordinates = decodePolyline(encodedPolyline);
    const [search, setSearch] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const origin = [
        labOrigin?.lat ?? 23.7808875,
        labOrigin?.lng ?? 90.407142
    ];

    const hasLocation =
        lat != null && lng != null &&
        lat !== '' && lng !== '' &&
        Number.isFinite(Number(lat)) &&
        Number.isFinite(Number(lng)) &&
        Math.abs(Number(lat)) <= 90 &&
        Math.abs(Number(lng)) <= 180;

    const destination = hasLocation
        ? [Number(lat), Number(lng)]
        : null;

    async function searchLocation() {
        if (!search.trim() || loading) return;

        setLoading(true);
        setError('');
        setResults([]);

        try {
            const params = new URLSearchParams({
                q: search.trim(),
                format: 'jsonv2',
                countrycodes: 'bd',
                limit: '5'
            });

            const response = await fetch(
                `https://nominatim.openstreetmap.org/search?${params}`,
                { signal: AbortSignal.timeout(10000) }
            );

            if (!response.ok) {
                throw new Error('Search unavailable');
            }

            const data = await response.json();
            setResults(data);

            if (!data.length) {
                setError(
                    'Location not found. Try a nearby area or landmark.'
                );
            }
        } catch {
            setError(
                'Location search unavailable. Please select manually on the map.'
            );
        } finally {
            setLoading(false);
        }
    }

    function selectLocation(result) {
        onLocationSelect?.({
            lat: Number(result.lat),
            lng: Number(result.lon),
            placeId: ''
        });

        setResults([]);
    }

    return (
        <div className="osm-map-wrapper">
            <strong>OpenStreetMap</strong>

            {editable && (
                <div style={{ margin: '12px 0' }}>
                    <p style={{ fontSize: 13 }}>
                        Search a public area or landmark,
                        then click the map to adjust your location.
                    </p>

                    <div style={{
                        display: 'flex',
                        gap: '8px',
                        marginBottom: '10px'
                    }}>
                        <input
                            type="text"
                            placeholder="e.g. Uttara Sector 9, Dhaka"
                            value={search}
                            onChange={(e) =>
                                setSearch(e.target.value)
                            }
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    searchLocation();
                                }
                            }}
                            style={{ flex: 1, minWidth: 0 }}
                        />

                        <button
                            type="button"
                            className="pl-btn pl-btn-primary"
                            disabled={loading || !search.trim()}
                            onClick={searchLocation}
                        >
                            {loading
                                ? 'Searching...'
                                : 'Search Location'}
                        </button>
                    </div>

                    {error && (
                        <p style={{ color: '#dc2626' }}>
                            {error}
                        </p>
                    )}

                    {results.map((result) => (
                        <button
                            type="button"
                            key={result.place_id}
                            onClick={() =>
                                selectLocation(result)
                            }
                            style={{
                                display: 'block',
                                width: '100%',
                                textAlign: 'left',
                                padding: '10px',
                                marginBottom: '5px',
                                border: '1px solid #ddd',
                                borderRadius: '6px',
                                background: 'white',
                                cursor: 'pointer'
                            }}
                        >
                            {result.display_name}
                        </button>
                    ))}
                </div>
            )}

            <MapContainer
                center={destination || origin}
                zoom={12}
                scrollWheelZoom={false}
                style={{
                    height: '350px',
                    width: '100%',
                    borderRadius: '12px',
                    zIndex: 0
                }}
            >
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                />

                <CircleMarker
                    center={origin}
                    radius={9}
                    pathOptions={{
                        color: '#0f766e',
                        fillColor: '#14b8a6',
                        fillOpacity: 1
                    }}
                >
                    <Popup>
                        {labOrigin?.address || 'PrimeLab Laboratory'}
                    </Popup>
                </CircleMarker>

                {destination && (
                    <CircleMarker
                        center={destination}
                        radius={9}
                        pathOptions={{
                            color: '#dc2626',
                            fillColor: '#ef4444',
                            fillOpacity: 1
                        }}
                    >
                        <Popup>
                            {address || 'Collection Location'}
                        </Popup>
                    </CircleMarker>
                )}

                {routeCoordinates.length > 1 && (
                    <Polyline
                        positions={routeCoordinates}
                        pathOptions={{
                            color: '#2563eb',
                            weight: 5
                        }}
                    />
                )}

                <LocationPicker
                    editable={editable}
                    onLocationSelect={onLocationSelect}
                />

                <AdjustMap
                    lat={destination?.[0]}
                    lng={destination?.[1]}
                    originLat={origin[0]}
                    originLng={origin[1]}
                    encodedPolyline={encodedPolyline}
                    editable={editable}
                />
            </MapContainer>

            <p style={{ fontSize: 12, marginTop: 10 }}>
                Green: Laboratory | Red: Collection location
            </p>

            {destination && (
                <p style={{ fontSize: 12 }}>
                    Selected coordinates: {destination.join(', ')}
                </p>
            )}

            {externalDirectionsUrl && (
                <a
                    href={externalDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    Open in Google Maps ↗
                </a>
            )}
        </div>
    );
}
