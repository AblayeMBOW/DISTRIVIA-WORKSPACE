/* ============================================================
   DISTRIVIA Workspace — Depuis votre dernière visite
   Au retour, l'essentiel de ce qui s'est passé pendant l'absence : d'abord ce qui attend l'employé, puis les clients, puis l'équipe.
   Chaque ligne mène au bon endroit ; plusieurs se règlent sur place. Calculé dans l'appareil, sans IA ni requête, selon les droits.

   La dernière visite est la dernière fois que l'employé a vraiment touché l'application, sur n'importe lequel de ses appareils :
   un onglet oublié ouvert toute la nuit ne compte pas. Elle est gardée dans sa fiche ws_presence (« actif », « cmd », « absence »),
   qui était déjà écrite chaque minute, et dans le navigateur en secours. Aucune collection nouvelle, aucun changement des règles.
   Tant que « C'est vu » n'a pas été touché, une nouvelle absence prolonge la précédente : rien ne se perd (14 jours au plus).
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const NV = (function(){
  "use strict";
  const PAUSE = 30*60000, MAX = 14*86400000, PANNEAU = 6;
  let V = null, uid = null, pret = false, branche = false, ouverte = false;            // V : { actif, cmd, absence:{ de, a, cmd, vu, maj } }
  const ms = x => { const t = typeof x==="number" ? x : Date.parse(x); return isNaN(t) ? 0 : t; }, pl = (n, s, p) => n+" "+(n>1 ? (p||s+"s") : s), F = n => moneyF(n)+" F";
  const cle = () => "distrivia-ws-visite:"+session.userId, prenom = id => userName(id).split(" ")[0];
  const garder = () => { try{ localStorage.setItem(cle(), JSON.stringify(V)); }catch(e){} };
  const derniere = () => ((gestionState||{}).orders||[]).reduce((a, o) => Math.max(a, +o.id||0), 0);      // les numéros de Gestion ne font que monter
  function fondre(x){                                                    // ce qu'un autre appareil a écrit
    if(!x || !V) return false; const t = ms(x.actif||0), a = x.absence; if(t>V.actif){ V.actif = t; } if(+x.cmd>V.cmd) V.cmd = +x.cmd;
    if(a && a.de && (a.maj||0)>((V.absence||{}).maj||0)){ V.absence = a; return true; } return false;
  }
  /* À l'ouverture, avant le premier signe de présence, qui effacerait l'heure de la dernière visite */
  async function arriver(){
    const moi = session.userId; uid = moi; let loc = {}; try{ loc = JSON.parse(localStorage.getItem(cle()))||{}; }catch(e){}
    V = { actif:ms(loc.actif||0), cmd:+loc.cmd||0, absence:loc.absence||null };
    try{ const d = await delaiMax(fdb.collection("ws_presence").doc(String(moi)).get(), 4000), x = d.exists ? d.data() : null; if(!session || session.userId!==moi) return; if(x) fondre(Object.assign({}, x, { actif:x.actif||ms(x.at) })); }catch(e){}
    if(!session || session.userId!==moi) return; pret = true; bouger(true);
    if(!branche){ branche = true; ["pointerdown","keydown","focus"].forEach(n => window.addEventListener(n, () => bouger(), { passive:true })); document.addEventListener("visibilitychange", () => { if(!document.hidden) bouger(); }); }
  }
  function bouger(debut){
    if(!session || !V || uid!==session.userId || document.hidden) return; const t = Date.now();
    if(V.actif && t-V.actif>PAUSE){
      const p = V.absence, suite = p && !p.vu && t-p.de<MAX; V.absence = { de:suite ? p.de : Math.max(V.actif, t-MAX), a:t, cmd:suite ? p.cmd : V.cmd, vu:0, maj:t };
      if(!debut && !ouverte && view==="home" && !el("modal").innerHTML) setTimeout(() => { if(session && view==="home" && !el("modal").innerHTML) renderMain(); }, 0);
    }
    const c = derniere(); if(c>V.cmd) V.cmd = c; if(debut || t-V.actif>20000){ V.actif = t; garder(); } else V.actif = t;
  }
  const presence = () => V && pret && session && uid===session.userId ? { actif:V.actif, cmd:V.cmd, absence:V.absence } : {};
  function recevoir(rows){ if(!V || !session) return; const x = rows.find(r => r.userId===session.userId); if(x && fondre(x)){ garder(); if(view==="home" && !el("modal").innerHTML) renderMain(); } }
  const encours = () => { const a = V && session && uid===session.userId && V.absence; return a && !a.vu ? a : null; };
  function vu(){ if(!V || !V.absence) return; V.absence = Object.assign({}, V.absence, { vu:Date.now(), maj:Date.now() }); garder(); beat(); }

  /* ---------- ce qui s'est passé ---------- */
  function quand(t){ const d = new Date(t), j = dateCourte(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2, "0")+"-"+String(d.getDate()).padStart(2, "0")).toLowerCase(); return (/^(hier|aujourd)/.test(j) ? j : "le "+j)+" à "+clockHM(d.toISOString()).replace(/^0/, "").replace(":", " h ").replace(" h 00", " h"); }
  const depuis = () => { const a = encours(); return a ? quand(a.de) : ""; };
  const noms = L => { L = [...new Set(L)]; return L.length<3 ? L.join(" et ") : L.slice(0, 2).join(", ")+" et "+pl(L.length-2, "autre"); };
  /* Lignes : { g groupe, p rang, ic ou qui, t titre (HTML), s précision (HTML), d instant, ouvrir, act:[[nom, icône, classe, fonction]] } */
  function lignes(){
    const A = encours(); if(!A) return []; const L = [], moi = session.userId, add = x => L.push(x), C = DistriviaCalcul, fin = A.a+120000, neuf = x => { const t = ms(x); return t>A.de && t<=fin; }, g = s => "«\u00a0"+esc(String(s||"").replace(/\s+/g, " ").slice(0, 90))+"\u00a0»";
    const plusieurs = (T, seuil, un, tous) => { if(T.length>seuil) add(tous(T)); else T.forEach(x => add(un(x))); }, tache = t => () => { const x = wsTasks.find(y => y._id===t._id); if(x) taskDialog(x); };
    /* vous */
    MG.manques(A.de, fin).forEach(c => { const m = c.dernier, n = c.L.length, ou = esc(c.nom.replace(/^# /, "#"));
      if(c.prive || c.cite) add({ g:"vous", p:c.prive ? 1 : 0, qui:m.from, t:c.cite && !c.prive ? `<b>${esc(userName(m.from))}</b> vous cite dans ${ou}` : `<b>${esc(userName(m.from))}</b> vous a écrit${n>1 ? ", "+pl(n, "message") : ""}`, s:esc(MG.extrait(m, 110)), d:ms(m.created), ouvrir:() => MG.voirMessage(m.id||m._id), act:[["Répondre", "reply", "", () => MG.voirMessage(m.id||m._id)]] });
      else add({ g:"equipe", p:3, ic:"chat", t:`${pl(n, "nouveau message", "nouveaux messages")} dans <b>${ou}</b>`, s:"De "+esc(noms(c.L.map(x => prenom(x.from)))), d:ms(m.created), ouvrir:() => MG.voirMessage(c.L[0].id||c.L[0]._id) }); });
    allEmails().filter(e => !e.draft && (e.to||[]).includes(moi) && e.from!==moi && !(e.readBy||[]).includes(moi) && neuf(e.created)).forEach(e => add({ g:"vous", p:2, qui:e.from, t:`E-mail de <b>${esc(userName(e.from))}</b>`, s:esc(e.subject||"(sans objet)"), d:ms(e.created), ouvrir:() => { emailFolder = "inbox"; activeEmail = e._id; markEmailRead(e._id); goView("email"); } }));
    plusieurs(wsApprovals.filter(a => a.status==="pending" && a.requester!==moi && (isAdmin() || a.approver===moi) && neuf(a.created)), 4, a => ({ g:"vous", p:1, qui:a.requester, t:`<b>${esc(userName(a.requester))}</b> attend votre accord`, s:esc(a.title)+(+a.amount ? ", "+F(+a.amount) : ""), d:ms(a.created), ouvrir:() => { apprFilter = "pending"; goView("approvals"); RU.viser(a.title); }, act:[["Approuver", "check", "oui", () => decideApproval(a._id, "approved")], ["Refuser", "x", "non", () => decideApproval(a._id, "rejected")]] }),
      T => ({ g:"vous", p:1, ic:"approve", t:`<b>${T.length} demandes</b> attendent votre accord`, s:"De "+esc(noms(T.map(a => prenom(a.requester)))), d:Math.max(...T.map(a => ms(a.created))), ouvrir:() => { apprFilter = "pending"; goView("approvals"); } }));
    const confiee = t => (t.hist||[]).filter(h => h.by!==moi && /confiée à/i.test(h.txt||"") && neuf(h.at)).pop();
    plusieurs(wsTasks.filter(t => t.assignee===moi && t.status!=="done" && ((neuf(t.created) && t.creator!==moi) || confiee(t))), 3, t => { const h = confiee(t), q = h ? h.by : t.creator; return { g:"vous", p:t.priority==="high" ? 1 : 3, ...(TA.estAuto(t) || !q ? { ic:"task" } : { qui:q }), t:TA.estAuto(t) || !q ? "Nouvelle tâche pour vous" : `<b>${esc(userName(q))}</b> vous confie une tâche`, s:esc(t.title)+(t.due ? ", "+esc(dateCourte(t.due).toLowerCase()) : ""), d:ms(h ? h.at : t.created), ouvrir:tache(t) }; },
      T => ({ g:"vous", p:2, ic:"task", t:`<b>${T.length} nouvelles tâches</b> pour vous`, s:esc(T.slice(0, 2).map(t => t.title).join(", ")), d:Math.max(...T.map(t => ms(t.created))), ouvrir:() => { taskFilter = "mine"; goView("tasks"); } }));
    wsTasks.filter(t => t.assignee===moi || t.creator===moi).forEach(t => { const K = (t.comments||[]).filter(c => c.by!==moi && neuf(c.at)), k = K[K.length-1]; if(k) add({ g:"vous", p:3, qui:k.by, t:`<b>${esc(userName(k.by))}</b> commente ${g(t.title)}`, s:esc(String(k.text||"").slice(0, 110)), d:ms(k.at), ouvrir:tache(t) }); });
    const verdict = (x, quoi, ouvrir) => add({ g:"vous", p:2, ic:x.status==="approved" ? "check" : "x", ton:x.status==="approved" ? "bien" : "mal", t:`${quoi} : <b>${x.status==="approved" ? "accord donné" : "refus"}</b>`, s:(x.decidedBy ? "Par "+esc(userName(x.decidedBy)) : "")+(x.decisionNote ? ", "+g(x.decisionNote) : ""), d:ms(x.decidedAt), ouvrir });
    wsApprovals.filter(a => a.requester===moi && a.decidedBy!==moi && neuf(a.decidedAt)).forEach(a => verdict(a, "Votre demande "+g(a.title), () => { apprFilter = "mine"; goView("approvals"); RU.viser(a.title); }));
    wsLeave.filter(l => l.user===moi && neuf(l.decidedAt)).forEach(l => verdict(l, "Votre congé du "+frDate(l.from), () => goView("leave"))); wsExpenses.filter(x => x.userId===moi && neuf(x.decidedAt)).forEach(x => verdict(x, "Votre note de frais de "+F(+x.amount||0), () => { expFilter = "me"; goView("expenses"); }));
    if(isAdmin()){ wsLeave.filter(l => l.status==="pending" && l.user!==moi && neuf(l.created)).forEach(l => add({ g:"vous", p:2, qui:l.user, t:`<b>${esc(userName(l.user))}</b> demande un congé`, s:"Du "+frDate(l.from)+" au "+frDate(l.to), d:ms(l.created), ouvrir:() => goView("leave") }));
      wsExpenses.filter(x => x.status==="pending" && x.userId!==moi && neuf(x.created)).forEach(x => add({ g:"vous", p:2, qui:x.userId, t:`Note de frais de <b>${esc(x.name||userName(x.userId))}</b>`, s:F(+x.amount||0)+(x.desc ? ", "+esc(x.desc) : ""), d:ms(x.created), ouvrir:() => { expFilter = "pending"; goView("expenses"); } })); }
    /* clients et commandes */
    webThreads.forEach(t => { const K = (t.messages||[]).filter(m => m.from!=="DISTRIVIA" && neuf(m.date)), k = K[K.length-1]; if(k && t.unreadForAdmin && (t.messages||[]).slice(-1)[0]===k) add({ g:"clients", p:1, ic:"store", t:`<b>${esc(threadName(t))}</b> a écrit${K.length>1 ? ", "+pl(K.length, "message") : ""}`, s:esc(String(k.text||"").slice(0, 110)), d:ms(k.date), ouvrir:() => { activeClientThread = t._id; goView("clients"); }, act:[["Répondre", "reply", "", () => { activeClientThread = t._id; goView("clients"); }]] }); });
    const O = ((gestionState||{}).orders||[]).filter(Boolean), voit = wsPeut("creances") || wsPeut("finance"), nomC = o => (gClients().find(c => String(c.id)===String(o.clientId))||{}).name||"Client", dossier = o => () => MG.aller("chan:obj:cmd:"+o.id), jDe = new Date(A.de).toISOString().slice(0, 10);
    const N = O.filter(o => o.status!=="cancelled" && o.createdBy!==session.name && (A.cmd ? +o.id>A.cmd : String(o.date)>jDe) && String(o.date)>=jDe && String(o.date)<=new Date(fin).toISOString().slice(0, 10));
    plusieurs(N, 1, o => ({ g:"clients", p:2, ic:"box", t:`Nouvelle commande de <b>${esc(nomC(o))}</b>`, s:esc(o.num||"")+(voit ? ", "+F(C.orderTotal(o)) : ""), d:0, ouvrir:dossier(o) }), T => ({ g:"clients", p:2, ic:"box", t:`<b>${T.length} nouvelles commandes</b>${voit ? ", "+F(T.reduce((a, o) => a+C.orderTotal(o), 0)) : ""}`, s:esc(noms(T.map(nomC))), d:0, ouvrir:() => goView("deliveries") }));
    const faits = []; O.forEach(o => { if((o.dlv && o.dlv.history) || (o.shipments||[]).length) MG.faits(o).forEach(f => { if(!f.jour && f.t>A.de && f.t<=fin) faits.push({ o, f }); }); });
    const livrees = faits.filter(x => x.f.ico==="box" && x.f.ton==="bien"), rates = faits.filter(x => x.f.ico==="x" && /^Livraison échouée/.test(x.f.txt) && C.deliveryState(x.o)==="echouee");
    rates.forEach(({ o, f }) => add({ g:"clients", p:1, ic:"x", ton:"mal", t:`Livraison échouée chez <b>${esc(nomC(o))}</b>`, s:esc(o.num||"")+f.txt.replace(/^Livraison échouée/, "").replace(/^ :/, ",").replace(" · ", ", "), d:f.t, ouvrir:dossier(o) }));
    plusieurs(livrees, 1, ({ o, f }) => ({ g:"clients", p:4, ic:"truck", ton:"bien", t:`Livraison terminée chez <b>${esc(nomC(o))}</b>`, s:esc(o.num||""), d:f.t, ouvrir:dossier(o) }), T => ({ g:"clients", p:4, ic:"truck", ton:"bien", t:`<b>${T.length} livraisons terminées</b>`, s:esc(noms(T.map(x => nomC(x.o)))), d:Math.max(...T.map(x => x.f.t)), ouvrir:() => goView("deliveries") }));
    if(voit){ const E = []; O.forEach(o => { if(o.status!=="cancelled") C.payEvents(o).forEach(p => { const s = String(p.ts||""), t = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(s) ? ms(s.slice(0, 16).replace(" ", "T")+":00Z") : 0; if(t>A.de && t<=fin) E.push({ o, m:+p.amount||0, t }); }); }); const S = E.reduce((a, e) => a+e.m, 0); if(S>0) add({ g:"clients", p:3, ic:"money", ton:"bien", t:`<b>${F(S)}</b> encaissés`, s:esc(noms(E.filter(e => e.m>0).map(e => nomC(e.o)))), d:Math.max(...E.map(e => e.t)), ouvrir:E.every(e => e.o===E[0].o) ? dossier(E[0].o) : () => goView(wsVoit("dashboard") ? "dashboard" : "deliveries") }); }
    if(wsPeut("ventes")){ const W = webOrdersW.filter(o => o.status==="new" && neuf(o.created)); if(W.length) add({ g:"clients", p:1, ic:"store", t:`<b>${pl(W.length, "commande")} du Portail</b> à traiter dans Gestion`, s:esc(noms(W.map(o => o.client_name||"Client"))), d:Math.max(...W.map(o => ms(o.created))), ouvrir:() => { feedFilter = "ventes"; goView("feed"); } }); }
    /* équipe */
    wsAnnouncements.forEach(a => {
      if(estAnnonce(a) && a.author!==moi && neuf(a.created)) add({ g:"equipe", p:1, ic:"megaphone", t:`Annonce : <b>${esc(a.title)}</b>`, s:esc(String(a.body||"").slice(0, 110))||"Par "+esc(userName(a.author)), d:ms(a.created), ouvrir:() => { goView("announcements"); RU.viser(a.title); } });
      if(a.type==="decision" && a.author!==moi && neuf(a.created)) add({ g:"equipe", p:2, ic:"scale", t:`Décision : <b>${esc(a.title)}</b>`, s:"Par "+esc(userName(a.author)), d:ms(a.created), ouvrir:() => { decFilter = "toutes"; goView("decisions"); RU.viser(a.title); } });
      if(a.type==="projet" && a.author!==moi && neuf(a.created)) add({ g:"equipe", p:3, ic:"target", t:`Nouveau projet : <b>${esc(a.title)}</b>`, s:"Par "+esc(userName(a.author)), d:ms(a.created), ouvrir:() => PJ.ouvrir(a._id) });
      if(a.type==="projet" && a.status==="termine" && neuf(a.closedAt)) add({ g:"equipe", p:3, ic:"check", ton:"bien", t:`Projet terminé : <b>${esc(a.title)}</b>`, s:"", d:ms(a.closedAt), ouvrir:() => PJ.ouvrir(a._id) });
      if(a.type==="point" && a.statut==="fini" && a.jour===today() && (a.direct||{}).par!==moi && neuf(a.fin)) add({ g:"equipe", p:2, ic:"screen", t:"<b>Point d'équipe terminé</b>, le compte rendu est prêt", s:esc(PE.enTete(PE.resume(a))), d:ms(a.fin), ouvrir:() => goView("point") });
      if(a.type==="wiki" && a.author!==moi && neuf(a.created)) add({ g:"equipe", p:5, ic:"book", t:`Nouvelle page : <b>${esc(a.title)}</b>`, s:"Par "+esc(userName(a.author)), d:ms(a.created), ouvrir:() => { wikiCat = "Toutes"; activeWiki = a._id; goView("wiki"); } });
    });
    const T = wsTasks.filter(t => t.status==="done" && neuf(t.doneAt) && t.doneBy && t.doneBy!==moi), M = T.filter(t => t.creator===moi), R = T.filter(t => t.creator!==moi);
    plusieurs(M, 2, t => ({ g:"vous", p:4, qui:t.doneBy, t:`<b>${esc(userName(t.doneBy))}</b> a terminé ${g(t.title)}`, s:"Tâche que vous aviez créée", d:ms(t.doneAt), ouvrir:tache(t) }), K => ({ g:"vous", p:4, ic:"check", ton:"bien", t:`<b>${K.length} tâches que vous aviez créées</b> sont terminées`, s:"Par "+esc(noms(K.map(t => prenom(t.doneBy)))), d:Math.max(...K.map(t => ms(t.doneAt))), ouvrir:() => { taskFilter = "all"; goView("tasks"); } }));
    if(R.length) add({ g:"equipe", p:4, ic:"task", t:`<b>${pl(R.length, "tâche terminée", "tâches terminées")}</b>`, s:"Par "+esc(noms(R.map(t => prenom(t.doneBy)))), d:Math.max(...R.map(t => ms(t.doneAt))), ouvrir:R.length===1 ? tache(R[0]) : () => { taskFilter = "all"; goView("tasks"); } });
    const RANG = { vous:0, clients:1, equipe:2 }; return L.sort((a, b) => a.p-b.p || RANG[a.g]-RANG[b.g] || b.d-a.d);
  }
  const nombre = () => { try{ return lignes().length; }catch(e){ console.warn("nouveautés :", e); return 0; } };

  /* ---------- affichage ---------- */
  let vus = [];
  function ligne(x){ const i = vus.push(x)-1; return `<div class="nv-l"><button class="nv-b" data-nv="${i}">${x.qui ? `<span class="avatar ${teinte(userName(x.qui))}">${initials(userName(x.qui))}</span>` : `<span class="ln-ic ${x.ton||""}">${icon(x.ic, 17)}</span>`}<span class="nv-t"><span>${x.t}</span>${x.s ? `<i>${x.s}</i>` : ""}</span></button>${x.act ? `<span class="ln-b">${x.act.map(([n, ic, c], j) => `<button class="rond ${c}" data-nv-a="${i}.${j}" title="${n}" aria-label="${n}">${icon(ic, 16)}</button>`).join("")}</span>` : ""}</div>`; }
  function panneau(){
    let L; try{ L = lignes(); }catch(e){ console.warn("nouveautés :", e); return ""; } if(!L.length) return ""; vus = []; const n = isMobile() ? 4 : PANNEAU;
    return `<section class="panel nv" id="nv"><h3>Depuis votre dernière visite <span>${esc(depuis())}</span><button class="lien" id="nv-vu">${icon("check", 15)} C'est vu</button></h3><div class="nv-g">${L.slice(0, n).map(ligne).join("")}</div>${L.length>n ? `<button class="lien nv-p" id="nv-tout">Voir les ${L.length} nouveautés</button>` : ""}</section>`;
  }
  function brancher(z){
    const aller = f => { if(ouverte){ ouverte = false; closeModal(); } f(); };
    z.querySelectorAll("[data-nv]").forEach(b => b.onclick = () => aller(vus[+b.dataset.nv].ouvrir)); z.querySelectorAll("[data-nv-a]").forEach(b => b.onclick = () => { const [i, j] = b.dataset.nvA.split("."); aller(vus[+i].act[+j][3]); });
    z.querySelectorAll("#nv-vu,#nv-vu2").forEach(b => b.onclick = () => { vu(); if(ouverte){ ouverte = false; closeModal(); } if(view==="home") renderMain(); toast("C'est noté ✓"); }); const t = z.querySelector("#nv-tout"); if(t) t.onclick = fenetre;
  }
  function brancherPanneau(){ const z = el("nv"); if(z) brancher(z); }
  function fenetre(){
    const L = lignes(); vus = []; ouverte = true; const G = [["vous","Pour vous"],["clients","Clients et commandes"],["equipe","Dans l'équipe"]].map(([k, n]) => [n, L.filter(x => x.g===k)]).filter(x => x[1].length);
    openModal(`<div class="nv-f"><div class="row" style="justify-content:space-between"><h3>Ce que vous avez manqué</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>${L.length ? `<p class="muted">Depuis ${esc(depuis())}.</p>${G.map(([n, K]) => `<h4>${n}</h4>${K.map(ligne).join("")}`).join("")}<div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn" id="nv-vu2">C'est vu</button></div>` : `<p class="empty">Rien de nouveau depuis votre dernière visite.</p>`}</div>`);
    brancher(el("modal"));
  }
  const oublier = () => { V = null; uid = null; pret = false; vus = []; ouverte = false; };
  return { arriver, presence, recevoir, bouger, lignes, nombre, depuis, panneau, brancherPanneau, fenetre, vu, oublier };
})();
window.NV = NV;
