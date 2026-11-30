// Forward localhost ports inside the container to the host, so a browser that cannot take
// --host-resolver-rules (memlab) still sees the console under the http://localhost:4200 origin.
// CONSOLE_PORT picks the host port served as localhost:4200 (4201 = test console).
import net from 'node:net';
const map = { 4200: Number(process.env.CONSOLE_PORT || 4200), 8000: 8000, 38000: 38000 };
for (const [local, remote] of Object.entries(map)) {
    net.createServer((c) => {
        const u = net.connect(remote, 'host.docker.internal');
        c.pipe(u).pipe(c);
        c.on('error', () => u.destroy());
        u.on('error', () => c.destroy());
    }).listen(Number(local), '127.0.0.1');
}
console.log('proxy up', JSON.stringify(map));
