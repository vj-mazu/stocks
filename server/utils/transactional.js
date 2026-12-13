/**
 * Request-scoped database transactions ("atomic" routes).
 *
 * Problem this solves:
 *   Many write endpoints read state, decide, then write several tables with
 *   separate queries. A double click, a network retry or two users acting on
 *   the same lot could interleave those steps, causing duplicate rows, lost
 *   updates or half-saved records.
 *
 * How it works:
 *   - Sequelize is told to use an AsyncLocalStorage-based "CLS" namespace.
 *   - Auto-joining is OFF everywhere except inside `atomic(...)` handlers, so
 *     existing code paths behave exactly as before.
 *   - Inside `atomic(...)` every Sequelize query made by the handler (and by
 *     any service/repository it calls) automatically runs in ONE transaction.
 *   - The handler's response is held back until the transaction commits.
 *     A 4xx/5xx response or a thrown error rolls everything back.
 *   - `lockSampleEntry(id)` takes a row lock (SELECT ... FOR UPDATE) so two
 *     requests for the same sample entry run one after the other, never mixed.
 */

const { AsyncLocalStorage, AsyncResource } = require('async_hooks');

const als = new AsyncLocalStorage();
const AUTO_JOIN = '__autoJoin';

// Minimal cls-hooked compatible namespace used by Sequelize.useCLS().
const namespace = {
  run(fn) {
    const parent = als.getStore();
    const store = new Map();
    if (parent && parent.get(AUTO_JOIN)) store.set(AUTO_JOIN, true);
    return als.run(store, () => fn(store));
  },
  get(key) {
    const store = als.getStore();
    if (!store) return undefined;
    // Only hand the transaction to queries that asked for auto-join (atomic routes).
    if (key === 'transaction' && !store.get(AUTO_JOIN)) return undefined;
    return store.get(key);
  },
  set(key, value) {
    const store = als.getStore();
    if (store) store.set(key, value);
  },
  bind(fn) {
    return AsyncResource.bind(fn);
  }
};

/**
 * Must be called with the Sequelize class BEFORE any instance is created,
 * and with the instance afterwards (see config/database.js).
 */
function installTransactionalSupport(SequelizeClass) {
  SequelizeClass.useCLS(namespace);
}

/**
 * Make nested sequelize.transaction() calls inside an atomic scope become
 * SAVEPOINTs of the outer transaction instead of separate connections
 * (a separate connection would deadlock on rows the outer transaction locked).
 */
function patchNestedTransactions(sequelize) {
  const original = sequelize.transaction.bind(sequelize);
  sequelize.transaction = function patchedTransaction(options, autoCallback) {
    const store = als.getStore();
    const active = store && store.get(AUTO_JOIN) ? store.get('transaction') : null;
    if (active && !active.finished) {
      if (typeof options === 'function') {
        autoCallback = options;
        options = {};
      }
      options = { ...(options || {}) };
      if (options.transaction === undefined) options.transaction = active;
      return autoCallback ? original(options, autoCallback) : original(options);
    }
    return original(options, autoCallback);
  };
}

class ResponseRollback extends Error {}

/**
 * Wrap an Express handler so all of its DB work is one transaction.
 *
 * @param {Function} handler  async (req, res, next) => {...}
 * @param {Object}   [opts]
 * @param {Function} [opts.afterCommit] run after a successful commit (e.g. cache invalidation)
 */
