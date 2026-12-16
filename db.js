// Lucrătorul bazei de date: SQLite (WebAssembly, sqlite.org) peste memoria privată a browserului (OPFS, „opfs-sahpool”).
// Setul de cărți se copiază o dată aici, din fișierul ales; apoi totul merge fără internet.
import { t as sqlite3InitModule } from './sqlite/sqlite3.mjs';

const NUME = '/carti.sqlite';
let sqlite3, pool, db;

async function porneste() {
  if (pool) return;
  sqlite3 = await sqlite3InitModule({ print() {}, printErr() {} });
  pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'biblioteca', initialCapacity: 4 });
}

function deschide() {
  if (db) return true;
  if (!pool.getFileNames().includes(NUME)) return false;
  db = new pool.OpfsSAHPoolDb(NUME);
  return true;
}

function inchide() {
  if (db) { db.close(); db = null; }
}

const randuri = (sql, bind) => db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });

onmessage = async (e) => {
  const { id, op, sql, par, fisier } = e.data;
  try {
    await porneste();
    let r;
    if (op === 'stare') {
      r = deschide() ? { are: true, meta: Object.fromEntries(randuri('SELECT cheie, valoare FROM meta').map((x) => [x.cheie, x.valoare])) } : { are: false };
    } else if (op === 'importa') {
      inchide();
      const cititor = fisier.stream().getReader();
      let facut = 0;
      await pool.importDb(NUME, async () => {
        const { done, value } = await cititor.read();
        if (done) return undefined;
        facut += value.byteLength;
        postMessage({ id, progres: facut, total: fisier.size });
        return value;
      });
      deschide();
      // verificare: fișierul trebuie să fie un set de cărți
      randuri('SELECT count(*) n FROM carti');
      r = { ok: true };
    } else if (op === 'sterge') {
      inchide();
      pool.unlink(NUME);
      r = { ok: true };
    } else {
      if (!deschide()) throw new Error('Nu ai încă un set de cărți pe telefon.');
      r = randuri(sql, par || []);
    }
    postMessage({ id, r });
  } catch (err) {
    postMessage({ id, eroare: String((err && err.message) || err) });
  }
};
