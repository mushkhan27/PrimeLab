import { useEffect, useRef, useState } from 'react';

const BROWSER_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

let mapsScriptPromise = null;

function loadGoogleMapsSdk(apiKey) {
    if (!apiKey) {
        return Promise.reject(new Error('No VITE_GOOGLE_MAPS_API_KEY configured.'));
    }
    if (window.google?.maps) {
        return Promise.resolve(window.google.maps);
    }
    if (mapsScriptPromise) {
        return mapsScriptPromise;
    }

    mapsScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
            apiKey
        )}&libraries=places,geometry`;
        script.async = true;
        script.defer = true;
        script.onload = () => {
            if (window.google?.maps) {
                resolve(window.google.maps);
            } else {
                reject(new Error('Google Maps SDK failed to initialize.'));
            }
        };
        script.onerror = () => reject(new Error('Failed to load Google Maps script.'));
        document.head.appendChild(script);
    });

    return mapsScriptPromise;
}

export default function HomeCollectionMap({
    editable = false,
    address = '',
    lat = null,
    lng = null,
    labOrigin = { lat: 23.7808875, lng: 90.407142, address: 'PrimeLab Central Lab' },
    encodedPolyline = '',
    externalDirectionsUrl = '',
    onLocationSelect = null
}) {
    const mapContainerRef = useRef(null);
    const autocompleteInputRef = useRef(null);
    const [sdkReady, setSdkReady] = useState(false);
    const [sdkError, setSdkError] = useState(
        BROWSER_MAPS_KEY ? '' : 'Google Maps browser key (VITE_GOOGLE_MAPS_API_KEY) is not configured.'
    );

    useEffect(() => {
        if (!BROWSER_MAPS_KEY) return;
        let active = true;
        loadGoogleMapsSdk(BROWSER_MAPS_KEY)
            .then(() => {
                if (active) setSdkReady(true);
            })
            .catch((err) => {
                if (active) setSdkError(err.message);
            });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        if (!sdkReady || !mapContainerRef.current || !window.google?.maps) return;

        const gmaps = window.google.maps;
        const hasPoint =
            lat !== null &&
            lat !== undefined &&
            lng !== null &&
            lng !== undefined &&
            Number.isFinite(Number(lat)) &&
            Number.isFinite(Number(lng));

        const center = hasPoint
            ? { lat: Number(lat), lng: Number(lng) }
            : { lat: Number(labOrigin.lat || 23.7808875), lng: Number(labOrigin.lng || 90.407142) };

        const map = new gmaps.Map(mapContainerRef.current, {
            center,
            zoom: hasPoint ? 14 : 12,
            mapTypeControl: false,
            streetViewControl: false
        });

        // Origin marker (Lab)
        new gmaps.Marker({
            position: {
                lat: Number(labOrigin.lat || 23.7808875),
                lng: Number(labOrigin.lng || 90.407142)
            },
            map,
            title: labOrigin.address || 'PrimeLab Central Lab',
            label: 'L'
        });

        let destMarker = null;
        if (hasPoint) {
            destMarker = new gmaps.Marker({
                position: center,
                map,
                title: address || 'Collection Destination',
                label: 'P'
            });
        }

        if (encodedPolyline && gmaps.geometry?.encoding) {
            const path = gmaps.geometry.encoding.decodePath(encodedPolyline);
            const routeLine = new gmaps.Polyline({
                path,
                geodesic: true,
                strokeColor: '#0f766e',
                strokeOpacity: 0.9,
                strokeWeight: 4
            });
            routeLine.setMap(map);

            const bounds = new gmaps.LatLngBounds();
            path.forEach((pt) => bounds.extend(pt));
            map.fitBounds(bounds);
        }

        if (editable && onLocationSelect) {
            map.addListener('click', (event) => {
                const nextLat = Number(event.latLng.lat().toFixed(6));
                const nextLng = Number(event.latLng.lng().toFixed(6));
                if (!destMarker) {
                    destMarker = new gmaps.Marker({ position: { lat: nextLat, lng: nextLng }, map });
                } else {
                    destMarker.setPosition({ lat: nextLat, lng: nextLng });
                }
                onLocationSelect({ lat: nextLat, lng: nextLng });
            });
        }
    }, [sdkReady, lat, lng, address, labOrigin, encodedPolyline, editable, onLocationSelect]);

    useEffect(() => {
        if (!sdkReady || !editable || !autocompleteInputRef.current || !window.google?.maps?.places) {
            return;
        }
        const autocomplete = new window.google.maps.places.Autocomplete(autocompleteInputRef.current, {
            fields: ['formatted_address', 'geometry', 'place_id']
        });
        const listener = autocomplete.addListener('place_changed', () => {
            const place = autocomplete.getPlace();
            if (!place?.geometry?.location || !onLocationSelect) return;
            onLocationSelect({
                formattedAddress: place.formatted_address || '',
                lat: Number(place.geometry.location.lat().toFixed(6)),
                lng: Number(place.geometry.location.lng().toFixed(6)),
                placeId: place.place_id || ''
            });
        });
        return () => {
            if (listener?.remove) listener.remove();
        };
    }, [sdkReady, editable, onLocationSelect]);

    if (!BROWSER_MAPS_KEY || sdkError) {
        return (
            <div className="hc-map-fallback">
                <div className="hc-map-fallback-head">
                    <strong>Interactive Map Unavailable</strong>
                    <span>{sdkError || 'Map SDK not loaded.'}</span>
                </div>
                <p className="hc-map-fallback-note">
                    You can still enter the full street address (and optional latitude/longitude)
                    to submit or manage bookings.
                </p>
                {lat !== null && lng !== null && lat !== '' && lng !== '' && (
                    <div className="hc-coord-pill">
                        Saved Coordinates: {lat}, {lng}
                    </div>
                )}
                {externalDirectionsUrl && (
                    <a
                        href={externalDirectionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pl-btn pl-btn-secondary hc-directions-link"
                    >
                        Open Directions in Google Maps ↗
                    </a>
                )}
            </div>
        );
    }

    return (
        <div className="hc-map-wrap">
            {editable && (
                <input
                    ref={autocompleteInputRef}
                    type="text"
                    className="hc-autocomplete-input"
                    placeholder="Search address via Google Places Autocomplete or click map..."
                />
            )}
            <div ref={mapContainerRef} className="hc-map-canvas" />
            {externalDirectionsUrl && (
                <div className="hc-map-footer">
                    <a
                        href={externalDirectionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pl-btn pl-btn-secondary"
                    >
                        Open Turn-by-Turn Navigation in Google Maps ↗
                    </a>
                </div>
            )}
        </div>
    );
}
