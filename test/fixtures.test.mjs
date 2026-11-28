import assert from 'node:assert/strict';
import test from 'node:test';
import { readRecords, startPeer } from '../local/peer.mjs';

import { verify, createHash } from 'node:crypto';
import { readObject } from '../local/peer.mjs';

test('签名发布、可读的 HLS 对象和独立镜像视图', { timeout: 4000 }, async t => {
  const data = await readRecords();
  const media = data.announcements.map(record => {
    assert.equal(verify(null, Buffer.from(record.body), data.publicKey, Buffer.from(record.signature, 'base64')), true);
    return JSON.parse(record.body);
  });
  for (const release of media.filter(record => record.kind === 'release')) {
    const stem = 'e' + release.encodeEpoch + '-' + release.track + '-';
    for (const [file, digest] of [['init.mp4', release.mapDigest], ...release.segments.map(segment => [
      'f' + segment.sequence + '.m4s', segment.digest])]) {
      const raw = await readObject(stem + file);
      assert.equal(createHash('sha256').update(raw).digest('hex'), digest);
      assert.ok(raw.includes(Buffer.from(file.endsWith('mp4') ? 'moov' : 'moof')));
    }
  }
  const ridge = await startPeer({ peer: 'ridge', view: 'start' });
  const plain = await startPeer({ peer: 'plain', view: 'drift' });
  t.after(() => Promise.all([ridge.close(), plain.close()]));
  const master = await fetch(ridge.base + '/live.m3u8');
  assert.match(await master.text(), /URI="\/a.m3u8"/);
  const list = await fetch(plain.base + '/v.m3u8');
  const playlist = await list.text();
  assert.match(playlist, /#EXT-X-MAP:URI="\/cache\/v\/init.mp4"/);
  const mirrored = Buffer.from(await (await fetch(plain.base + '/cache/v/f1.m4s')).arrayBuffer());
  assert.deepEqual(mirrored, await readObject('e2-v-f1.m4s'));
  const waiting = fetch(ridge.base + '/v/f1.m4s');
  for (;;) {
    const received = await (await fetch(ridge.base + '/observations')).json();
    if (received.some(item => item.path === '/v/f1.m4s')) break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  ridge.release('/v/f1.m4s');
  assert.deepEqual(Buffer.from(await (await waiting).arrayBuffer()), await readObject('e1-v-f1.m4s'));
  assert.ok(media.some(record => record.kind === 'withdraw' && record.from === 1 && record.until === 2));
});
