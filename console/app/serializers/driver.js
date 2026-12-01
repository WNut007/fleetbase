import DriverSerializer from '@fleetbase/fleetops-data/serializers/driver';
import { normalizeCompactMeta, stripCompactMarker } from '../utils/compact-record-meta';

/**
 * fleetops-data's driver serializer + compact-payload handling (utils/compact-record-meta): a full
 * driver keeps its meta when a compact list payload arrives, and the index-resource marker is never saved.
 */
export default class AppDriverSerializer extends DriverSerializer {
    normalize(modelClass, hash, prop) {
        return super.normalize(modelClass, normalizeCompactMeta(modelClass.modelName, this.extractId(modelClass, hash ?? {}), hash), prop);
    }

    serialize(snapshot, options) {
        return stripCompactMarker(snapshot, super.serialize(snapshot, options));
    }
}
