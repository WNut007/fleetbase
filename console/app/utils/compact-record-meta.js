/**
 * Compact list payloads (the live map's drivers / vehicles / places, index tables) mark a record with
 * `meta._index_resource` and put display labels in `meta`. Fleet-Ops reloads such a record before it
 * is shown in a panel or edited. Two things must hold for that to stay safe:
 *
 * - Once a record has arrived in full (any payload without the marker, e.g. that reload), a later
 *   compact payload must not replace its `meta` or mark it compact again. The live map refreshes its
 *   drivers / vehicles / places whenever the map moves, so without this a full record went back to
 *   compact, showed `_index_resource` in its metadata and could save the compact meta.
 * - The marker is never sent on save. A record only ever seen compact sends no `meta` at all (its meta
 *   is display labels, not the stored metadata), so the server keeps what it has.
 *
 * Used by the driver / vehicle / place / order serializers in app/serializers.
 */
export const INDEX_RESOURCE_MARKER = '_index_resource';

const fullRecords = new Set();

const keyFor = (modelName, id) => (id === null || id === undefined || id === '' ? null : `${modelName}:${id}`);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function isCompactPayload(hash) {
    return isPlainObject(hash?.meta) && Boolean(hash.meta[INDEX_RESOURCE_MARKER]);
}

/**
 * Called by normalize() with the raw record hash. Returns the hash to normalize.
 */
export function normalizeCompactMeta(modelName, id, hash) {
    const key = keyFor(modelName, id);
    if (!key || !isPlainObject(hash)) {
        return hash;
    }

    if (!isCompactPayload(hash)) {
        fullRecords.add(key);
        return hash;
    }

    if (fullRecords.has(key)) {
        // A full record stays full: keep its stored meta, take the fresh attributes.
        // eslint-disable-next-line no-unused-vars
        const { meta, ...attributes } = hash;
        return attributes;
    }

    return hash;
}

/**
 * Called by serialize() with the serialized JSON. Returns the JSON to send.
 */
export function stripCompactMarker(snapshot, json) {
    if (!isPlainObject(json) || !isPlainObject(json.meta) || !(INDEX_RESOURCE_MARKER in json.meta)) {
        return json;
    }

    if (!fullRecords.has(keyFor(snapshot?.modelName, snapshot?.id))) {
        delete json.meta;
        return json;
    }

    // eslint-disable-next-line no-unused-vars
    const { [INDEX_RESOURCE_MARKER]: marker, ...meta } = json.meta;
    json.meta = meta;
    return json;
}

/** Whether a full payload of this record has been seen. */
export function isFullRecord(modelName, id) {
    return fullRecords.has(keyFor(modelName, id));
}

/** Tests only. */
export function resetCompactRecords() {
    fullRecords.clear();
}
