// Tiny in-process pub/sub that feeds Server-Sent Events.
// Single-instance only: to scale out, replace this with Redis pub/sub.
const channels = new Map(); // channel -> Set<res>

export function publish(channel, event, data = {}) {
  const subs = channels.get(channel);
  if (!subs) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of subs) res.write(payload);
}

export function subscribe(req, res, channel) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write(`event: ready\ndata: {}\n\n`);

  if (!channels.has(channel)) channels.set(channel, new Set());
  channels.get(channel).add(res);

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(heartbeat);
    const subs = channels.get(channel);
    if (subs) {
      subs.delete(res);
      if (subs.size === 0) channels.delete(channel);
    }
  });
}
