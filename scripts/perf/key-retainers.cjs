// For node ids given, print their property names and shortest GC-root path (memlab pathEdge).
const { getFullHeapFromFile } = require('/m/node_modules/@memlab/heap-analysis');
(async () => {
    const heap = await getFullHeapFromFile(process.argv[2]);
    for (const id of process.argv.slice(3).map(Number)) {
        const n = heap.getNodeById(id);
        if (!n) { console.log('no node', id); continue; }
        const props = [];
        n.forEachReference((e) => { if (e.type === 'property' && props.length < 60) props.push(e.name_or_index); });
        console.log(`\n### @${id} [${n.name}] (${n.type}) self=${n.self_size} retained=${n.retainedSize}\nprops: ${props.join(', ')}`);
        const ctor = n.getReferenceNode('constructor') || n.getReferenceNode('__proto__')?.getReferenceNode('constructor');
        if (ctor) console.log('constructor:', ctor.name);
        const chain = []; let cur = n, g = 0;
        while (cur && cur.pathEdge && g++ < 40) { const e = cur.pathEdge; chain.unshift(`[${e.fromNode.name.slice(0, 60)}] (${e.fromNode.type}) @${e.fromNode.id} --${String(e.name_or_index).slice(0, 90)} (${e.type})-->`); cur = e.fromNode; }
        console.log(chain.join('\n') + `\n  [target] @${id}`);
        // Non-weak referrers, to see every holder (not only the shortest path)
        const refs = [];
        n.forEachReferrer((e) => { if (e.type !== 'weak' && refs.length < 25) refs.push(`<-${e.name_or_index} (${e.type}) [${e.fromNode.name.slice(0, 50)}] @${e.fromNode.id}`); });
        console.log('referrers:\n  ' + refs.join('\n  '));
    }
})().catch((e) => { console.error(e); process.exit(1); });
