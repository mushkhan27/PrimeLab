
async function computeOsmRoute({
    origin,
    destinationLat,
    destinationLng,
    externalDirectionsUrl
}) {
    const fallback = {
        available: false,
        originAddress: origin.address,
        externalDirectionsUrl
    };

    const lat = Number(destinationLat);
    const lng = Number(destinationLng);

    if (
        destinationLat == null ||
        destinationLng == null ||
        destinationLat === '' ||
        destinationLng === '' ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180
    ) {
        return {
            ...fallback,
            reason: 'Please select a collection location on the map first.'
        };
    }

    try {
        const coordinates =
            `${origin.lng},${origin.lat};${lng},${lat}`;

        const url =
            `https://router.project-osrm.org/route/v1/driving/${coordinates}` +
            '?overview=full&geometries=polyline&steps=false';

        const response = await fetch(url, {
            signal: AbortSignal.timeout(15000)
        });

        const data = await response.json();

        if (!response.ok || data.code !== 'Ok' || !data.routes?.length) {
            return {
                ...fallback,
                reason: 'No driving route found by OSRM.'
            };
        }

        const route = data.routes[0];

        return {
            available: true,
            originAddress: origin.address,
            distanceMeters: route.distance,
            distanceText: `${(route.distance / 1000).toFixed(1)} km`,
            durationSeconds: route.duration,
            durationText: `${Math.max(1, Math.round(route.duration / 60))} min`,
            encodedPolyline: route.geometry,
            calculatedAt: new Date(),
            externalDirectionsUrl
        };

    } catch {
        return {
            ...fallback,
            reason: 'OSRM routing service unavailable. Please try again later.'
        };
    }
}

module.exports = { computeOsmRoute };
