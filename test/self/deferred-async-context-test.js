'use strict'

const test = require('tape')
const { AsyncLocalStorage } = require('async_hooks')
const { MinimalLevel } = require('../util')

// Not available in browsers
const supported = !!AsyncLocalStorage

for (const kind of ['database', 'sublevel']) {
  supported && test(`deferred operations on ${kind} run in async context of caller`, async function (t) {
    const storage = new AsyncLocalStorage()
    const calls = []
    const track = (name) => { calls.push([name, storage.getStore()]) }
    const keyEncoding = {
      name: 'tracked',
      format: 'utf8',
      encode (key) {
        track('encode')
        return key
      },
      decode: (key) => key
    }

    const run = async (fn) => {
      const root = new MinimalLevel({ encodings: { utf8: true } })
      const [opened, db] = storage.run('opener', () => {
        return [root.open(), kind === 'sublevel' ? root.sublevel('test') : root]
      })

      db.hooks.prewrite.add(() => track('prewrite'))
      db.on('write', () => track('write'))
      db.on('clear', () => track('clear'))

      t.is(db.status, 'opening', 'is deferred')
      await storage.run('caller', () => fn(db))
      await opened
      await root.close()

      return calls.splice(0)
    }

    const write = [['prewrite', 'caller'], ['encode', 'caller'], ['write', 'caller']]
    const read = [['encode', 'caller']]

    t.same(await run((db) => db.put('a', 'b', { keyEncoding })), write, 'put() ok')
    t.same(await run((db) => db.del('a', { keyEncoding })), write, 'del() ok')
    t.same(await run((db) => db.batch([{ type: 'del', key: 'a', keyEncoding }])), write, 'batch() ok')
    t.same(await run((db) => db.get('a', { keyEncoding })), read, 'get() ok')
    t.same(await run((db) => db.getMany(['a'], { keyEncoding })), read, 'getMany() ok')
    t.same(await run((db) => db.clear({ gt: 'a', keyEncoding })), [['encode', 'caller'], ['clear', 'caller']], 'clear() ok')

    t.same(await run((db) => new Promise((resolve) => {
      db.defer(() => {
        track('defer')
        resolve()
      })
    })), [['defer', 'caller']], 'defer() ok')
  })
}
