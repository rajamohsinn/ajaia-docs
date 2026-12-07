const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');

async function boot() {
  const server = createApp(':memory:').listen(0);
  const base = `http://localhost:${server.address().port}`;
  const cookieFor = async (email) => {
    const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    return r.headers.get('set-cookie').split(';')[0];
  };
  const as = async (email) => {
    const cookie = await cookieFor(email);
    return (path, method = 'GET', body) => fetch(base + path, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  };
  return { server, base, as, cookieFor };
}

test('sharing enforces access, roles, and sanitizes content', async () => {
  const { server, as } = await boot();
  try {
    const alice = await as('alice@example.com'), bob = await as('bob@example.com'), carol = await as('carol@example.com');
    const { id } = await (await alice('/api/docs', 'POST', { title: 'Plan' })).json();
    await alice(`/api/docs/${id}`, 'PATCH', { content: '<h1>Hi</h1><p><b>bold</b><script>alert(1)</script></p>' });

    assert.equal((await bob(`/api/docs/${id}`)).status, 404, 'unshared user cannot see doc');
    assert.equal((await alice(`/api/docs/${id}/share`, 'POST', { email: 'bob@example.com', role: 'view' })).status, 200);
    const seen = await (await bob(`/api/docs/${id}`)).json();
    assert.equal(seen.role, 'view');
    assert.ok(seen.content.includes('<b>bold</b>') && !seen.content.includes('script'));
    assert.equal((await bob(`/api/docs/${id}`, 'PATCH', { title: 'x' })).status, 403, 'viewer cannot edit');

    await alice(`/api/docs/${id}/share`, 'POST', { email: 'bob@example.com', role: 'edit' });
    assert.equal((await bob(`/api/docs/${id}`, 'PATCH', { title: 'Bob edit' })).status, 200);
    assert.equal((await bob(`/api/docs/${id}/share`, 'POST', { email: 'carol@example.com', role: 'view' })).status, 403, 'only owner shares');
    assert.equal((await carol(`/api/docs/${id}`)).status, 404);

    const list = await (await bob('/api/docs')).json();
    assert.equal(list.shared[0].title, 'Bob edit');
    assert.equal((await alice('/api/docs', 'POST', { title: '   ' })).status, 400, 'validation');
  } finally { server.close(); }
});

test('upload converts .txt to a doc and rejects bad types', async () => {
  const { server, base, as, cookieFor } = await boot();
  try {
    const alice = await as('alice@example.com');
    const cookie = await cookieFor('alice@example.com');
    const send = (name, text) => { const fd = new FormData(); fd.append('file', new Blob([text]), name); return fetch(base + '/api/upload', { method: 'POST', headers: { Cookie: cookie }, body: fd }); };
    const ok = await send('notes.txt', 'Line one\n\nLine <two>');
    assert.equal(ok.status, 201);
    const doc = await (await alice(`/api/docs/${(await ok.json()).id}`)).json();
    assert.equal(doc.title, 'notes');
    assert.ok(doc.content.includes('&lt;two&gt;'));
    assert.equal((await send('evil.exe', 'x')).status, 400);
  } finally { server.close(); }
});
