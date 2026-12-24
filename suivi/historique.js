/* ============================================================
   DISTRIVIA Workspace — Historique des actions
   « Qui a fait quoi », à deux endroits :
   1) sur chaque tâche et chaque projet : champ « hist », lisible par toute l'équipe comme la tâche elle-même ;
   2) dans le journal audit_log, commun avec Gestion : ajout seul, heure du serveur, lié au compte connecté. Les règles
      Firestore v2.4 interdisent d'y modifier ou d'y effacer quoi que ce soit, même à un administrateur, seul à pouvoir le lire.

   Tout passe par wsAdd / wsUpdate / wsDelete : un nouvel écran est suivi sans rien ajouter. Les messages, e-mails et rappels
   n'y entrent jamais (ils sont privés). L'action est notée une fois enregistrée ; si le journal refuse, le travail n'est pas bloqué.
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const HA = (function(){
  "use strict";
  const LOT = 200, MAX = 200;                                          // actions lues à la fois ; lignes gardées sur une tâche
  const LISTES = { ws_tasks:() => wsTasks, ws_approvals:() => wsApprovals, ws_announcements:() => wsAnnouncements, ws_leave:() => wsLeave, ws_objectives:() => wsObjectives, ws_expenses:() => wsExpenses, ws_attendance:() => wsAttendance };
  const copie = x => x===undefined ? undefined : JSON.parse(JSON.stringify(x));
  const court = (s, n) => { s = String(s||"").replace(/\s+/g, " ").trim(); return s.length>(n||80) ? s.slice(0, (n||80)-1)+"…" : s; };
  const majus = s => s ? s[0].toUpperCase()+s.slice(1) : s;
  const F = n => Math.round(+n||0).toLocaleString("fr-FR").replace(/[\s\u202f\u00a0]/g, " ")+" F";
  const jour = d => d ? frDate(d) : "aucune";
  const pareil = (a, b) => JSON.stringify(a??"")===JSON.stringify(b??"");
  const avant = (coll, id) => { const f = LISTES[coll]; return f ? copie(f().find(x => (x._id||x.id)===id)) : undefined; };

  /* ---------- une modification, en mots ---------- */
  const ETAT_TACHE = { todo:"remise à faire", doing:"commencée", done:"terminée" }, ETAT_PROJET = { actif:"repris", pause:"mis en pause", termine:"terminé", abandonne:"abandonné" };
  const nomProjet = id => { const p = PJ.parId(id); return p ? "« "+court(p.title)+" »" : "supprimé"; };
  function etapes(a, b){
    const L = [], noms = l => (l||[]).map(x => x.text), A = noms(a), B = noms(b);
    B.filter(t => !A.includes(t)).forEach(t => L.push("étape ajoutée : "+court(t))); A.filter(t => !B.includes(t)).forEach(t => L.push("étape retirée : "+court(t)));
    (b||[]).forEach(x => { const y = (a||[]).find(z => z.text===x.text); if(y && !!y.done!==!!x.done) L.push((x.done ? "étape faite : " : "étape à refaire : ")+court(x.text)); });
    return L;
  }
  /* Ce qui a vraiment changé entre a (avant) et p (la modification). Liste vide : rien à noter. */
  function changements(coll, a, p){
    const L = [], a0 = a||{}, si = (k, f) => { if(k in p && !pareil(a0[k], p[k])) L.push(f(p[k], a0[k])); };
    if(coll==="ws_tasks"){
      if(p.auto && p.auto.ignore && !(a0.auto||{}).ignore) return ["ignorée"];
      si("status", (n, v) => n==="todo" && v==="done" ? "rouverte" : ETAT_TACHE[n]||n);
      si("title", n => "renommée « "+court(n)+" »"); si("desc", () => "description modifiée");
      si("assignee", (n, v) => "confiée à "+userName(n)+(v!=null ? " (avant : "+userName(v)+")" : ""));
      si("priority", (n, v) => "priorité : "+prioLabel(v)+" → "+prioLabel(n)); si("due", (n, v) => "échéance : "+jour(v)+" → "+jour(n));
      si("linkOrder", n => n ? "commande liée : "+court(n, 30) : "commande détachée"); si("projet", (n, v) => n ? "rangée dans le projet "+nomProjet(n) : "sortie du projet "+nomProjet(v));
      if(p.subtasks) L.push(...etapes(a0.subtasks, p.subtasks));
      if(p.comments && p.comments.length>(a0.comments||[]).length) L.push("commentaire ajouté");
      return L;
    }
    if(coll==="ws_announcements" && a0.type==="projet"){
      si("status", n => ETAT_PROJET[n]||n); si("title", n => "renommé « "+court(n)+" »"); si("desc", () => "description modifiée");
      si("lead", (n, v) => "confié à "+userName(n)+" (avant : "+userName(v)+")"); si("due", (n, v) => "fin prévue : "+jour(v)+" → "+jour(n)); return L;
    }
    if(coll==="ws_approvals" || coll==="ws_leave" || coll==="ws_expenses"){
      const f = coll==="ws_leave" ? "" : "e"; if(p.status && p.status!==a0.status) L.push((p.status==="approved" ? "approuvé" : "refusé")+f+(p.decisionNote ? " : "+court(p.decisionNote) : "")); return L;
    }
    if(coll==="ws_objectives"){ si("title", n => "renommé « "+court(n)+" »"); si("target", (n, v) => "cible : "+(v||0)+" → "+n); si("current", (n, v) => "réalisé : "+(v||0)+" → "+n); si("deadline", (n, v) => "échéance : "+jour(v)+" → "+jour(n)); si("source", () => "mode de suivi changé"); si("unit", () => "unité changée"); return L; }
    if(coll==="ws_attendance") return p.out ? ["départ pointé"] : [];
    if(coll==="ws_announcements"){
      if("pinned" in p) return a0.pinned===p.pinned ? [] : [p.pinned ? "épinglée" : "désépinglée"];
      if(a0.type==="decision") return p.replacedBy ? ["remplacée"] : [];
      if(Object.keys(p).some(k => k!=="updated" && k!=="updatedBy" && !pareil(a0[k], p[k]))) L.push("modifiée"); if(a0.type==="crm" && p.nextDate && p.nextDate!==a0.nextDate) L.push("à rappeler le "+jour(p.nextDate));
    }
    return L;
  }
  /* De quoi parle-t-on : [genre, nom, mot de création, mot de suppression] */
  function sujet(coll, r){
    const g = t => "« "+court(t)+" »";
    if(coll==="ws_tasks") return ["Tâche", g(r.title), "créée"+(r.assignee && r.assignee!==r.creator ? " pour "+userName(r.assignee) : ""), "supprimée"];
    if(coll==="ws_approvals") return ["Validation", g(r.title)+(+r.amount ? " ("+F(r.amount)+")" : ""), "demandée", "supprimée"];
    if(coll==="ws_leave") return ["Congé", "de "+userName(r.user)+" du "+frDate(r.from)+" au "+frDate(r.to), "demandé", "supprimé"];
    if(coll==="ws_expenses") return ["Note de frais", "de "+(r.name||userName(r.userId))+" ("+F(r.amount)+")", "déposée", "retirée"];
    if(coll==="ws_objectives") return ["Objectif", g(r.title), "créé", "supprimé"];
    if(coll==="ws_attendance") return ["Pointage", "de "+(r.name||userName(r.userId)), "arrivée pointée", "supprimé"];
    return ({ projet:["Projet", g(r.title), "créé", "supprimé"], meeting:["Réunion", g(r.title), "ouverte", "terminée"], wiki:["Page", g(r.title), "créée", "supprimée"], decision:["Décision", g(r.title), "inscrite au registre", "supprimée"], crm:["Relance", g(r.client), "créée", "supprimée"] })[r.type] || ["Annonce", g(r.title), "publiée", "supprimée"];
  }
  const phrase = (s, quoi) => s[0]+" "+s[1]+" : "+quoi;

  /* ---------- écriture ---------- */
  /* Tâches et projets : la modification part avec sa ligne d'historique, dans la même écriture. */
  function completer(coll, id, a, p){
    if(!session || !a || !(coll==="ws_tasks" || (coll==="ws_announcements" && a.type==="projet"))) return p;
    const L = changements(coll, a, p); if(!L.length) return p;
    const l = { at:nowISO(), by:session.userId, txt:court(majus(L.join(" · ")), 400) }, H = a.hist||[];
    return Object.assign({}, p, { hist:H.length>=MAX ? H.slice(1-MAX).concat(l) : firebase.firestore.FieldValue.arrayUnion(l) });
  }
  function journal(coll, id, txt){
    try{
      const cu = fauth && fauth.currentUser; if(!cu || cu.isAnonymous || !session || !txt) return;
      fdb.collection("audit_log").add({ uid:cu.uid, email:cu.email||"", user:session.name||"", userId:session.userId, action:String(txt).slice(0, 500), at:firebase.firestore.FieldValue.serverTimestamp(), app:"workspace", genre:coll, ref:id }).catch(e => console.warn("historique :", e && e.code));
    }catch(e){ console.warn("historique :", e && e.message); }
  }
  function cree(coll, r, a){
    if(!LISTES[coll]) return;
    if(coll==="ws_tasks" && r.id==="auto-reglages") return journal(coll, r.id, "Réglages des tâches automatiques modifiés");
    const s = sujet(coll, r); journal(coll, r.id, phrase(s, a ? "remplacé" : s[2]));
  }
  function modifie(coll, id, a, p){ if(!LISTES[coll] || !a) return; const L = changements(coll, a, p); if(L.length) journal(coll, id, phrase(sujet(coll, a), L.join(" · "))); }
  function supprime(coll, id, a){ if(!LISTES[coll] || !a) return; const s = sujet(coll, a); journal(coll, id, phrase(s, s[3])); }

  /* ---------- historique d'une tâche ou d'un projet ---------- */
  function lignes(x){
    const auto = TA.estAuto(x), H = (x.hist||[]).slice(), L = [{ at:x.created, by:auto ? null : x.creator||x.author, txt:auto ? "Créée automatiquement" : x.type==="projet" ? "Créé" : "Créée" }].concat(H);
    if(auto && x.auto.seule && x.doneAt) L.push({ at:x.doneAt, by:null, txt:"Situation réglée, fermée automatiquement" });
    else if(x.doneAt && x.type!=="projet" && !H.some(h => /^terminée/i.test(h.txt))) L.push({ at:x.doneAt, by:x.doneBy||x.assignee, txt:"Terminée" });      // tâche d'avant l'historique
    return L.filter(l => l.at).sort((a, b) => a.at<b.at ? 1 : -1);
  }
  const moment = iso => { const d = dateCourte(iso); return d+(String(iso).length>10 ? " à "+clockHM(iso) : ""); };
  const ligneHTML = l => `<li><span class="avatar xs ${l.by ? teinte(userName(l.by)) : "tg"}">${l.by ? initials(userName(l.by)) : icon("reglages",11)}</span><div><b>${l.by ? esc(userName(l.by)) : "Workspace"}</b> ${l.sur ? `<i>${esc(l.sur)}</i> ` : ""}${esc(l.txt)}<time>${esc(moment(l.at))}</time></div></li>`;
  const listeHTML = L => `<ol class="su-h">${L.map(ligneHTML).join("")}</ol>`;
  function bloc(t){ const L = lignes(t); return `<details class="su-d"><summary>Historique <span>${L.length}</span></summary>${listeHTML(L)}</details>`; }

  /* ---------- écran de l'administrateur ---------- */
  const GENRES = [["","Tout"],["ws_tasks","Tâches"],["projet","Projets"],["ws_approvals","Validations"],["rh","Équipe"],["gestion","Gestion"]];
  let E = null;
  const neuf = () => ({ uid:session.userId, L:[], fin:null, tout:false, charge:false, err:"", qui:"", genre:"", q:"" });
  const etat = () => { if(!E || E.uid!==session.userId) E = neuf(); return E; };
  const oublier = () => { E = null; };
  const instant = at => at && at.toDate ? at.toDate().toISOString() : "";
  /* Le nom vient du compte connecté (uid, garanti par la base), pas du texte écrit par l'application. */
  const auteur = d => { const u = users.find(u => u.authUid && u.authUid===d.uid); return u ? u.name : d.user||d.email||"Compte inconnu"; };
  const genreDe = d => d.app!=="workspace" ? "gestion" : d.genre==="ws_announcements" ? (/^Projet /.test(d.action||"") ? "projet" : "rh") : ["ws_tasks","ws_approvals"].includes(d.genre) ? d.genre : "rh";
  async function charger(debut){
    const e = etat(); if(e.charge) return; if(debut){ e.fin = null; e.tout = false; } e.charge = true; e.err = ""; maj();
    try{
      let q = fdb.collection("audit_log").orderBy("at", "desc"); if(e.fin) q = q.startAfter(e.fin);
      const s = await q.limit(LOT).get(); if(E!==e) return;
      const N = s.docs.map(d => { const x = d.data(); return { id:d.id, at:instant(x.at), nom:auteur(x), txt:x.action||"", genre:genreDe(x), coll:x.genre, ref:x.ref }; });
      e.L = debut ? N : e.L.concat(N); if(s.docs.length) e.fin = s.docs[s.docs.length-1]; e.tout = s.docs.length<LOT;
    }catch(x){ if(E===e) e.err = x && x.code==="permission-denied" ? "La base réserve ce journal aux administrateurs." : "Lecture impossible pour le moment."; }
    finally{ e.charge = false; if(E===e) maj(); }
  }
  function choisis(){ const e = etat(), q = e.q.trim().toLowerCase(); return e.L.filter(l => (!e.qui || l.nom===e.qui) && (!e.genre || l.genre===e.genre) && (!q || (l.txt+" "+l.nom).toLowerCase().includes(q))); }
  function vue(){
    return `<div class="panel su-tete"><div class="row barre"><p class="muted">Ce que chacun a fait dans Gestion et dans le Workspace. Personne ne peut modifier ni effacer ces lignes.</p><button class="btn ghost" id="ha-maj">${icon("recall",15)} Actualiser</button></div>
      <div class="su-f"><input id="ha-q" type="search" placeholder="Chercher une tâche, un client, un mot…" aria-label="Chercher dans l'historique" value="${esc(etat().q)}"><select id="ha-g" aria-label="Type d'action">${GENRES.map(([k, n]) => `<option value="${k}" ${etat().genre===k?"selected":""}>${n}</option>`).join("")}</select></div>
      <div class="su-p" id="ha-p"></div></div><div id="ha-l"></div>`;
  }
  function maj(){
    const z = el("ha-l"), p = el("ha-p"); if(!z || view!=="historique") return; const e = etat(), noms = {};
    e.L.forEach(l => { noms[l.nom] = (noms[l.nom]||0)+1; });
    p.innerHTML = Object.keys(noms).sort((a, b) => noms[b]-noms[a]).map(n => `<button aria-pressed="${e.qui===n}" data-ha-qui="${esc(n)}"><span class="avatar xs ${teinte(n)}">${initials(n)}</span>${esc(n)} <i>${noms[n]}</i></button>`).join("");
    const L = choisis(), J = {}; L.forEach(l => { const j = l.at.slice(0,10); (J[j] = J[j]||[]).push(l); });
    z.innerHTML = (e.err ? `<div class="panel"><p class="empty">${esc(e.err)}</p></div>` : "")+
      Object.keys(J).sort().reverse().map(j => `<div class="feed-day">${j ? feedDayLabel(j) : "Date inconnue"}</div><div class="panel su-j">${J[j].map(l => { const o = l.ref && (l.coll==="ws_tasks" ? wsTasks.some(t => t._id===l.ref) : l.genre==="projet" && PJ.parId(l.ref));
        return `<div class="su-l"><time>${l.at ? clockHM(l.at) : ""}</time><span class="avatar sm ${teinte(l.nom)}">${initials(l.nom)}</span><div><b>${esc(l.nom)}</b><p>${esc(l.txt)}</p></div>${l.genre==="gestion" ? `<span class="pill">Gestion</span>` : o ? `<button class="lien" data-ha-voir="${esc(l.ref)}" data-c="${esc(l.genre)}">Ouvrir</button>` : ""}</div>`; }).join("")}</div>`).join("")+
      (e.charge ? `<p class="empty">Chargement…</p>` : !L.length && !e.err ? `<div class="panel"><p class="empty">${e.L.length ? "Aucune action ne correspond." : "Aucune action enregistrée pour l'instant."}</p></div>` : "")+
      (e.L.length && !e.charge ? `<p class="su-fin">${e.tout ? `Tout l'historique est affiché (${e.L.length} actions).` : `${e.L.length} actions lues, depuis le ${frDate(e.L[e.L.length-1].at)}. <button class="lien" id="ha-plus">Lire les plus anciennes</button>`}</p>` : "");
    p.querySelectorAll("[data-ha-qui]").forEach(b => b.onclick = () => { e.qui = e.qui===b.dataset.haQui ? "" : b.dataset.haQui; maj(); });
    z.querySelectorAll("[data-ha-voir]").forEach(b => b.onclick = () => { if(b.dataset.c==="projet") PJ.ouvrir(b.dataset.haVoir); else { const t = wsTasks.find(t => t._id===b.dataset.haVoir); if(t) taskDialog(t); } });
    const plus = el("ha-plus"); if(plus) plus.onclick = () => charger(false);
  }
  function brancher(){
    const e = etat(); el("ha-maj").onclick = () => charger(true); el("ha-q").oninput = ev => { e.q = ev.target.value; maj(); }; el("ha-g").onchange = ev => { e.genre = ev.target.value; maj(); };
    maj(); if(!e.charge) charger(true);
  }

  return { avant, completer, cree, modifie, supprime, changements, lignes, listeHTML, bloc, vue, brancher, oublier };
})();
window.HA = HA;
