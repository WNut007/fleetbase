// Shortest GC-root path to each target id with real ephemeron semantics: a WeakMap value edge is followed
// only once its key is reachable. Prints the chain, and for every WeakMap hop which key kept it alive.
const { getFullHeapFromFile } = require('/m/node_modules/@memlab/heap-analysis');
(async () => {
    const heap = await getFullHeapFromFile(process.argv[2]);
    const targets = process.argv.slice(3).map(Number);
    const root = heap.getNodeById(1) || heap.nodes.get(0);
    const prev = new Map([[root.id, null]]);
    const pending = new Map(); // keyId -> [edge]
    let queue = [root];
    const visit = (e) => { const to = e.toNode; if (prev.has(to.id)) return; prev.set(to.id, e); queue.push(to); const waiting = pending.get(to.id); if (waiting) { pending.delete(to.id); for (const w of waiting) visit(w); } };
    while (queue.length) {
        const cur = queue; queue = [];
        for (const n of cur) n.forEachReference((e) => {
            if (e.type === 'weak') return;
            const m = /part of key \(.*?@(\d+)\)/.exec(String(e.name_or_index));
            if (m) { const k = Number(m[1]); if (!prev.has(k)) { (pending.get(k) || pending.set(k, []).get(k)).push(e); return; } }
            visit(e);
        });
    }
    const line = (e) => `[${e.fromNode.name.slice(0, 70)}] (${e.fromNode.type}) @${e.fromNode.id} --${String(e.name_or_index).slice(0, 110)} (${e.type})-->`;
    const chainTo = (t) => { const c = []; let id = t; while (prev.get(id)) { const e = prev.get(id); c.unshift(e); id = e.fromNode.id; } return c; };
    for (const t of targets) {
        if (!prev.has(t)) { console.log(`\n### @${t}: unreachable`); continue; }
        const c = chainTo(t);
        console.log(`\n### path to @${t} (${c.length} hops)\n` + c.map(line).join('\n'));
        for (const e of c) {
            const m = /part of key \((.*?) @(\d+)\)/.exec(String(e.name_or_index));
            if (m) { const k = Number(m[2]); const kn = heap.getNodeById(k); const props = []; kn.forEachReference((r) => { if (r.type === 'property' && props.length < 25) props.push(r.name_or_index); }); console.log(`\n  -- WeakMap key @${k} [${m[1]}] props: ${props.join(', ')}\n  key path:\n    ` + chainTo(k).map(line).join('\n    ')); }
        }
    }
})().catch((e) => { console.error(e); process.exit(1); });
