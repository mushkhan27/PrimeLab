import GoogleCollectionMap from './GoogleCollectionMap';
import OpenStreetMapView from './OpenStreetMapView';

export default function HomeCollectionMap(props) {
    const provider =
        import.meta.env.VITE_MAP_PROVIDER || 'osm';

    if (provider === 'google') {
        return <GoogleCollectionMap {...props} />;
    }

    return <OpenStreetMapView {...props} />;
}