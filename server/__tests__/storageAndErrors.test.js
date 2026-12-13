const express = require('express');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

describe('photo storage (against a small fake S3 server)', () => {
  const store = new Map();
  let server;
  let storage;

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      const key = req.url.split('?')[0];
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (req.method === 'PUT') { store.set(key, Buffer.concat(chunks)); return res.end(); }
        if (req.method === 'DELETE') { store.delete(key); res.statusCode = 204; return res.end(); }
        if (store.has(key)) { res.setHeader('Content-Type', 'image/jpeg'); return res.end(store.get(key)); }
        res.statusCode = 404;
        res.end('<Error><Code>NoSuchKey</Code></Error>');
      });
    }).listen(0, () => {
      Object.assign(process.env, {
        STORAGE_BUCKET: 'photos',
        STORAGE_ENDPOINT: `http://127.0.0.1:${server.address().port}`,
        STORAGE_ACCESS_KEY_ID: 'x',
        STORAGE_SECRET_ACCESS_KEY: 'y'
      });
      storage = require('../services/objectStorage');
      done();
    });
  });

  afterAll((done) => {
    delete process.env.STORAGE_BUCKET;
    server.close(done);
  });

  test('upload, read back, delete', async () => {
    const file = path.join(os.tmpdir(), `photo-${process.pid}.jpg`);
    fs.writeFileSync(file, 'picture-bytes');
    await storage.putFile('sample-entries/a.jpg', file, 'image/jpeg');
    fs.unlinkSync(file);

    const app = express();
    app.use('/uploads', storage.serveFromStorage, (req, res) => res.status(404).end());

    const found = await request(app).get('/uploads/sample-entries/a.jpg');
    expect(found.status).toBe(200);
    expect(found.body.toString()).toBe('picture-bytes');

    await storage.removeFile('sample-entries/a.jpg');
    expect((await request(app).get('/uploads/sample-entries/a.jpg')).status).toBe(404);
  });
});

describe('server errors in production', () => {
  const { hideServerErrors } = require('../middleware/hideServerErrors');
  const app = express();
  app.use(hideServerErrors);
  app.get('/boom', (req, res) => res.status(500).json({ error: 'relation "secret_table" does not exist' }));
  app.get('/bad', (req, res) => res.status(400).json({ error: 'Moisture is required' }));

  const before = process.env.NODE_ENV;
  beforeAll(() => { process.env.NODE_ENV = 'production'; });
  afterAll(() => { process.env.NODE_ENV = before; });

  test('hides 500 details but keeps 400 messages', async () => {
    expect((await request(app).get('/boom')).body.error).not.toMatch(/secret_table/);
    expect((await request(app).get('/bad')).body.error).toBe('Moisture is required');
  });
});
