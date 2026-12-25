/* DISTRIVIA Workspace — lecture de la base de Gestion, nouveautés seulement (chantier 4, étape 1).
   Avant : toute la base relue à l'ouverture et après CHAQUE enregistrement fait dans Gestion.
   Maintenant : une copie par bloc reste sur l'appareil ; on ne demande que les blocs écrits depuis la dernière lecture.
   - erp/meta donne la révision et la liste des blocs ; chaque bloc porte la révision de sa dernière écriture ;
   - l'en-tête est lu AVANT les blocs : tout ce qui date de sa révision, ou d'avant, est donc dans la réponse ;
   - un bloc supprimé n'est plus dans la liste ; un bloc manquant, une révision qui recule ou une copie de plus de 7 jours
     font relire toute la base ;
   - la copie appartient à un compte ; elle est effacée à la déconnexion. Elle ne sert jamais à ouvrir sans réseau.
   Les droits s'appliquent ensuite, comme avant (filtrerGestion) : rien d'ici n'est montré directement. */
const LB = (function(){
  "use strict";
  const NOM = "distrivia-workspace-base", COMPLET_JOURS = 7;
  let mem = null, tour = 0, depart = 0, arrivee = 0, file = Promise.resolve();                     // mem = { uid, rev, complet, blocs:Map(clé → texte) }
  const uid = () => { try{ const u = firebase.auth().currentUser; return u ? u.uid : null; }catch(e){ return null; } };

  /* ---------- copie sur l'appareil (facultative : sans elle, on relit tout à l'ouverture) ---------- */
  let ouverte = null;
  const ouvrir = () => ouverte || (ouverte = new Promise((ok, ko) => {
    const r = indexedDB.open(NOM, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("blocs"); r.result.createObjectStore("tete"); };
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); r.onblocked = () => ko(new Error("bloquée"));
  }).catch(e => { ouverte = null; throw e; }));
  async function transaction(mode, fn){
    const db = await ouvrir();
    return new Promise((ok, ko) => { const t = db.transaction(["blocs","tete"], mode), out = fn(t.objectStore("blocs"), t.objectStore("tete")) || {};
      t.oncomplete = () => ok(Object.fromEntries(Object.entries(out).map(([k, q]) => [k, q.result]))); t.onerror = t.onabort = () => ko(t.error); });
  }
  const auPlus = (p, ms) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error("copie locale muette")), ms))]);
  async function reprendre(qui){
    try{
      const r = await auPlus(transaction("readonly", (b, t) => ({ cles:b.getAllKeys(), textes:b.getAll(), tete:t.get("tete") })), 3000), t = r.tete;
      if(!t || t.uid!==qui || !(t.rev>0)) return null;
      return { uid:qui, rev:t.rev, complet:t.complet, blocs:new Map(r.cles.map((k, i) => [k, r.textes[i]])) };
    }catch(e){ return null; }
  }
  /* blocs et révision dans la même transaction : la copie n'annonce jamais une révision qu'elle ne contient pas */
  function garder(m, changes, supprimes, tout, no){
    file = file.then(() => no!==tour ? null : transaction("readwrite", (b, t) => {
      if(tout) b.clear();
      changes.forEach((v, k) => b.put(v, k)); supprimes.forEach(k => b.delete(k));
      t.put({ uid:m.uid, rev:m.rev, complet:m.complet }, "tete");
    })).catch(() => effacer());                                           // place insuffisante : pas de copie plutôt qu'une copie douteuse
  }
  const effacer = () => transaction("readwrite", (b, t) => { b.clear(); t.clear(); }).catch(() => {});

  /* ---------- lecture ---------- */
  /* → { rev, core, blocs:Map } ; null si la base découpée n'existe pas encore ; { perimee:true } si une lecture lancée après a déjà répondu */
  async function lire(){
    const no = tour, n = ++depart, qui = uid(), erp = fdb.collection("erp").doc("meta"), col = fdb.collection("erp_shards");
    const d = await erp.get({ source:"server" }); if(!d.exists) return null;
    const meta = d.data(), rev = +meta.rev||0, index = Object.keys(meta.shards||{});
    let m = mem && mem.uid===qui ? mem : await reprendre(qui);
    if(m && (!meta.shards || m.rev>rev || !(Math.abs(Date.now()-m.complet) < COMPLET_JOURS*864e5))) m = null;
    const lot = async q => new Map((await q.get({ source:"server" })).docs.map(x => [x.id, x.data().items||"[]"]));
    let blocs = null, recus = new Map(), supprimes = [];
    if(m){
      if(m.rev<rev) recus = await lot(col.where("rev", ">", m.rev));
      const vu = new Set(index.concat([...recus.keys()]));
      blocs = new Map([...vu].map(k => [k, recus.has(k) ? recus.get(k) : m.blocs.get(k)]));
      if([...blocs.values()].some(v => v===undefined)){ blocs = null; }    // un bloc annoncé manque : tout relire
      else supprimes = [...m.blocs.keys()].filter(k => !vu.has(k));
    }
    const tout = !blocs; if(tout) recus = blocs = await lot(col);
    const neuf = { uid:qui, rev, complet:tout ? Date.now() : m.complet, blocs };
    if(no!==tour || n<arrivee) return { perimee:true };                    // déconnecté entre-temps, ou doublée
    arrivee = n;
    if(qui){ mem = neuf; if(tout || m.rev!==rev) garder(neuf, recus, supprimes, tout, no); }
    return { rev, core:meta.core||"{}", blocs };
  }
  function oublier(){ tour++; mem = null; file = file.then(effacer); }
  return { lire, oublier };
})();
