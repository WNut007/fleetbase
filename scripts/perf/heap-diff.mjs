// Compares heap snapshots: node <out-dir>. Groups objects by (type, name) and lists the groups that
// grow in BOTH intervals (0->1 and 1->2), which is what a per-switch leak looks like.
// For the top groups it also prints one retainer chain, to show who holds them.
import fs from 'node:fs';
const dir = process.argv[2] || '/out';

// Snapshots are larger than the 512 MB string limit: parse the numeric arrays straight from the bytes.
function numArray(buf, key) {
    const start = buf.indexOf(`"${key}":[`) + key.length + 4;
    const end = buf.indexOf(0x5d, start); // ]
    const out = new Uint32Array(Math.ceil((end - start) / 2) + 1);
    let n = 0, v = 0, inNum = false;
    for (let i = start; i < end; i++) {
        const c = buf[i];
        if (c >= 48 && c <= 57) { v = v * 10 + (c - 48); inNum = true; } else if (inNum) { out[n++] = v; v = 0; inNum = false; }
    }
    if (inNum) out[n++] = v;
    return out.subarray(0, n);
}
function load(file) {
    const buf = fs.readFileSync(file);
    const metaEnd = buf.indexOf('"nodes":[');
    const snapshot = JSON.parse(buf.subarray(buf.indexOf('{"snapshot":') + 12, buf.lastIndexOf('}', metaEnd) + 1).toString());
    const si = buf.indexOf('"strings":[');
    const strings = JSON.parse(buf.subarray(si + 10, buf.lastIndexOf(']') + 1).toString());
    const s = { snapshot, nodes: numArray(buf, 'nodes'), edges: numArray(buf, 'edges'), strings };
    const m = s.snapshot.meta;
    const F = m.node_fields.length, EF = m.edge_fields.length;
    const types = m.node_types[0], etypes = m.edge_types[0];
    const fi = (k) => m.node_fields.indexOf(k), ei = (k) => m.edge_fields.indexOf(k);
    return { s, F, EF, types, etypes, T: fi('type'), N: fi('name'), ID: fi('id'), SZ: fi('self_size'), EC: fi('edge_count'), ET: ei('type'), EN: ei('name_or_index'), TO: ei('to_node') };
}
function groups(h) {
    const { s, F, types, T, N, SZ } = h;
    const g = new Map();
    const nodes = s.nodes;
    for (let i = 0; i < nodes.length; i += F) {
        const type = types[nodes[i + T]];
        if (type === 'hidden' || type === 'synthetic' || type === 'number') continue;
        let name = s.strings[nodes[i + N]];
        if (type === 'string' || type === 'concatenated string' || type === 'sliced string') name = '(string)';
        else if (type === 'code') name = '(code)';
        else if (type === 'array') name = `(array ${name})`;
        else if (type === 'closure') name = `closure ${name}`;
        const key = `${type}|${name.slice(0, 90)}`;
        const v = g.get(key) || { count: 0, size: 0 };
        v.count++; v.size += nodes[i + SZ];
        g.set(key, v);
    }
    return g;
}
// Reverse edges for one snapshot, then a retainer chain from a node of the given group up to a GC root
function retainerChain(h, key, maxDepth = 14) {
    const { s, F, EF, types, etypes, T, N, EC, ET, EN, TO } = h;
    const nodes = s.nodes, edges = s.edges, n = nodes.length / F;
    const firstEdge = new Uint32Array(n + 1);
    for (let i = 0, e = 0; i < n; i++) { firstEdge[i] = e; e += nodes[i * F + EC] * EF; }
    const retainers = new Array(n);
    for (let i = 0; i < n; i++) {
        for (let e = firstEdge[i], end = e + nodes[i * F + EC] * EF; e < end; e += EF) {
            const et = etypes[edges[e + ET]];
            if (et === 'weak' || et === 'shortcut') continue;
            const to = edges[e + TO] / F;
            const name = et === 'element' || et === 'hidden' ? `[${edges[e + EN]}]` : s.strings[edges[e + EN]];
            (retainers[to] ||= []).push([i, `${et}:${name}`]);
        }
    }
    const [type, name] = key.split('|');
    const label = (i) => `${types[nodes[i * F + T]]} ${String(s.strings[nodes[i * F + N]]).slice(0, 60)}`;
    // last matching node = most recently allocated
    let start = -1;
    for (let i = n - 1; i >= 0; i--) {
        const ty = types[nodes[i * F + T]];
        let nm = s.strings[nodes[i * F + N]];
        if (ty === 'closure') nm = `closure ${nm}`;
        if (ty === type && nm.slice(0, 90) === name) { start = i; break; }
    }
    if (start < 0) return [];
    const chain = [label(start)];
    const seen = new Set([start]);
    let cur = start;
    for (let d = 0; d < maxDepth; d++) {
        const r = (retainers[cur] || []).find(([from]) => !seen.has(from) && types[nodes[from * F + T]] !== 'synthetic') || (retainers[cur] || [])[0];
        if (!r) break;
        seen.add(r[0]);
        chain.push(`  <- ${r[1]}  of  ${label(r[0])}`);
        cur = r[0];
        if (types[nodes[cur * F + T]] === 'synthetic') break;
    }
    return chain;
}

const files = [0, 1, 2].map((i) => `${dir}/heap-${i}.heapsnapshot`);
const g = [];
let last;
for (const f of files) { last = load(f); g.push(groups(last)); }
const rows = [];
for (const [key, v2] of g[2]) {
    const v0 = g[0].get(key) || { count: 0, size: 0 }, v1 = g[1].get(key) || { count: 0, size: 0 };
    const d1 = v1.count - v0.count, d2 = v2.count - v1.count;
    if (d1 > 0 && d2 > 0) rows.push({ key, d1, d2, sizeGrowthKB: Math.round((v2.size - v0.size) / 1024), total: v2.count });
}
rows.sort((a, b) => b.sizeGrowthKB - a.sizeGrowthKB);
const byCount = [...rows].sort((a, b) => b.d2 - a.d2);
const pick = [...new Set([...rows.slice(0, 6), ...rows.filter((r) => /Detached|Leaflet|Ember|Component|Map|Layer|Marker/i.test(r.key)).slice(0, 8)].map((r) => r.key))];
const chains = {};
for (const key of pick.slice(0, 10)) chains[key] = retainerChain(last, key);
const out = { totalGrowthKB: rows.reduce((a, r) => a + r.sizeGrowthKB, 0), bySize: rows.slice(0, 40), byCount: byCount.slice(0, 25), chains };
fs.writeFileSync(`${dir}/heap-diff.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ totalGrowthKB: out.totalGrowthKB, top: rows.slice(0, 12) }, null, 1));
