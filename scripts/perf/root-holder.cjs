// Follow WeakMap-key dependencies until the first non-WeakMap holder: for target T, take its ephemeron-aware path;
// if the path uses a WeakMap entry, recurse into that entry's key. Prints the tail of each step (the real holders).
const { getFullHeapFromFile } = require('/m/node_modules/@memlab/heap-analysis');
(async () => {
    const heap = await getFullHeapFromFile(process.argv[2]);
    const root = heap.getNodeById(1);
    const prev = new Map([[root.id, null]]);
    const pending = new Map();
    let queue = [root];
    const visit = (e) => { const to = e.toNode; if (prev.has(to.id)) return; prev.set(to.id, e); queue.push(to); const w = pending.get(to.id); if (w) { pending.delete(to.id); w.forEach(visit); } };
    while (queue.length) { const cur = queue; queue = []; for (const n of cur) n.forEachReference((e) => { if (e.type === 'weak') return; const m = /part of key \(.*?@(\d+)\)/.exec(String(e.name_or_index)); if (m && !prev.has(+m[1])) { (pending.get(+m[1]) || pending.set(+m[1], []).get(+m[1])).push(e); return; } visit(e); }); }
    const line = (e) => `[${e.fromNode.name.slice(0, 80)}] (${e.fromNode.type}) @${e.fromNode.id} --${String(e.name_or_index).replace(/ pair in WeakMap.*$/, '').slice(0, 100)} (${e.type})-->`;
    const chainTo = (t) => { const c = []; let id = t; while (prev.get(id)) { const e = prev.get(id); c.unshift(e); id = e.fromNode.id; } return c; };
    const props = (id) => { const n = heap.getNodeById(id), p = []; n.forEachReference((r) => { if (r.type === 'property' && p.length < 20) p.push(r.name_or_index); }); return `[${n.name}] ${p.join(', ')}`; };
    let ids = process.argv.slice(3).map(Number);
    if (process.argv[3] === "pick") {
        const pat = new RegExp(process.argv[4] || "^Detached <tr"); const found = [];
        heap.nodes.forEach((n) => { if (pat.test(n.name) && prev.has(n.id)) found.push(n.id); });
        console.log("matching reachable nodes:", found.length);
        const k = Number(process.argv[5] || 6); ids = Array.from({ length: Math.min(k, found.length) }, (_, i) => found[Math.floor((i * found.length) / k)]);
    }
    const finals = new Map();
    for (let t of ids) {
        console.log(`\n######## target @${t} ${props(t)}`);
        for (let depth = 0; depth < 12; depth++) {
            const c = chainTo(t);
            const lastWm = c.map((e) => /part of key \(.*?@(\d+)\)/.exec(String(e.name_or_index))).map((m, i) => (m ? i : -1)).filter((i) => i >= 0).pop();
            if (lastWm === undefined) { const fk = c.slice(-6).map((e) => e.fromNode.name.slice(0, 40) + "--" + String(e.name_or_index).slice(0, 40)).join(" > "); finals.set(fk, (finals.get(fk) || 0) + 1); console.log(`-- step ${depth}: strong holder path to @${t}:\n   ` + c.map(line).join('\n   ')); break; }
            const key = +/part of key \(.*?@(\d+)\)/.exec(String(c[lastWm].name_or_index))[1];
            console.log(`-- step ${depth}: @${t} held via WeakMap entry keyed by @${key} ${props(key)}; tail:\n   ` + c.slice(lastWm, lastWm + 8).map(line).join('\n   '));
            t = key;
        }
    }
    console.log('\n==== final strong holders (tail) x count'); for (const [k, v] of finals) console.log(v + "x  " + k);
})().catch((e) => { console.error(e); process.exit(1); });