function atomic(handler, opts = {}) {
  return async function atomicRoute(req, res, next) {
    const { sequelize } = require('../config/database');

    // Hold back the response until we know whether to commit or roll back.
    const realStatus = res.status.bind(res);
    const realJson = res.json.bind(res);
    const realSend = res.send.bind(res);
    let pending = null; // { kind, body }
    let statusCode = 200;

    res.status = (code) => { statusCode = code; return res; };
    res.json = (body) => { if (!pending) pending = { kind: 'json', body }; return res; };
    res.send = (body) => { if (!pending) pending = { kind: 'send', body }; return res; };

    const restore = () => {
      res.status = realStatus;
      res.json = realJson;
      res.send = realSend;
    };
    const flush = () => {
      restore();
      if (res.headersSent) return;
      if (!pending) {
        realStatus(statusCode).end();
        return;
      }
      realStatus(statusCode);
      if (pending.kind === 'json') realJson(pending.body);
      else realSend(pending.body);
    };

    const store = new Map([[AUTO_JOIN, true]]);
    try {
      await als.run(store, () => sequelize.transaction(async () => {
        await handler(req, res, next);
        if (statusCode >= 400) throw new ResponseRollback();
      }));
      if (typeof opts.afterCommit === 'function') {
        try { opts.afterCommit(req); } catch (e) { console.error('afterCommit hook failed:', e.message); }
      }
      flush();
    } catch (error) {
      if (error instanceof ResponseRollback) {
        flush(); // handler's own 4xx/5xx response; changes were rolled back
        return;
      }
      restore();
      console.error(`Atomic route failed (${req.method} ${req.originalUrl}):`, error);
      if (!res.headersSent) {
        const isLock = error && (error.original?.code === '55P03' || error.original?.code === '40P01');
        res.status(isLock ? 409 : 500).json({
          error: isLock
            ? 'This record is being changed by someone else right now. Please try again.'
            : 'Save failed. Nothing was changed. Please try again.'
        });
      }
    }
  };
}

/** True when the current code is running inside an atomic() transaction. */
function inAtomicScope() {
  const store = als.getStore();
  return Boolean(store && store.get(AUTO_JOIN) && store.get('transaction'));
}

/**
 * Lock one sample entry row for the rest of the current atomic transaction.
 * Concurrent requests for the same entry wait here and then see fresh data.
 */
async function lockSampleEntry(sampleEntryId) {
  if (!sampleEntryId || !inAtomicScope()) return;
  const { sequelize } = require('../config/database');
  await sequelize.query('SELECT id FROM sample_entries WHERE id = :id FOR UPDATE', {
    replacements: { id: sampleEntryId }
  });
}

const LOCKABLE_TABLES = new Set(['sample_entries', 'arrivals', 'physical_inspections', 'sample_entry_offerings']);

/** Lock any one row (by primary key id) for the rest of the current atomic transaction. */
async function lockRow(table, id) {
  if (!id || !inAtomicScope()) return;
  if (!LOCKABLE_TABLES.has(table)) throw new Error(`lockRow: table not allowed: ${table}`);
  const { sequelize } = require('../config/database');
  await sequelize.query(`SELECT id FROM ${table} WHERE id = :id FOR UPDATE`, { replacements: { id } });
}

/** Express middleware form of lockSampleEntry for routes with :id. Use after atomic() starts. */
function withSampleEntryLock(handler, paramName = 'id') {
  return async (req, res, next) => {
    await lockSampleEntry(req.params[paramName]);
    return handler(req, res, next);
  };
}

/**
 * Run an OPTIONAL step whose failure is caught and ignored by the caller.
 * Inside an atomic transaction a failed SQL statement would poison the whole
 * transaction ("current transaction is aborted"), so the step runs inside a
 * SAVEPOINT: if it fails, only the step is undone. Outside atomic scope it
 * simply runs the function.
 */
async function savepoint(fn) {
  if (!inAtomicScope()) return fn();
  const { sequelize } = require('../config/database');
  return sequelize.transaction(() => fn());
}

/**
 * Run an Express-style middleware (e.g. multer) as a promise.
 * Resolves with the error (or null) instead of throwing, so callers can answer 400.
 */
function runMiddleware(middleware, req, res) {
  return new Promise((resolve) => {
    middleware(req, res, (err) => resolve(err || null));
  });
}

module.exports = {
  installTransactionalSupport,
  patchNestedTransactions,
  atomic,
  inAtomicScope,
  lockSampleEntry,
  lockRow,
  withSampleEntryLock,
  savepoint,
  runMiddleware
};
