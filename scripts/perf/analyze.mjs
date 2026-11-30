// Summarises the traces in a directory: main-thread time by kind (script, style, layout, GC, paint...)
// and the JS functions with the most self and total time. Usage: node analyze.mjs <dir>
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '.';
const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, Math.round(v)]);
const out = {};

for (const file of fs.readdirSync(dir).filter((f) => f.startsWith('trace-') && f.endsWith('.json'))) {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const events = raw.traceEvents ?? raw;
    // The renderer main thread of the page
    const mains = events.filter((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
    const byThread = new Map();
    for (const m of mains) byThread.set(`${m.pid}:${m.tid}`, 0);
    for (const e of events) if (e.ph === 'X' && byThread.has(`${e.pid}:${e.tid}`)) byThread.set(`${e.pid}:${e.tid}`, byThread.get(`${e.pid}:${e.tid}`) + (e.dur || 0));
    const mainKey = top(byThread, 1)[0]?.[0];
    const [pid, tid] = mainKey.split(':').map(Number);
    const main = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === 'X' && e.dur > 0).sort((a, b) => a.ts - b.ts || b.dur - a.dur);

    // Self time per event name (nested X events)
    const self = new Map();
    const stack = [];
    let start = Infinity, end = 0, longestTask = 0;
    for (const e of main) {
        while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) stack.pop();
        if (stack.length) self.set(stack.at(-1).name, (self.get(stack.at(-1).name) || 0) - e.dur / 1000);
        self.set(e.name, (self.get(e.name) || 0) + e.dur / 1000);
        if (e.name === 'RunTask') longestTask = Math.max(longestTask, e.dur / 1000);
        start = Math.min(start, e.ts); end = Math.max(end, e.ts + e.dur);
        stack.push(e);
    }

    // JS sampling profile
    const nodes = new Map(), selfFn = new Map(), totalFn = new Map(), byFile = new Map();
    for (const e of events.filter((e) => e.name === 'ProfileChunk' && e.pid === pid)) {
        const p = e.args.data.cpuProfile || {};
        for (const n of p.nodes || []) nodes.set(n.id, n);
        const samples = p.samples || [], deltas = e.args.data.timeDeltas || [];
        samples.forEach((id, i) => {
            const ms = (deltas[i + 1] ?? deltas[i] ?? 0) / 1000;
            const n = nodes.get(id);
            if (!n) return;
            const label = (x) => `${x.callFrame.functionName || '(anonymous)'} ${path.basename(x.callFrame.url || '')}:${x.callFrame.lineNumber + 1}`;
            selfFn.set(label(n), (selfFn.get(label(n)) || 0) + ms);
            const f = path.basename(n.callFrame.url || '') || n.callFrame.functionName;
            byFile.set(f, (byFile.get(f) || 0) + ms);
            const seen = new Set();
            for (let x = n; x; x = x.parent && nodes.get(x.parent)) {
                const l = label(x);
                if (!seen.has(l)) { seen.add(l); totalFn.set(l, (totalFn.get(l) || 0) + ms); }
            }
        });
    }
    out[file] = {
        wallMs: Math.round((end - start) / 1000),
        longestTaskMs: Math.round(longestTask),
        mainThreadByKind: top(self, 18),
        jsSelfByFile: top(byFile, 10),
        jsSelf: top(selfFn, 25),
        jsTotal: top(totalFn, 40),
    };
}
fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(out, null, 1));
for (const [f, s] of Object.entries(out)) {
    console.log(`\n== ${f}: wall ${s.wallMs} ms, longest task ${s.longestTaskMs} ms`);
    console.log('  by kind:', s.mainThreadByKind.slice(0, 10).map(([k, v]) => `${k} ${v}`).join(' | '));
}
