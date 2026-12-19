// Google Maps Platform server integration using current Routes API v2 & Geocoding API.
// Never exposes GOOGLE_MAPS_SERVER_API_KEY to the frontend and never fabricates distances or times.
const { computeOsmRoute } = require('./osmRoutingService');
const DEFAULT_ORIGIN = {
    address: process.env.LAB_ORIGIN_ADDRESS || 'PrimeLab Central Diagnostic Lab, Dhaka',
    lat: Number(process.env.LAB_ORIGIN_LAT || 23.7808875),
    lng: Number(process.env.LAB_ORIGIN_LNG || 90.407142)
};

function getServerApiKey() {
    return String(process.env.GOOGLE_MAPS_SERVER_API_KEY || '').trim();
}

function getLabOrigin() {
    return {
        address: DEFAULT_ORIGIN.address,
        lat: Number.isFinite(DEFAULT_ORIGIN.lat) ? DEFAULT_ORIGIN.lat : 23.7808875,
        lng: Number.isFinite(DEFAULT_ORIGIN.lng) ? DEFAULT_ORIGIN.lng : 90.407142
    };
}

function buildExternalDirectionsUrl({ destinationAddress, destinationLat, destinationLng }) {
    const origin = getLabOrigin();
    const destParam =
        Number.isFinite(Number(destinationLat)) &&
        Number.isFinite(Number(destinationLng)) &&
        destinationLat !== null &&
        destinationLng !== null
            ? `${Number(destinationLat)},${Number(destinationLng)}`
            : String(destinationAddress || '').trim();

    if (!destParam) {
        return '';
    }

    const params = new URLSearchParams({
        api: '1',
        origin: `${origin.lat},${origin.lng}`,
        destination: destParam,
        travelmode: 'driving'
    });
    return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function formatDistance(meters) {
    if (!Number.isFinite(meters)) return '';
    if (meters < 1000) return `${Math.round(meters)} m`;
    return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(durationStr) {
    if (!durationStr) return { seconds: null, text: '' };
    const seconds = Number(String(durationStr).replace(/s$/i, ''));
    if (!Number.isFinite(seconds)) return { seconds: null, text: '' };
    const totalMinutes = Math.max(1, Math.round(seconds / 60));
    if (totalMinutes < 60) return { seconds, text: `${totalMinutes} min` };
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    return { seconds, text: mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr` };
}

async function geocodeAddress(addressText) {
    const apiKey = getServerApiKey();
    const clean = String(addressText || '').trim();
    if (!apiKey || !clean) {
        return {
            available: false,
            reason: !apiKey
                ? 'GOOGLE_MAPS_SERVER_API_KEY is not configured.'
                : 'Address is empty.'
        };
    }

    try {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
            clean
        )}&key=${encodeURIComponent(apiKey)}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
        const json = await response.json();

        if (json.status !== 'OK' || !json.results?.length) {
            return {
                available: false,
                reason: `Geocoding unavailable (${json.status || 'No match'}).`
            };
        }

        const first = json.results[0];
        return {
            available: true,
            lat: first.geometry?.location?.lat ?? null,
            lng: first.geometry?.location?.lng ?? null,
            formattedAddress: first.formatted_address || clean,
            placeId: first.place_id || ''
        };
    } catch (error) {
        return { available: false, reason: `Geocoding request failed: ${error.message}` };
    }
}

/**
 * Computes a driving route from PrimeLab Central Lab to the patient's collection point
 * via Google Maps Routes API v2. Never fabricates distance or travel duration on failure.
 */
async function computeDrivingRoute({ destinationAddress, destinationLat, destinationLng }) {
    const origin = getLabOrigin();
    const externalDirectionsUrl = buildExternalDirectionsUrl({
        destinationAddress,
        destinationLat,
        destinationLng
    });
    const apiKey = getServerApiKey();
    if ((process.env.MAP_PROVIDER || 'osm') === 'osm') {
    return computeOsmRoute({
        origin,
        destinationLat,
        destinationLng,
        externalDirectionsUrl
    });
}

    if (!apiKey) {
        return {
            available: false,
            originAddress: origin.address,
            reason: 'Google Maps server API key (GOOGLE_MAPS_SERVER_API_KEY) is not configured. Use the external Google Maps link for turn-by-turn navigation.',
            externalDirectionsUrl
        };
    }

    const hasCoords =
        destinationLat !== null &&
        destinationLat !== undefined &&
        destinationLng !== null &&
        destinationLng !== undefined &&
        Number.isFinite(Number(destinationLat)) &&
        Number.isFinite(Number(destinationLng));

    const destinationPayload = hasCoords
        ? {
              location: {
                  latLng: { latitude: Number(destinationLat), longitude: Number(destinationLng) }
              }
          }
        : { address: String(destinationAddress || '').trim() };

    if (!hasCoords && !destinationPayload.address) {
        return {
            available: false,
            originAddress: origin.address,
            reason: 'Destination address or coordinates are required to compute a route.',
            externalDirectionsUrl
        };
    }

    try {
        const response = await fetch(
            'https://routes.googleapis.com/directions/v2:computeRoutes',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Goog-Api-Key': apiKey,
                    'X-Goog-FieldMask':
                        'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline'
                },
                body: JSON.stringify({
                    origin: {
                        location: {
                            latLng: { latitude: origin.lat, longitude: origin.lng }
                        }
                    },
                    destination: destinationPayload,
                    travelMode: 'DRIVE',
                    routingPreference: 'TRAFFIC_AWARE'
                }),
                signal: AbortSignal.timeout(8000)
            }
        );

        const data = await response.json();
        if (!response.ok || !data.routes?.length) {
            return {
                available: false,
                originAddress: origin.address,
                reason:
                    data.error?.message ||
                    'No driving route returned by Google Maps Routes API.',
                externalDirectionsUrl
            };
        }

        const route = data.routes[0];
        const duration = formatDuration(route.duration);
        const distanceMeters = Number.isFinite(route.distanceMeters)
            ? route.distanceMeters
            : null;

        return {
            available: true,
            originAddress: origin.address,
            distanceMeters,
            distanceText: formatDistance(distanceMeters),
            durationSeconds: duration.seconds,
            durationText: duration.text,
            encodedPolyline: route.polyline?.encodedPolyline || '',
            calculatedAt: new Date(),
            externalDirectionsUrl
        };
    } catch (error) {
        return {
            available: false,
            originAddress: origin.address,
            reason: `Route calculation failed: ${error.message}`,
            externalDirectionsUrl
        };
    }
}

module.exports = {
    getServerApiKey,
    getLabOrigin,
    buildExternalDirectionsUrl,
    geocodeAddress,
    computeDrivingRoute
};
