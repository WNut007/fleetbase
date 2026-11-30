// Print GC-root paths of every L.Map in a heap snapshot except the newest (current) one.
// Run in a container with memlab installed: node map-retainers.cjs <file.heapsnapshot>
const { getFullHeapFromFile } = require('/m/node_modules/@memlab/heap-analysis');
(async () => {
    const heap = await getFullHeapFromFile(process.argv[2]);
    const maps = [];
    heap.nodes.forEach((n) => {
        if (n.type !== 'object') return;
        if (n.getReferenceNode('_panes') && n.getReferenceNode('_container') && n.getReferenceNode('_handlers')) {
            const idNode = n.getReferenceNode('_leaflet_id');
            maps.push({ n, lid: idNode ? idNode.name : '?', retained: n.retainedSize });
        }
    });
    console.log(`L.Map instances: ${maps.length}`, maps.map((m) => `#${m.n.id} lid=${m.lid} retained=${(m.retained / 1048576).toFixed(1)}MB`).join(', '));
    const seen = new Map();
    for (const { n } of maps) {
        const chain = [];
        let cur = n, guard = 0;
        while (cur && cur.pathEdge && guard++ < 60) {
            const e = cur.pathEdge;
            chain.unshift(`[${e.fromNode.name.slice(0, 50)}] (${e.fromNode.type}) @${e.fromNode.id} --${String(e.name_or_index).slice(0, 80)} (${e.type})-->`);
            cur = e.fromNode;
        }
        const key = chain.map((l) => l.replace(/@\d+/g, '')).join('\n');
        seen.set(key, (seen.get(key) || []).concat(n.id));
        console.log(`\n=== map @${n.id} (dominator @${n.dominatorNode?.id} ${n.dominatorNode?.name?.slice(0, 40)})\n` + chain.join('\n') + `\n  [L.Map] @${n.id}`);
    }
})().catch((e) => { console.error(e); process.exit(1); });
