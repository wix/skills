'use strict';

// The way out for the headless browser: a proxy on this machine that connects only to addresses the reader
// has already checked. Without it the browser would resolve each name again by itself, and a name that
// answered with a public address for the check could answer with a private one for the connection.
// TLS passes through untouched, so the browser still verifies the site's own certificate.
const http = require('node:http');
const net = require('node:net');
const { once } = require('node:events');

// Node gives each address 250 ms by default, which a working but slow one can miss.
const CONNECT_MS = 1_000;
const portOf = (url) => Number(url.port || (url.protocol === 'https:' ? 443 : 80));

async function startPinnedProxy() {
  const pins = new Map(); // "host:port" -> [{ address, family }]
  const sockets = new Set();
  // Node's own connect, with the checked addresses in place of a new lookup.
  const target = (url) => {
    const rows = pins.get(`${url.hostname}:${portOf(url)}`);
    return rows && { host: url.hostname.replace(/^\[|\]$/g, ''), port: portOf(url), autoSelectFamily: true, autoSelectFamilyAttemptTimeout: CONNECT_MS, lookup: (_host, options, done) => (options.all ? done(null, rows) : done(null, rows[0].address, rows[0].family)) };
  };
  const server = http.createServer((request, response) => {
    let url; try { url = new URL(request.url); } catch { url = null; }
    const to = url && url.protocol === 'http:' && target(url);
    if (!to) { response.writeHead(403); response.end(); return; }
    const headers = { ...request.headers }; delete headers['proxy-connection']; delete headers['proxy-authorization'];
    const onward = http.request({ ...to, agent: false, method: request.method, path: `${url.pathname}${url.search}`, headers }, (answer) => {
      answer.on('error', () => response.destroy());
      // Node refuses to repeat some answers it accepts, such as a `Trailer` header on a plain body.
      const kept = answer.rawHeaders.filter((_, index, all) => !/^trailer$/i.test(all[index - (index % 2)]));
      try { response.writeHead(answer.statusCode, answer.statusMessage, kept); } catch { onward.destroy(); response.destroy(); return; }
      answer.pipe(response);
    });
    onward.on('error', () => response.destroy());
    response.on('close', () => onward.destroy());
    request.pipe(onward);
  });
  server.on('connect', (request, client, head) => {
    client.on('error', () => client.destroy());
    let url; try { url = new URL(`https://${request.url}`); } catch { url = null; }
    const to = url && target(url);
    if (!to) { client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const onward = net.connect(to); let joined = false; sockets.add(onward);
    onward.on('connect', () => { joined = true; client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) onward.write(head); onward.pipe(client); client.pipe(onward); });
    onward.on('error', () => { if (joined) client.destroy(); else client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); });
    onward.on('close', () => { sockets.delete(onward); client.end(); });
    client.on('close', () => onward.destroy());
  });
  server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return {
    server: `http://127.0.0.1:${server.address().port}`,
    pin: (url, rows) => pins.set(`${url.hostname}:${portOf(url)}`, rows),
    close: () => new Promise((resolve) => { server.close(resolve); for (const socket of sockets) socket.destroy(); }),
  };
}

module.exports = { startPinnedProxy };
