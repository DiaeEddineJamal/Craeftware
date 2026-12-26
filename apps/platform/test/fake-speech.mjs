/* A pretend speech engine for the tests (server/speech-worker.ts): it "hears" how long the sound was. */
process.on('message', (m) => {
  if (m.samples.byteLength === 4) process.exit(3);
  if (m.samples.byteLength === 6) return process.send({ id: m.id, error: 'boom' });
  process.send({ id: m.id, text: `${m.kind} ${m.language || 'auto'} ${m.samples.byteLength / 2}` });
});
process.on('disconnect', () => process.exit());
