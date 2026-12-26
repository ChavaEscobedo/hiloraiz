// CAPA DE DATOS. La app solo conoce: escuchar(...) y aplicar(operaciones).
// Una operación es { t:"set"|"upd"|"del", c:colección, id, d:datos }.
// Las operaciones de una misma llamada se aplican todas o ninguna (transacción atómica).
// inc(n) representa "suma n al valor que tenga": dos teléfonos sin internet que vendan
// a la vez no se pisan, porque la suma es conmutativa.
import { firebase as cfg } from "./config.js";
export const inc = n => ({ $inc: n });
export const enNube = !!cfg;
export const COLS = ["categorias", "productos", "costos", "config", "ventas", "movimientos", "pedidos", "gastos", "fotos", "usuarios"];
let alFallar = () => {};
export const siFalla = f => { alFallar = f; };

// ---------- Modo de prueba: todo en este navegador ----------
const CLAVE = "crochet:v1";
function local() {
  let D = {}; try { D = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch {}
  const subs = [];
  const avisa = c => subs.filter(s => s.c === c).forEach(s => s.cb({ ...(D[c] || {}) }, false));
  return {
    escuchar(c, _uid, cb) { subs.push({ c, cb }); cb({ ...(D[c] || {}) }, false); },
    aplicar(ops) {
      const N = structuredClone(D);
      for (const o of ops) {
        const C = N[o.c] ||= {};
        if (o.t === "del") { delete C[o.id]; continue; }
        const b = o.t === "set" ? {} : C[o.id];
        if (!b) throw Error(`No existe ${o.c}/${o.id}`);
        for (const [k, v] of Object.entries(o.d)) b[k] = v?.$inc !== undefined ? (b[k] || 0) + v.$inc : v;
        C[o.id] = b;
      }
      localStorage.setItem(CLAVE, JSON.stringify(N));   // si falla, D queda intacto
      D = N; new Set(ops.map(o => o.c)).forEach(avisa);
    },
  };
}

// ---------- Modo nube: Firestore con copia local persistente ----------
async function nube() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import("./lib/firebase-app.js"), import("./lib/firebase-auth.js"), import("./lib/firebase-firestore.js")]);
  const app = initializeApp(cfg), auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  const pone = d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v?.$inc !== undefined ? F.increment(v.$inc) : v]));
  let cortes = [];
  return {
    escuchar(c, uid, cb) {
      const q = uid ? F.query(F.collection(db, c), F.where("uid", "==", uid)) : F.collection(db, c);
      cortes.push(F.onSnapshot(q, { includeMetadataChanges: true },
        s => cb(Object.fromEntries(s.docs.map(x => [x.id, x.data()])), s.metadata.hasPendingWrites, s.metadata.fromCache),
        e => alFallar(e, c)));
    },
    aplicar(ops) {
      // Cada envío admite un tamaño limitado: se parte en lotes de 400 operaciones o ~4 MB (por las fotos).
      const lotes = [[]]; let peso = 0;
      for (const o of ops) {
        const p = o.d?.img?.length || 500;
        if (lotes.at(-1).length >= 400 || (peso + p > 4e6 && lotes.at(-1).length)) { lotes.push([]); peso = 0; }
        lotes.at(-1).push(o); peso += p;
      }
      for (const lote of lotes) {
        const b = F.writeBatch(db);
        for (const o of lote) {
          const ref = F.doc(db, o.c, o.id);
          if (o.t === "del") b.delete(ref); else if (o.t === "set") b.set(ref, pone(o.d)); else b.update(ref, pone(o.d));
        }
        // No se espera: sin internet la promesa queda pendiente y el cambio ya está en el teléfono.
        b.commit().catch(e => alFallar(e));
      }
    },
    sesion(cb) { A.onAuthStateChanged(auth, cb); },
    miUsuario(uid, cb) { cortes.push(F.onSnapshot(F.doc(db, "usuarios", uid), s => cb(s.exists() ? s.data() : null, s.metadata.fromCache), e => alFallar(e))); },
    entrar: (correo, clave) => A.signInWithEmailAndPassword(auth, correo, clave),
    crear: (correo, clave) => A.createUserWithEmailAndPassword(auth, correo, clave),
    recuperar: correo => A.sendPasswordResetEmail(auth, correo),
    salir() { cortes.forEach(f => f()); cortes = []; return A.signOut(auth); },
  };
}
export const abrirDatos = async () => enNube ? nube() : local();
