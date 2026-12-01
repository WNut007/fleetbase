import VehicleSerializer from '@fleetbase/fleetops-data/serializers/vehicle';
import { normalizeCompactMeta, stripCompactMarker } from '../utils/compact-record-meta';

/**
 * fleetops-data's vehicle serializer + compact-payload handling (utils/compact-record-meta): a full
 * vehicle keeps its meta when a compact list payload arrives, and the index-resource marker is never saved.
 */
export default class AppVehicleSerializer extends VehicleSerializer {
    normalize(modelClass, hash, prop) {
        return super.normalize(modelClass, normalizeCompactMeta(modelClass.modelName, this.extractId(modelClass, hash ?? {}), hash), prop);
    }

    serialize(snapshot, options) {
        return stripCompactMarker(snapshot, super.serialize(snapshot, options));
    }
}
