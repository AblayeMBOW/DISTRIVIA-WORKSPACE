/* ============================================================
   DISTRIVIA Workspace — Point d'équipe
   La réunion du matin, préparée et menée dans l'application :
   1) avant : chacun écrit son mot en quelques touches (ce qu'il promet pour la journée, ce qui le bloque) ; l'application
      propose ses tâches et ses livraisons, et montre déjà ce qu'il a terminé ;
   2) pendant : une scène plein écran, la même au même moment sur tous les appareils. Une personne mène, les autres suivent ;
   3) après : le compte rendu est déjà écrit. Le lendemain, chaque promesse est tenue ou non, sans rien à cocher pour une
      tâche ou une livraison.

   Stockage : ws_announcements, sans collection nouvelle ni changement des règles Firestore. Cette collection est relue en
   entier à chaque ouverture ; elle ne doit donc pas grossir d'un document par jour :
   - « point-0 » à « point-13 » : les quatorze derniers jours, chaque document resservant deux semaines plus tard ;
   - « point-archive-AAAA-MM » : un résumé court par jour. Il est écrit à la fin du point, ou quand le document du jour est repris.
   Toute écriture du point passe par une transaction : deux mots envoyés en même temps sont gardés tous les deux.

   Droits : aucun montant. Une promesse liée à une tâche n'enregistre que son identifiant : celui qui n'a pas le droit de voir
   la tâche (paiement) lit « Tâche réservée ».
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const PE = (function(){
  "use strict";
  const PLACES = 14, TEMPS = 60, MAX = 5, JOUR = 86400000, COLL = "ws_announcements";
  let brouillon = null, edition = false, scene = false, etapeVue = "", bravosVus = -1, horloge = null, ancienDirect = null, formulaire = "", veille = null, envoi = false, menuRetour = null;

  /* ---------- dates et mots ---------- */
  const D = k => new Date(k+"T12:00:00Z"), dire = (k, o) => D(k).toLocaleDateString("fr-FR", { timeZone:"UTC", ...o }).replace(/(^| )1 (?=[a-zéû])/, "$11er ");
  const jourLong = k => dire(k, { weekday:"long", day:"numeric", month:"long" }), plus = (k, n) => new Date(D(k).getTime()+n*JOUR).toISOString().slice(0, 10);
  const leJour = k => k===today() ? "aujourd'hui" : k===plus(today(), -1) ? "hier" : dire(k, { weekday:"long", day:"numeric", month:"long" });
  const pl = (n, s, p) => n+" "+(n>1 ? p||s+"s" : s), majus = s => s ? s[0].toUpperCase()+s.slice(1) : s, court = (s, n) => { s = String(s||"").replace(/\s+/g, " ").trim(); return s.length>n ? s.slice(0, n-1)+"…" : s; };
  const prenom = id => userName(id).split(" ")[0], mmss = s => Math.floor(s/60)+":"+String(s%60).padStart(2, "0");
  const avatar = (id, c) => `<span class="avatar ${c||"sm"} ${teinte(userName(id))}" title="${esc(userName(id))}">${initials(userName(id))}</span>`;

  /* ---------- lecture ---------- */
  const place = k => "point-"+(Math.round(D(k).getTime()/JOUR)%PLACES), archiveDe = k => "point-archive-"+k.slice(0, 7);
  const points = () => wsAnnouncements.filter(a => a.type==="point" && a.jour).sort((a, b) => a.jour<b.jour ? 1 : -1);
  const duJour = () => points().find(p => p.jour===today())||null;
  const mots = p => Object.keys((p && p.mots)||{}).map(Number);
  const precedent = k => points().find(p => p.jour<k && mots(p).length)||null;
  const enDirect = p => !!(p && p.direct && p.statut==="direct"), fini = p => !!(p && p.statut==="fini");
  const actifs = () => users.filter(u => u.active!==false), absent = id => wsLeave.some(l => l.user===id && l.status==="approved" && l.from<=today() && l.to>=today());
  const archives = () => { const L = []; wsAnnouncements.filter(a => a.type==="point-archive").forEach(a => Object.keys(a.jours||{}).forEach(k => L.push(Object.assign({ jour:k }, a.jours[k])))); return L.sort((a, b) => a.jour<b.jour ? 1 : -1); };
  let gSource = null, gListe = [];
  function livraisons(){ if(gSource!==gestionState){ gSource = gestionState; gListe = gestionDeliveries(true); } return gListe; }
  const livree = d => d.st==="livree", titreLivr = d => "Livrer "+d.client+(d.o.num ? " ("+d.o.num+")" : "");
  /* Une promesse, telle que cet appareil a le droit de la lire. fait : true, false, ou null quand on ne peut plus le savoir. */
  function promesse(e){
    if(e.k==="task"){ const t = wsTasks.find(x => x._id===e.id), s = t ? t.status : TA.etat(e.id); return { t:t ? t.title : s ? "Tâche réservée" : "Tâche qui n'existe plus", fait:s ? s==="done" : null, tache:t||null }; }
    if(e.k==="livr"){ const d = livraisons().find(x => String(x.o.id)===String(e.id)); return { t:e.t, fait:d ? livree(d) : null }; }
    return { t:e.t, fait:!!e.fait, libre:true };
  }
  function bilan(p){ const B = { tenus:0, total:0 }; if(p) mots(p).forEach(u => (p.mots[u].promis||[]).forEach(e => { const r = promesse(e); if(r.fait!==null){ B.total++; if(r.fait) B.tenus++; } })); return B; }
  /* Ce qui a été terminé depuis le dernier point, par quelqu'un ou par toute l'équipe */
  function termine(k, id){
    const p = precedent(k), de = p ? (p.debut||p.jour+"T00:00:00.000Z") : plus(k, -1)+"T00:00:00.000Z", jDe = de.slice(0, 10), nom = id!=null ? userName(id) : "";
    return { T:wsTasks.filter(t => t.status==="done" && t.doneAt && t.doneAt>=de && (id==null || (t.doneBy||t.assignee)===id)), L:livraisons().filter(d => livree(d) && String(d.o.deliveredDate||"")>=jDe && (id==null || d.driver===nom)) };
  }

  /* ---------- écriture ---------- */
  const neuf = k => ({ id:place(k), type:"point", jour:k, statut:"ouvert", created:k+"T00:00:00.000Z", author:session.userId, mots:{}, presents:{}, suites:{}, decisions:{}, bravos:{} });
  function resume(p){
    const M = mots(p), B = [], h = p.hier;
    M.forEach(u => { if(p.mots[u].bloque) B.push({ u, t:p.mots[u].bloque }); });
    const r = { mots:M, blocages:B, suites:Object.values(p.suites||{}), decisions:Object.values(p.decisions||{}).map(x => x.t), presents:Object.keys(p.presents||{}).map(Number), bravos:Object.values(p.bravos||{}).reduce((n, x) => n+Object.keys(x).length, 0) };
    if(p.debut) r.debut = p.debut; if(p.fin) r.fin = p.fin; if(p.direct) r.par = p.direct.par; if(h) Object.assign(r, h); return r;
  }
  /* f modifie le point du jour. Un document vieux de deux semaines est d'abord résumé dans l'archive de son mois, puis repris. */
  async function ecrire(f, archiver){
    if(!FB_OK) throw { code:"unavailable" }; await fbReady(); const k = today(), ref = fdb.collection(COLL).doc(place(k));
    return delaiMax(fdb.runTransaction(async tx => {
      const s = await tx.get(ref), d = s.exists ? s.data() : null, garde = d && d.jour===k, vieux = d && !garde && mots(d).length ? d : null;
      const aLire = vieux || (archiver ? { jour:k } : null), refA = aLire && fdb.collection(COLL).doc(archiveDe(aLire.jour)), sA = refA ? await tx.get(refA) : null;
      const p = garde ? d : neuf(k); ["mots","presents","suites","decisions","bravos"].forEach(c => { if(!p[c]) p[c] = {}; });
      if(f(p)===false) return p;
      if(refA){ const a = sA.exists ? sA.data() : { id:refA.id, type:"point-archive", mois:aLire.jour.slice(0, 7), created:aLire.jour.slice(0, 7)+"-01T00:00:00.000Z", jours:{} }; a.jours = a.jours||{}; if(vieux ? !a.jours[vieux.jour] : true) a.jours[aLire.jour] = resume(vieux||p); tx.set(refA, a); }
      tx.set(ref, p); return p;
    }), 15000);
  }
  const rate = quoi => e => { console.warn("point d'équipe :", e && (e.code||e.message)); toast(quoi+" Vérifiez la connexion, puis réessayez."); };

  /* ---------- mon mot ---------- */
  function propositions(){
    const t = today(), moi = session.userId, rang = x => !x.due ? 3 : x.due<t ? 0 : x.due===t ? 1 : 2;
    const T = wsTasks.filter(x => x.assignee===moi && x.status!=="done").sort((a, b) => rang(a)-rang(b) || String(a.due||"9").localeCompare(b.due||"9")).slice(0, 7).map(x => ({ k:"task", id:x._id, n:x.title, q:!x.due ? "" : x.due<t ? "en retard" : x.due===t ? "aujourd'hui" : dateCourte(x.due).toLowerCase(), pris:!!x.due && x.due<=t, tard:!!x.due && x.due<t }));
    const L = livraisons().filter(d => d.driver===session.name && !livree(d) && d.st!=="retournee" && d.planned && d.planned<=t).slice(0, 5).map(d => ({ k:"livr", id:String(d.o.id), t:titreLivr(d), n:titreLivr(d), q:d.planned<t ? "en retard" : "aujourd'hui", pris:true, tard:d.planned<t }));
    return L.concat(T);
  }
  const memeP = (a, b) => a.k===b.k && (a.k==="libre" ? a.t===b.t : String(a.id)===String(b.id)), net = e => e.k==="task" ? { k:"task", id:e.id } : e.k==="livr" ? { k:"livr", id:e.id, t:e.t } : { k:"libre", t:e.t, ...(e.fait ? { fait:true } : {}) };
  function ouvrirBrouillon(){
    const m = ((duJour()||{}).mots||{})[session.userId]; if(brouillon && brouillon.jour===today() && brouillon.uid===session.userId) return brouillon;
    brouillon = { jour:today(), uid:session.userId, promis:m ? (m.promis||[]).slice() : propositions().filter(x => x.pris).slice(0, 3).map(net), bloque:m ? m.bloque||"" : "", aide:m ? m.aide||0 : 0 }; return brouillon;
  }
  function editeur(){
    const b = ouvrirBrouillon(), P = propositions(), h = termine(today(), session.userId), faits = [...h.L.map(d => titreLivr(d).replace(/^Livrer/, "Livré :")), ...h.T.map(t => t.title)], pris = e => b.promis.some(x => memeP(x, e));
    const autres = b.promis.filter(x => !P.some(y => memeP(x, y))).map(x => Object.assign({ n:promesse(x).t, q:"" }, x)), L = P.concat(autres);
    return `<section class="panel pe-mot"><h3>Mon mot du jour</h3>
      ${faits.length ? `<div class="pe-q"><b>Terminé depuis le dernier point</b><p class="pe-faits">${faits.slice(0, 6).map(x => `<span>${icon("check", 14)}${esc(court(x, 70))}</span>`).join("")}${faits.length>6 ? `<span>et ${pl(faits.length-6, "autre")}</span>` : ""}</p></div>` : ""}
      <div class="pe-q"><b>Aujourd'hui, je m'engage à</b><small>${MAX} au plus. Touchez pour choisir.</small>
        <div class="pe-choix">${L.map((e, i) => `<button data-pe-c="${i}" aria-pressed="${pris(e)}" class="${e.tard ? "tard" : ""}"><i>${icon("check", 13)}</i><span>${esc(e.n)}</span>${e.q ? `<em>${esc(e.q)}</em>` : ""}</button>`).join("")}</div>
        <div class="pe-aj"><input id="pe-libre" maxlength="140" placeholder="${L.length ? "Autre chose…" : "Écrivez ce que vous ferez aujourd'hui"}" aria-label="Autre engagement" autocomplete="off"><button class="btn ghost" id="pe-plus">Ajouter</button></div></div>
      <div class="pe-q"><b>Ce qui me bloque</b><small>Laissez vide si tout va bien.</small>
        <div class="pe-aj"><input id="pe-bloque" maxlength="240" value="${esc(b.bloque)}" placeholder="Ex. Il manque les cartons pour Almadies" aria-label="Ce qui me bloque" autocomplete="off"><select id="pe-aide" aria-label="Qui peut aider"><option value="0">Qui peut aider ?</option>${actifs().filter(u => u.id!==session.userId).map(u => `<option value="${u.id}" ${b.aide===u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></div></div>
      <div class="row pe-ok">${edition ? `<button class="btn ghost" id="pe-annuler">Annuler</button>` : ""}<button class="btn b" id="pe-pret">${icon("check", 16)} Mon mot est prêt</button></div></section>`;
  }
  const listeP = (L, grand) => L.map(e => { const r = promesse(e); return `<li class="${r.fait ? "fait" : ""}"><i>${r.fait ? icon("check", grand ? 18 : 13) : ""}</i><span>${esc(r.t)}</span></li>`; }).join("");
  function carteMot(p, u){
    const m = p.mots[u], moi = u===session.userId;
    return `<article class="pe-c"><header>${avatar(u)}<b>${esc(userName(u))}</b>${moi ? `<button class="lien" id="pe-mod">${icon("edit", 14)} Modifier</button>` : ""}</header>${(m.promis||[]).length ? `<ul class="pe-l">${m.promis.map((e, i) => { const r = promesse(e); return `<li class="${r.fait ? "fait" : ""}">${moi && r.libre ? `<button class="pe-co" data-pe-f="${i}" aria-pressed="${!!r.fait}" aria-label="${r.fait ? "Remettre à faire" : "Marquer comme fait"} : ${esc(r.t)}">${r.fait ? icon("check", 13) : ""}</button>` : `<i>${r.fait ? icon("check", 13) : ""}</i>`}<span>${esc(r.t)}</span></li>`; }).join("")}</ul>` : `<p class="muted">Aucun engagement écrit.</p>`}${m.bloque ? `<p class="pe-b">${icon("panne", 15)}<span>${esc(m.bloque)}${m.aide ? ` <em>Peut aider : ${esc(userName(m.aide))}</em>` : ""}</span></p>` : ""}</article>`;
  }

  /* ---------- l'écran ---------- */
  function suiviHTML(){
    const L = archives().filter(a => a.total>0).slice(0, 12).reverse(); if(L.length<2) return ""; const t = L.reduce((n, a) => n+a.tenus, 0), T = L.reduce((n, a) => n+a.total, 0);
    return `<section class="panel"><h3>Engagements tenus</h3><p class="muted">${Math.round(t/T*100)} % sur les ${L.length} derniers points, pour toute l'équipe.</p><div class="pe-g" role="img" aria-label="${esc(L.map(a => dateCourte(a.jour)+" : "+a.tenus+" sur "+a.total).join(", "))}">${L.map(a => `<div title="${esc(majus(jourLong(a.jour)))} : ${a.tenus} sur ${a.total}"><b>${a.tenus}/${a.total}</b><i><u style="height:${Math.round(a.tenus/a.total*100)}%"></u></i><span>${+a.jour.slice(8)}</span></div>`).join("")}</div></section>`;
  }
  const duree = a => a.debut && a.fin ? Math.max(1, Math.round((Date.parse(a.fin)-Date.parse(a.debut))/60000)) : 0;
  function lignesResume(a){
    const L = [], bloc = (t, X) => { if(X.length) L.push(`<h4>${t}</h4><ul class="pe-l">${X.map(x => `<li><i></i><span>${x}</span></li>`).join("")}</ul>`); };
    bloc("Décidé", (a.decisions||[]).map(esc)); bloc("Confié", (a.suites||[]).map(s => `${esc(s.t)}, <em>${esc(userName(s.qui))}${s.due ? ", "+dateCourte(s.due).toLowerCase() : ""}</em>`));
    const S = new Set((a.suites||[]).map(s => s.de)); bloc("Blocages sans suite", (a.blocages||[]).filter(b => !S.has(b.u)).map(b => `${esc(b.t)}, <em>${esc(userName(b.u))}</em>`)); return L.join("");
  }
  const enTete = a => [duree(a) ? pl(duree(a), "minute") : "", pl((a.mots||[]).length, "mot écrit", "mots écrits"), a.total ? `${a.tenus} engagement${a.tenus>1 ? "s" : ""} tenu${a.tenus>1 ? "s" : ""} sur ${a.total}` : "", a.bravos ? pl(a.bravos, "bravo") : ""].filter(Boolean).join(", ");
  function compteRendu(p){
    const a = resume(p); return `<section class="panel pe-cr"><h3>${icon("check", 17)} Compte rendu du jour</h3><p class="muted">${esc(enTete(a))}.</p>${lignesResume(a)||`<p>Rien n'a été décidé ni confié pendant ce point.</p>`}
      <div class="row pe-ok"><button class="btn ghost" id="pe-rouvrir">Rouvrir le point</button><button class="btn ghost" id="pe-copier">Copier</button><button class="btn ${p.envoye ? "ghost" : ""}" id="pe-envoi" ${p.envoye ? "disabled" : ""}>${icon("send", 15)} ${p.envoye ? "Envoyé dans #général" : "Envoyer dans #général"}</button></div></section>`;
  }
  function texteResume(p){
    const a = resume(p), L = ["Point d'équipe du "+jourLong(p.jour), majus(enTete(a))+"."], S = new Set(a.suites.map(s => s.de));
    if(a.decisions.length) L.push("", "Décidé :", ...a.decisions.map(x => "- "+x)); if(a.suites.length) L.push("", "Confié :", ...a.suites.map(s => "- "+s.t+" ("+userName(s.qui)+(s.due ? ", "+frDate(s.due) : "")+")"));
    const B = a.blocages.filter(b => !S.has(b.u)); if(B.length) L.push("", "Blocages sans suite :", ...B.map(b => "- "+b.t+" ("+userName(b.u)+")")); return L.join("\n");
  }
  function bandeau(p){
    const M = mots(p), A = actifs(), L = A.filter(u => !absent(u.id)), n = L.filter(u => M.includes(u.id)).length, d = enDirect(p);
    const txt = d ? `${esc(userName(p.direct.par))} mène le point en ce moment.` : fini(p) ? `Le point est terminé. Prochain rendez-vous demain.` : n===L.length ? "Tous les mots sont prêts." : n ? `${n} mot${n>1 ? "s" : ""} sur ${L.length} ${n>1 ? "sont prêts" : "est prêt"}.` : "Personne n'a encore écrit son mot.";
    return `<section class="pe-h ${d ? "direct" : ""}"><div><h2>${d ? "Le point est en cours" : esc(majus(jourLong(today())))}</h2><p>${txt}</p><div class="pe-eq">${A.map(u => { const a = absent(u.id), ok = M.includes(u.id); return `<span class="${ok ? "la" : a ? "abs" : ""}" title="${esc(u.name)} : ${ok ? "mot prêt" : a ? "en congé" : "pas encore de mot"}"><span class="avatar ${teinte(u.name)}">${initials(u.name)}${ok ? `<i>${icon("check", 11)}</i>` : ""}</span><small>${esc(u.name.split(" ")[0])}</small></span>`; }).join("")}</div></div>
      ${d ? `<button class="btn b" id="pe-joindre">${icon("screen", 17)} Rejoindre</button>` : fini(p) ? "" : `<button class="btn b" id="pe-lancer">${icon("screen", 17)} Lancer le point</button>`}</section>`;
  }
  function vue(){
    const p = duJour(), M = mots(p), mien = M.includes(session.userId), ecrit = !mien || edition, autres = M.filter(u => u!==session.userId || !ecrit).sort((a, b) => (b===session.userId)-(a===session.userId) || userName(a).localeCompare(userName(b)));
    const H = archives().filter(a => a.jour!==today() || !fini(p)).slice(0, 20), hier = precedent(today()), mh = hier && hier.mots[session.userId], lib = mh && (mh.promis||[]).some(e => e.k==="libre" && !e.fait);
    return `${bandeau(p)}<div class="pe-2"><div>${fini(p) ? compteRendu(p) : ""}${ecrit ? editeur() : ""}${autres.length ? `<section class="panel"><h3>${ecrit ? "Les mots de l'équipe" : "Les mots du jour"}</h3><div class="pe-cs">${autres.map(u => carteMot(p, u)).join("")}</div></section>` : ""}</div>
      <div>${mh && (mh.promis||[]).length ? `<section class="panel"><h3>Mes engagements, ${esc(leJour(hier.jour))}</h3><ul class="pe-l">${mh.promis.map((e, i) => { const r = promesse(e); return `<li class="${r.fait ? "fait" : ""}">${r.libre ? `<button class="pe-co" data-pe-h="${i}" aria-pressed="${!!r.fait}" aria-label="${r.fait ? "Remettre à faire" : "Marquer comme fait"} : ${esc(r.t)}">${r.fait ? icon("check", 13) : ""}</button>` : `<i>${r.fait ? icon("check", 13) : ""}</i>`}<span>${esc(r.t)}</span></li>`; }).join("")}</ul>${lib ? `<p class="pied">Une tâche ou une livraison se coche seule. Le reste se coche ici.</p>` : ""}</section>` : ""}
      ${suiviHTML()}${H.length ? `<section class="panel"><h3>Points précédents</h3>${H.map(a => `<details class="su-d pe-hi"><summary>${esc(majus(leJour(a.jour)))} <span>${esc(enTete(a))}</span></summary>${lignesResume(a)||`<p class="muted">Rien n'a été décidé ni confié.</p>`}</details>`).join("")}</section>` : `<section class="panel"><h3>Comment ça marche</h3><ol class="pe-aide"><li>Chacun écrit son mot, depuis son téléphone ou son ordinateur.</li><li>Une personne lance le point. Tous les écrans suivent en même temps.</li><li>Chacun parle une minute. Un blocage devient une tâche sur-le-champ.</li><li>Le compte rendu est prêt à la fin.</li></ol></section>`}</div></div>`;
  }
  function brancher(){
    const sur = (id, f) => { const b = el(id); if(b) b.onclick = f; }, b = brouillon, refaire = () => renderMain();
    sur("pe-lancer", lancer); sur("pe-joindre", entrer); sur("pe-mod", () => { brouillon = null; edition = true; refaire(); }); sur("pe-annuler", () => { brouillon = null; edition = false; refaire(); });
    const P = el("pe-pret") ? propositions() : [], L = P.concat(b && el("pe-pret") ? b.promis.filter(x => !P.some(y => memeP(x, y))) : []);
    const choisir = e => { const i = b.promis.findIndex(x => memeP(x, e)); if(i>=0) b.promis.splice(i, 1); else if(b.promis.length>=MAX) return toast(MAX+" engagements au plus : mieux vaut peu et tenu"); else b.promis.push(net(e)); refaire(); };
    document.querySelectorAll("[data-pe-c]").forEach(x => x.onclick = () => choisir(L[+x.dataset.peC]));
    const ajouter = () => { const i = el("pe-libre"), t = i.value.trim(); if(!t) return true; const e = { k:"libre", t }; if(b.promis.some(x => memeP(x, e))){ i.value = ""; return true; } if(b.promis.length>=MAX){ toast(MAX+" engagements au plus : mieux vaut peu et tenu"); return false; } i.value = ""; b.promis.push(e); return true; };
    sur("pe-plus", () => { if(ajouter()){ refaire(); const i = el("pe-libre"); if(i) i.focus(); } }); const li = el("pe-libre"); if(li) li.onkeydown = e => { if(e.key==="Enter" && !e.isComposing){ e.preventDefault(); if(ajouter()){ refaire(); el("pe-libre").focus(); } } };
    const bl = el("pe-bloque"), ai = el("pe-aide"); if(bl) bl.oninput = () => { b.bloque = bl.value; }; if(ai) ai.onchange = () => { b.aide = +ai.value; };
    sur("pe-pret", async () => {
      if(envoi || !ajouter()) return; const moi = session.userId, bloque = bl.value.trim(), m = { promis:b.promis.map(net), bloque, aide:bloque ? +ai.value : 0, at:nowISO() }; if(!m.promis.length && !bloque) return toast("Choisissez au moins un engagement");
      envoi = true; el("pe-pret").disabled = true;
      try{ await ecrire(p => { p.mots[moi] = m; }); brouillon = null; edition = false; toast("Votre mot est prêt ✓"); }catch(e){ rate("Votre mot n'est pas encore enregistré.")(e); }
      envoi = false; if(view==="point") refaire();
    });
    document.querySelectorAll("[data-pe-f]").forEach(x => x.onclick = () => { const i = +x.dataset.peF; ecrire(p => { const e = ((p.mots[session.userId]||{}).promis||[])[i]; if(!e || e.k!=="libre") return false; e.fait = !e.fait; }).catch(rate("Changement non enregistré.")); });
    document.querySelectorAll("[data-pe-h]").forEach(x => x.onclick = () => { const h = precedent(today()), moi = session.userId, i = +x.dataset.peH; if(!h) return; const L = h.mots[moi].promis.map((e, j) => j===i ? Object.assign({}, e, { fait:!e.fait }) : e); fdb.collection(COLL).doc(h._id).update({ ["mots."+moi+".promis"]:L }).catch(rate("Changement non enregistré.")); });
    sur("pe-rouvrir", () => confirmDialog("La réunion reprend là où elle s'était arrêtée. Le compte rendu sera refait à la fin.", () => ecrire(p => { if(!p.direct) return false; p.statut = "direct"; p.direct.par = session.userId; p.direct.depuis = nowISO(); }).then(entrer).catch(rate("Le point n'a pas été rouvert.")), { title:"Rouvrir le point ?", ok:"Rouvrir" }));
    sur("pe-copier", async () => { const t = texteResume(duJour()); try{ await navigator.clipboard.writeText(t); toast("Compte rendu copié ✓"); }catch(e){ openModal(`<h3>Compte rendu</h3><textarea id="pe-tx" rows="12" readonly>${esc(t)}</textarea><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeModal()">Fermer</button></div>`); el("pe-tx").select(); } });
    sur("pe-envoi", async () => {
      if(envoi) return; envoi = true; const bt = el("pe-envoi"); bt.disabled = true;
      try{ let premier = false; const p = await ecrire(q => { premier = !q.envoye; if(!premier) return false; q.envoye = nowISO(); }); if(premier) try{ await wsAdd("ws_messages", { id:uid(), type:"chan", channel:"general", from:session.userId, created:nowISO(), text:texteResume(p), mentions:[] }); }catch(e){ await ecrire(q => { delete q.envoye; }).catch(() => {}); throw e; } toast(premier ? "Compte rendu envoyé dans #général ✓" : "Il a déjà été envoyé"); }catch(e){ bt.disabled = false; rate("Compte rendu non envoyé.")(e); }
      envoi = false;
    });
  }

  /* ---------- la réunion en direct ---------- */
  function etapes(p){ return ["debut", ...(p.direct.ordre||[]).map(u => "p"+u), "suites"]; }
  /* Ceux qui sont prêts d'abord, et jamais deux jours de suite la même personne en premier */
  function ordreDuJour(p){ const L = actifs().filter(u => !absent(u.id)).map(u => u.id).sort((a, b) => a-b), n = Math.round(D(today()).getTime()/JOUR)%(L.length||1), T = L.slice(n).concat(L.slice(0, n)), M = mots(p); return T.filter(u => M.includes(u)).concat(T.filter(u => !M.includes(u))); }
  async function lancer(){
    if(envoi) return; envoi = true; const b = el("pe-lancer"); if(b) b.disabled = true;
    try{ await ecrire(p => { if(p.statut!=="ouvert") return false; const t = nowISO(); p.statut = "direct"; p.debut = t; p.direct = { par:session.userId, etape:"debut", depuis:t, ordre:ordreDuJour(p) }; p.presents[session.userId] = t; }); ancienDirect = today(); entrer(); }catch(e){ if(b) b.disabled = false; rate("Le point n'a pas démarré.")(e); }
    envoi = false;
  }
  function entrer(){
    menuRetour = document.activeElement; scene = true; etapeVue = ""; bravosVus = -1; formulaire = ""; const moi = session.userId, p = duJour();
    if(p && !(p.presents||{})[moi]) ecrire(q => { if(q.presents[moi]) return false; q.presents[moi] = nowISO(); }).catch(() => {});
    try{ if(navigator.wakeLock) navigator.wakeLock.request("screen").then(v => { if(scene) veille = v; else v.release(); }, () => {}); }catch(e){}
    clearInterval(horloge); horloge = setInterval(tic, 500); dessiner();
    setTimeout(() => { if(scene && !etapeVue) sortir(); }, 8000);          // le point a pris fin avant que cet appareil ne le reçoive
  }
  function sortir(){ scene = false; clearInterval(horloge); horloge = null; if(veille){ try{ veille.release(); }catch(e){} veille = null; } const z = el("pe-scene"); if(z) z.remove(); if(document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); if(menuRetour && menuRetour.isConnected) menuRetour.focus(); menuRetour = null; pastille(); }
  const meneur = p => p.direct.par===session.userId;
  const aller = k => ecrire(p => { if(p.statut!=="direct" || p.direct.par!==session.userId || p.direct.etape===k) return false; p.direct.etape = k; p.direct.depuis = nowISO(); }).catch(rate("L'étape n'a pas changé."));
  function pas(n){ const p = duJour(); if(!enDirect(p) || !meneur(p)) return; const E = etapes(p), k = E[E.indexOf(p.direct.etape)+n]; if(k) aller(k); }
  async function terminer(){
    if(envoi) return; envoi = true; const h = bilan(precedent(today()));
    try{ await ecrire(p => { if(p.statut!=="direct") return false; p.statut = "fini"; p.fin = nowISO(); p.hier = h; }, true); }catch(e){ rate("Le point n'est pas encore terminé.")(e); }
    envoi = false;
  }

  function sDebut(p){
    const h = precedent(p.jour), B = bilan(h), F = termine(p.jour), t = today(), liv = livraisons().filter(d => !livree(d) && d.st!=="retournee" && d.planned===t).length, tl = livraisons().filter(d => !livree(d) && d.st!=="retournee" && d.planned && d.planned<t).length, tt = wsTasks.filter(x => x.status!=="done" && x.due && x.due<t).length;
    const rup = ((gestionState||{}).products||[]).filter(x => x.stock<=0 && (x.alert||0)>0), abs = actifs().filter(u => absent(u.id)), C = [[F.L.length, F.L.length>1 ? "livraisons terminées" : "livraison terminée"], [F.T.length, F.T.length>1 ? "tâches terminées" : "tâche terminée"]];
    const S = [liv && [pl(liv, "livraison prévue", "livraisons prévues"), "truck"], tl && [pl(tl, "livraison")+" en retard", "truck", 1], tt && [pl(tt, "tâche")+" en retard", "task", 1], rup.length && ["En rupture : "+rup.slice(0, 3).map(x => x.name).join(", ")+(rup.length>3 ? " et "+pl(rup.length-3, "autre") : ""), "box", 1], abs.length && ["En congé : "+abs.map(u => u.name).join(", "), "leave"]].filter(Boolean), pc = B.total ? B.tenus/B.total : 0;
    return `<div class="pe-d"><p class="pe-s">${h ? "Depuis le point "+(h.jour===plus(t, -1) ? "d'hier" : "du "+esc(jourLong(h.jour))) : "Depuis hier"}</p><div class="pe-n">${B.total ? `<div class="pe-an"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle cx="60" cy="60" r="52" class="v" pathLength="100" style="stroke-dasharray:${Math.round(pc*100)} 100"/></svg><b>${B.tenus}<small>/${B.total}</small></b><span>engagement${B.tenus>1 ? "s" : ""} tenu${B.tenus>1 ? "s" : ""}</span></div>` : ""}${C.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join("")}</div></div>
      <div class="pe-su"><h3>Aujourd'hui</h3>${S.length ? `<ul>${S.map(([x, i, m]) => `<li class="${m ? "mal" : ""}">${icon(i, 20)}<span>${esc(x)}</span></li>`).join("")}</ul>` : "<p>Rien de particulier à signaler.</p>"}</div>`;
  }
  const suiteDe = (p, u) => Object.values(p.suites||{}).find(s => s.de===u);
  function blocage(p, u){
    const m = (p.mots||{})[u]; if(!m || !m.bloque) return ""; const s = suiteDe(p, u), ouvert = formulaire==="b"+u;
    return `<div class="pe-bl ${s ? "regle" : ""}"><p>${icon(s ? "check" : "panne", 20)}<span>${esc(m.bloque)}${u && p.direct.etape==="suites" ? ` <em>${esc(userName(u))}</em>` : ""}</span></p>${s ? `<p class="pe-sv">Confié à ${esc(userName(s.qui))}${s.due ? ", pour "+esc(s.due===today() ? "aujourd'hui" : s.due===plus(today(), 1) ? "demain" : dire(s.due, { weekday:"long", day:"numeric" })) : ""}.</p>` : ouvert ? `<div class="pe-fo"><input id="pe-ft" maxlength="140" value="${esc(court(m.bloque, 140))}" aria-label="Tâche à créer"><select id="pe-fq" aria-label="Pour qui">${actifs().map(x => `<option value="${x.id}" ${x.id===(m.aide||session.userId) ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select><input type="date" id="pe-fd" value="${today()}" aria-label="Pour quand"><button class="btn b" id="pe-fo" data-u="${u}">Confier</button></div>` : `<button class="btn b" data-pe-cf="${u}">${m.aide ? "Confier à "+esc(prenom(m.aide)) : "Confier à quelqu'un"}</button>`}</div>`;
  }
  function sPersonne(p, u){
    const m = (p.mots||{})[u], h = precedent(p.jour), a = h && h.mots[u] && h.mots[u].promis||[], F = termine(p.jour, u), deja = new Set(a.filter(e => e.k!=="libre").map(e => e.k+e.id)), L = [...F.L.filter(d => !deja.has("livr"+d.o.id)).map(d => d.client+", livré"), ...F.T.filter(t => !deja.has("task"+t._id)).map(t => t.title)], B = (p.bravos||{})[u]||{}, n = Object.keys(B).length, moi = session.userId;
    return `<div class="pe-p"><div class="pe-t"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56"/><circle cx="60" cy="60" r="56" class="v" id="pe-anneau" pathLength="100"/></svg><span class="avatar ${teinte(userName(u))}">${initials(userName(u))}</span></div><div><h2>${u===moi ? "À vous, "+esc(prenom(u)) : esc(userName(u))}</h2><p id="pe-temps" role="timer"></p></div>${u===moi ? (n ? `<span class="pe-br">${icon("star", 18)} ${n}</span>` : "") : `<button class="pe-br" id="pe-bravo" aria-pressed="${!!B[moi]}">${icon("star", 18)} Bravo${n ? " "+n : ""}</button>`}</div>
      <div class="pe-co2">${a.length ? `<section><h3>Promis ${h.jour===plus(today(), -1) ? "hier" : "la dernière fois"}</h3><ul class="pe-l">${listeP(a, 1)}</ul></section>` : ""}${L.length ? `<section><h3>${a.length ? "Terminé aussi" : "Terminé"}</h3><ul class="pe-l">${L.slice(0, 5).map(x => `<li class="fait"><i>${icon("check", 18)}</i><span>${esc(x)}</span></li>`).join("")}${L.length>5 ? `<li><i></i><span>et ${pl(L.length-5, "autre")}</span></li>` : ""}</ul></section>` : ""}
      <section class="auj"><h3>Aujourd'hui</h3>${m && (m.promis||[]).length ? `<ul class="pe-l">${listeP(m.promis, 1)}</ul>` : `<p>${m ? "Aucun engagement écrit." : "N'a pas écrit son mot. À dire de vive voix."}</p>`}</section></div>${blocage(p, u)}`;
  }
  function sSuites(p){
    const B = mots(p).filter(u => p.mots[u].bloque), X = Object.values(p.decisions||{});
    return `<div class="pe-f"><h2>${B.length ? "Avant de partir" : "Aucun blocage aujourd'hui"}</h2>${B.length ? `<p class="pe-s">${B.every(u => suiteDe(p, u)) ? "Chaque blocage a son responsable." : "Chaque blocage doit repartir avec un responsable."}</p>${B.map(u => blocage(p, u)).join("")}` : ""}
      <section class="pe-dc"><h3>Décisions</h3>${X.length ? `<ul class="pe-l">${X.map(x => `<li class="fait"><i>${icon("scale", 18)}</i><span>${esc(x.t)}</span></li>`).join("")}</ul>` : ""}<div class="pe-fo un"><input id="pe-dt" maxlength="200" placeholder="Ce qui vient d'être décidé" aria-label="Décision" autocomplete="off"><button class="btn clair" id="pe-do">Noter</button></div><p class="pe-s">Notée aussi dans le registre des décisions.</p></section></div>`;
  }
  function dessiner(){
    if(!scene) return; const p = duJour(); let z = el("pe-scene");
    if(!enDirect(p)){ const etait = !!etapeVue; if(!etait) return; sortir(); if(fini(p)){ toast("Point terminé. Le compte rendu est prêt ✓"); goView("point"); } return; }
    if(!z){ z = document.createElement("div"); z.id = "pe-scene"; z.setAttribute("role", "dialog"); z.setAttribute("aria-modal", "true"); z.setAttribute("aria-label", "Point d'équipe en direct"); z.tabIndex = -1; document.body.append(z); z.focus(); }
    const E = etapes(p), k = p.direct.etape, i = E.indexOf(k), M = meneur(p), neuve = k!==etapeVue, u = k[0]==="p" ? +k.slice(1) : 0, suivant = E[i+1], nom = x => x==="debut" ? "Ouverture" : x==="suites" ? "Pour finir" : userName(+x.slice(1));
    if(neuve){ formulaire = ""; bravosVus = -1; } const sc = z.querySelector(".pe-m"), haut = sc && !neuve ? sc.scrollTop : 0, f = document.activeElement, fid = f && z.contains(f) ? f.id : "", pos = fid && f.type==="text" ? f.selectionStart : null, V = neuve ? [] : [...z.querySelectorAll("input[id],select[id]")].map(x => [x.id, x.value]);
    const ici = Object.keys(p.presents||{}).map(Number);
    z.innerHTML = `<header class="pe-top"><b>Point d'équipe</b><span id="pe-total"></span><div class="pe-ici" title="${esc("Avec vous : "+ici.map(userName).join(", "))}">${ici.slice(0, 6).map(x => avatar(x)).join("")}${ici.length>6 ? `<small>+${ici.length-6}</small>` : ""}</div>${document.documentElement.requestFullscreen ? `<button id="pe-plein" aria-label="Plein écran" title="Plein écran">${icon("screen", 20)}</button>` : ""}<button id="pe-sortir" aria-label="Quitter l'écran du point" title="Quitter">${icon("x", 20)}</button></header>
      <nav class="pe-fil" aria-label="Étapes">${E.map((x, j) => `<button data-pe-e="${x}" class="${j<i ? "fait" : ""}" ${j===i ? 'aria-current="step"' : ""} ${M ? "" : "disabled"} title="${esc(nom(x))}" aria-label="${esc(nom(x))}"><i></i><span>${esc(x[0]==="p" ? nom(x).split(" ")[0] : nom(x))}</span></button>`).join("")}</nav>
      <main class="pe-m ${neuve ? "entre" : ""}"><div>${u ? sPersonne(p, u) : k==="suites" ? sSuites(p) : sDebut(p)}</div></main>
      <footer class="pe-pied">${M ? `<button class="btn clair" id="pe-prec" ${i ? "" : "disabled"}>${icon("back", 17)} Retour</button>${suivant ? `<button class="btn b" id="pe-suiv">${i ? "Ensuite" : "Commencer"} : ${esc(suivant[0]==="p" ? nom(suivant).split(" ")[0] : "pour finir")} ${icon("chevron", 17)}</button>` : `<button class="btn b" id="pe-fin">${icon("check", 17)} Terminer le point</button>`}` : `<p>${esc(userName(p.direct.par))} mène le point.</p><button class="btn clair" id="pe-main">Prendre la main</button>`}</footer>`;
    etapeVue = k; V.forEach(([id, v]) => { const x = el(id); if(x && x.value!==v) x.value = v; }); z.querySelector(".pe-m").scrollTop = haut; if(fid && el(fid)){ el(fid).focus(); if(pos!=null) try{ el(fid).setSelectionRange(pos, pos); }catch(e){} } else if(!z.contains(document.activeElement) && !el("modal").innerHTML) z.focus({ preventScroll:true });
    if(neuve){ const c = z.querySelector("[aria-current]"); if(c && c.scrollIntoView) c.scrollIntoView({ block:"nearest", inline:"center" }); }
    if(u){ const n = Object.keys((p.bravos||{})[u]||{}).length; if(bravosVus>=0 && n>bravosVus) pluie(z); bravosVus = n; } tic(); brancherScene(z, p, u);
  }
  function pluie(z){ if(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return; const d = document.createElement("div"); d.className = "pe-pl"; d.setAttribute("aria-hidden", "true"); d.innerHTML = Array.from({ length:9 }, (_, i) => `<i style="left:${12+i*9.5}%;animation-delay:${(i*37%9)*55}ms">${icon("star", 18+(i%3)*8)}</i>`).join(""); z.append(d); setTimeout(() => d.remove(), 2200); }
  function tic(){
    const p = duJour(); if(!scene || !enDirect(p)) return; const s = Math.max(0, Math.floor((Date.now()-Date.parse(p.direct.depuis))/1000)), T = el("pe-total"), t = el("pe-temps"), a = el("pe-anneau");
    if(T) T.textContent = mmss(Math.max(0, Math.floor((Date.now()-Date.parse(p.debut))/1000))); if(t){ const r = TEMPS-s, x = r>=0 ? mmss(r)+" restantes" : mmss(-r)+" de plus"; if(t.textContent!==x) t.textContent = x; t.classList.toggle("trop", r<0); } if(a){ a.style.strokeDasharray = Math.max(0, 100-s/TEMPS*100)+" 100"; }
  }
  function brancherScene(z, p, u){
    const sur = (id, f) => { const b = el(id); if(b) b.onclick = f; };
    sur("pe-sortir", sortir); sur("pe-plein", () => { if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => toast("Plein écran indisponible sur cet appareil")); });
    sur("pe-prec", () => pas(-1)); sur("pe-suiv", () => pas(1)); sur("pe-fin", () => { const q = duJour(), R = mots(q).filter(x => q.mots[x].bloque && !suiteDe(q, x)).length; if(R) confirmDialog(R>1 ? R+" blocages n'ont pas de responsable. Ils seront notés sans suite dans le compte rendu." : "Un blocage n'a pas de responsable. Il sera noté sans suite dans le compte rendu.", terminer, { title:"Terminer le point ?", ok:"Terminer" }); else terminer(); });
    sur("pe-main", () => ecrire(q => { if(q.statut!=="direct") return false; q.direct.par = session.userId; }).catch(rate("Vous n'avez pas pris la main.")));
    z.querySelectorAll("[data-pe-e]").forEach(b => b.onclick = () => aller(b.dataset.peE)); z.querySelectorAll("[data-pe-cf]").forEach(b => b.onclick = () => { formulaire = "b"+b.dataset.peCf; dessiner(); el("pe-ft").focus(); });
    sur("pe-bravo", () => { const moi = session.userId; ecrire(q => { const B = q.bravos[u] = q.bravos[u]||{}; if(B[moi]) delete B[moi]; else B[moi] = nowISO(); }).catch(rate("Bravo non envoyé.")); });
    sur("pe-fo", async () => {
      const de = +el("pe-fo").dataset.u, title = el("pe-ft").value.trim(), qui = +el("pe-fq").value, due = el("pe-fd").value||""; if(!title) return toast("Écrivez la tâche"); if(envoi) return; envoi = true; const id = uid(), moi = session.userId; let pris = false;
      try{ await ecrire(q => { pris = !suiteDe(q, de); if(!pris) return false; q.suites[id] = { t:title, qui, due, de }; }); if(pris) try{ await wsAdd("ws_tasks", { id, title, desc:"Blocage signalé par "+userName(de)+" au point du "+frDate(today())+".", assignee:qui, priority:"high", due, linkOrder:"", status:"todo", subtasks:[], comments:[], creator:moi, created:nowISO() }); }catch(e){ await ecrire(q => { delete q.suites[id]; }).catch(() => {}); throw e; } formulaire = ""; toast(pris ? "Tâche confiée à "+userName(qui)+" ✓" : "Ce blocage vient d'être confié par quelqu'un d'autre"); dessiner(); }catch(e){ rate("Tâche non créée.")(e); }
      envoi = false;
    });
    const noter = async () => {
      const i = el("pe-dt"), t = i.value.trim(); if(!t || envoi) return; envoi = true; const id = uid(), moi = session.userId; i.value = "";
      try{ await wsAdd(COLL, { id, type:"decision", title:t, body:"Décidé au point d'équipe du "+frDate(today())+".", domain:"Équipe", decidedOn:today(), owner:String(moi), status:"en vigueur", replaces:null, author:moi, created:nowISO() }); await ecrire(q => { q.decisions[id] = { t, par:moi }; }); }catch(e){ const x = el("pe-dt"); if(x && !x.value) x.value = t; rate("Décision non notée.")(e); }
      envoi = false;
    };
    sur("pe-do", noter); const d = el("pe-dt"); if(d) d.onkeydown = e => { if(e.key==="Enter" && !e.isComposing){ e.preventDefault(); noter(); } };
  }
  document.addEventListener("keydown", e => {
    if(!scene || !el("pe-scene") || el("modal").innerHTML) return; const ch = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target||{}).tagName||"");
    if(e.key==="Escape"){ if(formulaire){ formulaire = ""; dessiner(); } else sortir(); } else if(!ch && (e.key==="ArrowRight" || e.key==="PageDown")){ e.preventDefault(); pas(1); } else if(!ch && (e.key==="ArrowLeft" || e.key==="PageUp")){ e.preventDefault(); pas(-1); }
    else if(e.key==="Tab"){ const L = [...el("pe-scene").querySelectorAll("button:not(:disabled),input,select")]; if(!L.length) return; const a = L[0], b = L[L.length-1]; if(!el("pe-scene").contains(document.activeElement) || (e.shiftKey && (document.activeElement===a || document.activeElement===el("pe-scene")))){ e.preventDefault(); (e.shiftKey ? b : a).focus(); } else if(!e.shiftKey && document.activeElement===b){ e.preventDefault(); a.focus(); } }
  });

  /* ---------- ailleurs dans l'application ---------- */
  /* Un rappel discret, sur tous les écrans, tant que le point est en cours */
  function pastille(){
    let b = el("pe-past"); const p = session ? duJour() : null, oui = enDirect(p) && !scene && view!=="point"; if(!oui){ if(b) b.remove(); return; }
    if(!b){ b = document.createElement("button"); b.id = "pe-past"; b.onclick = () => { goView("point"); entrer(); }; document.body.append(b); } b.className = isMobile() ? "tel" : ""; b.innerHTML = `<i></i>Point d'équipe en cours <b>Rejoindre</b>`;
  }
  /* Appelé à chaque lecture des annonces */
  function recevoir(){
    if(!session) return; const p = duJour(), d = enDirect(p) ? p.jour : "";
    if(d && ancienDirect!==d && ancienDirect!==null && p.direct.par!==session.userId){ notifySound(); pushNotif("Le point d'équipe commence", userName(p.direct.par)+" vous attend."); }
    ancienDirect = d; dessiner(); pastille();
  }
  function panneau(){
    const p = duJour(), M = mots(p), d = enDirect(p); if(fini(p) || actifs().length<2) return ""; const mien = M.includes(session.userId), L = actifs().filter(u => !absent(u.id)), n = L.filter(u => M.includes(u.id)).length; if(absent(session.userId) && !d) return "";
    return `<section class="panel pe-pa ${d ? "direct" : ""}"><div class="pe-pt"><b>${d ? "Le point d'équipe a commencé" : mien ? "Votre mot du jour est prêt" : "Préparez le point d'équipe"}</b><span>${d ? esc(userName(p.direct.par))+" le mène." : n ? `${n} mot${n>1 ? "s" : ""} sur ${L.length} ${n>1 ? "sont prêts" : "est prêt"}.` : "Votre journée en quelques touches."}</span></div><div class="pe-ici">${M.slice(0, 5).map(u => avatar(u)).join("")}</div><button class="btn ${mien && !d ? "ghost" : "b"}" id="pe-pa">${d ? "Rejoindre" : mien ? "Ouvrir" : "Écrire mon mot"}</button></section>`;
  }
  function brancherPanneau(){ const b = el("pe-pa"); if(b) b.onclick = () => { const d = enDirect(duJour()); goView("point"); if(d) entrer(); }; }
  function oublier(){ if(scene) sortir(); brouillon = null; edition = false; ancienDirect = null; envoi = false; gSource = null; gListe = []; const b = el("pe-past"); if(b) b.remove(); }
  return { vue, brancher, recevoir, panneau, brancherPanneau, pastille, oublier, duJour, resume, enTete };
})();
window.PE = PE;
