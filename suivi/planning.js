/* ============================================================
   DISTRIVIA Workspace — Planning d'équipe
   Une ligne par personne, une colonne par jour : tâches, livraisons de Gestion, absences, fins de projet, réunions, et ses
   propres rappels. Remplace l'ancien calendrier, dont la vue du mois est gardée.

   Rien n'est enregistré ici : tout est lu dans les données existantes. Déplacer une tâche change son échéance et son
   responsable, comme dans sa fiche (même historique). Une livraison se modifie dans Gestion, jamais ici.
   Droits : les tâches viennent de wsTasks, déjà filtrées ; les livraisons n'ont aucun montant ; le motif d'une absence et les
   demandes en attente sont réservés aux RH, à l'administrateur et à l'intéressé ; un rappel ne se voit que chez son destinataire.
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const PL = (function(){
  "use strict";
  const TYPES = { task:["Tâches","task"], livr:["Livraisons","truck"], leave:["Absences","leave"], projet:["Fins de projet","target"], meet:["Réunions","video"], rappel:["Mes rappels","clock"] };
  const MAX = 4;                                                        // éléments montrés par case avant « + 2 autres »
  let mode = "semaine", ancre = "", jour = "", qui = "tous", caches = new Set(), ouvertes = new Set(), vus = new Map(), glisse = null, enAttente = false;

  /* ---------- dates : toujours des chaînes AAAA-MM-JJ ---------- */
  const D = k => new Date(k+"T12:00:00Z"), plus = (k, n) => { const d = D(k); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0, 10); };
  const lundi = k => plus(k, -((D(k).getUTCDay()+6)%7)), dire = (k, o) => D(k).toLocaleDateString("fr-FR", { timeZone:"UTC", ...o });
  const jourLong = k => dire(k, { weekday:"long", day:"numeric", month:"long" }), leJour = k => k===today() ? "aujourd'hui" : k===plus(today(), 1) ? "demain" : dire(k, { weekday:"long", day:"numeric" });
  const majus = s => s[0].toUpperCase()+s.slice(1), pl = (n, s, p) => n+" "+(n>1 ? p||s+"s" : s);
  function titreSemaine(a){ if(isMobile()){ const b = plus(a, 6), c = { day:"numeric", month:"short" }; return dire(a, a.slice(0, 7)===b.slice(0, 7) ? { day:"numeric" } : c)+" au "+dire(b, a.slice(0, 4)!==today().slice(0, 4) ? { ...c, year:"numeric" } : c); }
    const b = plus(a, 6), m = a.slice(0, 7)===b.slice(0, 7), an = b.slice(0, 4)!==today().slice(0, 4) || a.slice(0, 4)!==b.slice(0, 4);
    return "Semaine du "+dire(a, m ? { day:"numeric" } : { day:"numeric", month:"long", ...(a.slice(0, 4)!==b.slice(0, 4) ? { year:"numeric" } : {}) })+" au "+dire(b, { day:"numeric", month:"long", ...(an ? { year:"numeric" } : {}) }); }

  /* Sept colonnes ne se lisent pas sur un écran étroit : téléphone et petite tablette montrent un jour à la fois */
  const etroit = () => isMobile() || window.innerWidth<1000;
  let _etroit = null; window.addEventListener("resize", () => { if(typeof session==="undefined" || !session || view!=="calendar") return; const e = etroit(); if(_etroit!==null && e!==_etroit && !isMobile()) renderMain(); _etroit = e; });

  /* ---------- ce qui est prévu entre deux jours ---------- */
  const actif = id => users.some(u => u.id===id && u.active!==false);
  const ligneDe = id => actif(id) ? "u"+id : "";                          // compte fermé ou absent : « Sans responsable »
  function ligneLivreur(nom){ if(!nom) return ""; const u = users.find(u => u.active!==false && u.name===nom); return u ? "u"+u.id : "x"+nom; }
  const moi = () => "u"+session.userId;
  let gSource = null, gListe = [];
  function livraisons(){ if(gSource!==gestionState){ gSource = gestionState; gListe = gestionDeliveries(true); } return gListe; }
  const livree = d => d.st==="livree" || d.st==="retournee";
  const voitConge = l => wsPeut("rh") || concerne(l.user);
  function tacheE(t){ return { k:"task", id:t._id, d:t.due, l:ligneDe(t.assignee), t:t.title, s:[t.linkOrder, t.projet && PJ.parId(t.projet) ? PJ.parId(t.projet).title : ""].filter(Boolean).join(", "), fait:t.status==="done", tard:t.status!=="done" && t.due<today(), urgent:t.priority==="high" && t.status!=="done", ouvrir:() => { const x = wsTasks.find(y => y._id===t._id); if(x) taskDialog(x); } }; }
  function livraisonE(d){ const f = livree(d); return { k:"livr", id:String(d.o.id), d:String((f ? d.o.deliveredDate||d.planned||d.o.date : d.planned)||"").slice(0, 10), l:ligneLivreur(d.driver), t:d.client, s:[d.o.num, DLV_LABEL[d.st]||""].filter(Boolean).join(", "), fait:f, tard:!f && !!d.planned && d.planned<today(), ouvrir:() => ficheLivraison(d) }; }
  /* Absences approuvées ; une demande en attente n'est montrée qu'à ceux qui la voient déjà dans Congés */
  function absences(de, a){
    const L = [];
    wsLeave.filter(l => l.from && l.to && l.from<=a && l.to>=de && (l.status==="approved" || (l.status==="pending" && voitConge(l)))).forEach(l => {
      if(!actif(l.user)) return;
      for(let k = l.from<de ? de : l.from; k<=l.to && k<=a; k = plus(k, 1)) L.push({ k:"leave", id:l._id, d:k, l:"u"+l.user, t:l.status==="pending" ? "Congé demandé" : voitConge(l) ? l.type : "Absent", s:"Du "+dateCourte(l.from).toLowerCase()+" au "+dateCourte(l.to).toLowerCase(), attente:l.status==="pending", ouvrir:() => goView("leave") });
    });
    return L;
  }
  function elements(de, a){
    const dans = k => k>=de && k<=a, L = absences(de, a);
    wsTasks.forEach(t => { if(t.due && dans(t.due)) L.push(tacheE(t)); });
    livraisons().forEach(d => { const e = livraisonE(d); if(e.d && dans(e.d)) L.push(e); });
    PJ.tous().filter(p => p.status==="actif" && p.due && dans(p.due)).forEach(p => L.push({ k:"projet", id:p._id, d:p.due, l:ligneDe(p.lead), t:"Fin : "+p.title, s:"Fin prévue du projet", tard:p.due<today(), ouvrir:() => PJ.ouvrir(p._id) }));
    wsAnnouncements.filter(x => x.type==="meeting" && dans(String(x.created).slice(0, 10))).forEach(x => L.push({ k:"meet", id:x._id, d:String(x.created).slice(0, 10), l:ligneDe(x.author), t:x.title||"Réunion", s:"", ouvrir:() => goView("meeting") }));
    RP.occurrences(de, a).forEach(o => L.push({ k:"rappel", id:o.id, d:o.date, l:moi(), t:o.heure+" "+o.text, s:"Visible par vous seul", ouvrir:() => o.du ? goView("rappels") : RP.fenetre({ rappel:o.r }) }));
    return L;
  }
  const ORDRE = { leave:0, meet:1, rappel:2, livr:3, task:4, projet:5 };
  const trier = L => L.sort((a, b) => ORDRE[a.k]-ORDRE[b.k] || !!a.fait-!!b.fait || (a.t<b.t ? -1 : 1));
  const montrer = L => L.filter(e => !caches.has(e.k) && (qui==="tous" || e.l===moi()));
  const aFaire = e => (e.k==="task" || e.k==="livr") && !e.fait;
  /* Ce qui aurait dû être fini avant le jour donné */
  const retards = avant => [...wsTasks.filter(t => t.status!=="done" && t.due && t.due<avant).map(tacheE), ...livraisons().map(livraisonE).filter(e => e.tard && e.d<avant)].sort((a, b) => a.d<b.d ? -1 : 1);
  /* Du travail confié à quelqu'un un jour où il est absent */
  function conflits(L){
    const abs = new Set(L.filter(e => e.k==="leave" && !e.attente).map(e => e.l+"|"+e.d)), g = new Map();
    L.filter(e => aFaire(e) && e.d>=today() && abs.has(e.l+"|"+e.d) && (qui==="tous" || e.l===moi())).forEach(e => { const c = e.l+"|"+e.d; if(!g.has(c)) g.set(c, []); g.get(c).push(e); });
    return [...g.values()].sort((a, b) => a[0].d<b[0].d ? -1 : 1);
  }

  /* ---------- lignes ---------- */
  const nomDe = l => l==="" ? "Sans responsable" : l[0]==="x" ? l.slice(1) : userName(+l.slice(1));
  function lignes(L){
    if(qui==="moi") return [moi()];
    const U = users.filter(u => u.active!==false).sort((a, b) => (b.id===session.userId)-(a.id===session.userId) || String(a.name).localeCompare(b.name)).map(u => "u"+u.id), X = [...new Set(L.filter(e => e.l[0]==="x").map(e => e.l))].sort();
    return [...(L.some(e => e.l==="") ? [""] : []), ...U, ...X];
  }
  const portrait = (l, t) => l==="" ? `<span class="avatar ${t||""} pl-nul">${icon("users", 15)}</span>` : `<span class="avatar ${t||""} ${teinte(nomDe(l))}">${initials(nomDe(l))}</span>`;
  const cle = e => e.k+":"+e.id+":"+e.d;
  const etat = e => e.fait ? "terminé" : e.tard ? "en retard" : e.attente ? "en attente" : "";
  function puce(e){
    const c = cle(e); vus.set(c, e);
    const g = e.k==="task", b = g ? `div role="button" tabindex="0" draggable="true"` : "button";          // Firefox ne laisse pas glisser un <button>
    return `<${b} class="cal-ev pl-e ${e.k}${e.fait ? " fait" : e.tard ? " tard" : ""}${e.attente ? " attente" : ""}" id="pl-e-${esc(c)}" data-pl="${esc(c)}" title="${esc([e.t, e.s, etat(e)].filter(Boolean).join(" · "))}">${icon(e.fait ? "check" : TYPES[e.k][1], 13)}<span>${esc(e.t)}</span>${etat(e) ? `<i class="pl-lu">, ${etat(e)}</i>` : ""}</${g ? "div" : "button"}>`;
  }

  /* ---------- barre commune ---------- */
  const seg = (nom, choix, v) => `<div class="pl-seg" role="group" aria-label="${nom}">${choix.map(([k, n]) => `<button id="pl-${k}" data-pl-v="${k}" aria-pressed="${v===k}">${n}</button>`).join("")}</div>`;
  const ailleurs = () => mode==="mois" ? ancre.slice(0, 7)!==today().slice(0, 7) : jour!==today();
  function barre(titre){
    return `<div class="pl-h"><h3>${esc(titre)}</h3><div class="pl-nav"><button class="btn ghost sm" id="pl-prec" aria-label="${mode==="mois" ? "Mois précédent" : "Semaine précédente"}">${icon("back", 16)}</button>${isMobile() && ailleurs()===false ? "" : `<button class="btn ghost sm" id="pl-auj">Aujourd'hui</button>`}<button class="btn ghost sm" id="pl-suiv" aria-label="${mode==="mois" ? "Mois suivant" : "Semaine suivante"}">${icon("chevron", 16)}</button></div>
      <div class="pl-o">${seg("Qui", [["tous","Équipe"],["moi","Moi"]], qui)}${seg("Période", [["semaine","Semaine"],["mois","Mois"]], mode)}${isMobile() || (mode==="semaine" && etroit()) ? "" : `<button class="btn b" id="pl-new">${icon("plus", 16)} Nouvelle tâche</button>`}</div></div>`;
  }
  const filtres = () => `<div class="pl-f" role="group" aria-label="Afficher">${Object.entries(TYPES).map(([k, [n]]) => `<button id="pl-f-${k}" data-pl-f="${k}" class="${k}" aria-pressed="${!caches.has(k)}"><i></i>${n}</button>`).join("")}</div>`;
  function alertes(C){
    if(!C.length) return "";
    return `<section class="pl-al" role="status">${C.slice(0, 3).map(G => `<div>${icon("leave", 17)}<p><b>${esc(nomDe(G[0].l))}</b>, absence ${esc(leJour(G[0].d))}. ${G.length>1 ? "Prévus" : "Prévu"} ce jour-là : ${G.slice(0, 4).map(e => { vus.set(cle(e), e); return `<button class="lien" data-pl="${esc(cle(e))}">${esc(e.k==="livr" ? "livraison "+e.t : e.t)}</button>`; }).join(", ")}${G.length>4 ? ` et ${pl(G.length-4, "autre")}` : ""}.</p></div>`).join("")}${C.length>3 ? `<p class="muted">Et ${pl(C.length-3, "autre cas", "autres cas")} cette semaine.</p>` : ""}</section>`;
  }
  function sansDate(){
    if(caches.has("livr")) return ""; const n = livraisons().filter(d => !livree(d) && !d.planned && (qui==="tous" || ligneLivreur(d.driver)===moi())).length; if(!n) return "";
    return `<p class="pl-pied">${pl(n, "livraison")} sans date prévue, absente${n>1 ? "s" : ""} du planning. La date se choisit dans Gestion, fenêtre « Livraison ». <button class="lien" id="pl-dlv">Voir les livraisons</button></p>`;
  }

  /* ---------- semaine, ordinateur ---------- */
  function vueSemaine(){
    const J = [0,1,2,3,4,5,6].map(i => plus(ancre, i)), T = elements(J[0], J[6]), L = montrer(T), t0 = today(), R = J.includes(t0) ? retards(J[0]) : [];
    const plein = J.map(j => L.some(e => e.d===j)), col = j => { const w = D(j).getUTCDay(); return (w===0 || w===6) && !plein[J.indexOf(j)] ? "we" : ""; };
    const abs = new Set(T.filter(e => e.k==="leave" && !e.attente).map(e => e.l+"|"+e.d));
    return `${barre(titreSemaine(ancre))}${alertes(conflits(T))}${filtres()}
      <div class="panel pl-p"><table class="pl-t"><colgroup><col class="qui">${J.map(j => `<col class="${col(j)}">`).join("")}</colgroup>
        <thead><tr><th scope="col"><span class="pl-lu">Personne</span></th>${J.map(j => `<th scope="col" class="${j===t0 ? "auj" : ""}" ${j===t0 ? 'aria-current="date"' : ""}><span>${dire(j, { weekday:"short" }).replace(".", "")}</span> <b>${+j.slice(8)}</b></th>`).join("")}</tr></thead>
        <tbody>${lignes(L).map(l => {
          const M = L.filter(e => e.l===l), n = M.filter(aFaire).length, r = R.filter(e => e.l===l && !caches.has(e.k)).length;
          return `<tr><td role="rowheader"><div class="pl-q">${portrait(l, "sm")}<div><b>${esc(nomDe(l))}</b><span>${l[0]==="x" ? "Livreur, " : ""}${n ? n+" à faire" : "rien à faire"}</span>${r ? `<button class="lien late" id="pl-r-${esc(l)}" data-pl-r="${esc(l)}">${r} en retard</button>` : ""}</div></div></td>${J.map(j => {
            const c = l+"|"+j, E = trier(M.filter(e => e.d===j)), tout = ouvertes.has(c) || E.length<=MAX+1;
            return `<td class="${[abs.has(c) ? "abs" : "", j===t0 ? "auj" : "", l[0]==="u" ? "libre" : ""].join(" ")}" ${l[0]==="u" ? `title="Nouvelle tâche pour ${esc(nomDe(l))}, ${esc(jourLong(j))}"` : ""} data-pl-c="${esc(c)}">${(tout ? E : E.slice(0, MAX)).map(puce).join("")}${tout ? "" : `<button class="lien pl-plus" id="pl-p-${esc(c)}" data-pl-p="${esc(c)}">+ ${E.length-MAX} autres</button>`}</td>`; }).join("")}</tr>`; }).join("")}</tbody></table></div>
      ${sansDate()}<p class="pl-pied">Glissez une tâche vers un autre jour ou une autre personne pour la déplacer, ou ouvrez-la pour changer sa date.</p>`;
  }

  /* ---------- semaine, téléphone : un jour à la fois ---------- */
  function rangee(e){ const c = cle(e); vus.set(c, e); return `<button class="ln pl-l${e.fait ? " fait" : ""}" id="pl-e-${esc(c)}" data-pl="${esc(c)}"><span class="ln-ic ${e.k}">${icon(e.fait ? "check" : TYPES[e.k][1], 18)}</span><span class="ln-t"><b>${esc(e.t)}</b>${e.s ? `<span>${esc(e.s)}</span>` : ""}</span>${e.fait ? `<time>Terminé</time>` : e.tard ? `<time class="late">${e.d<jour ? dateCourte(e.d) : "En retard"}</time>` : e.urgent ? `<time class="late">Urgent</time>` : ""}</button>`; }
  function vueJour(){
    const J = [0,1,2,3,4,5,6].map(i => plus(ancre, i)), T = elements(J[0], J[6]), L = montrer(T), t0 = today(), A = L.filter(e => e.d===jour), R = jour===t0 ? retards(t0).filter(e => !caches.has(e.k) && (qui==="tous" || e.l===moi())) : [], G = lignes(A).filter(l => A.some(e => e.l===l));
    return `${barre(titreSemaine(ancre))}
      <div class="pl-j" role="group" aria-label="Jour">${J.map(j => { const n = L.filter(e => e.d===j && !e.fait && e.k!=="leave").length; return `<button id="pl-j-${j}" data-pl-j="${j}" class="${j===t0 ? "auj" : ""}" aria-pressed="${j===jour}" aria-label="${esc(jourLong(j))}, ${n ? pl(n, "élément") : "rien de prévu"}"><span>${dire(j, { weekday:"short" }).replace(".", "")}</span><b>${+j.slice(8)}</b><i>${n||""}</i></button>`; }).join("")}</div>
      ${filtres()}${alertes(conflits(T.filter(e => e.d===jour)))}
      <div class="pl-jt"><h3>${esc(majus(jourLong(jour)))}</h3><button class="btn b sm" id="pl-new" aria-label="Nouvelle tâche ce jour-là">${icon("plus", 15)} Tâche</button></div>
      ${G.length ? G.map(l => `<section class="panel pl-g"><h4>${portrait(l, "sm")} ${esc(nomDe(l))}</h4>${trier(A.filter(e => e.l===l)).map(rangee).join("")}</section>`).join("") : `<section class="panel"><div class="rien"><span class="ln-art tf">${ART.draw("bloc")}</span><p>Rien de prévu ce jour-là.</p></div></section>`}
      ${R.length ? `<details class="panel pl-g pl-ret"><summary>${pl(R.length, "élément")} en retard</summary>${R.map(rangee).join("")}</details>` : ""}${sansDate()}`;
  }

  /* ---------- mois ---------- */
  function vueMois(){
    const m = ancre.slice(0, 7), un = m+"-01", debut = lundi(un), t0 = today(), J = []; for(let k = debut; k.slice(0, 7)<=m || J.length%7; k = plus(k, 1)) J.push(k);
    const L = montrer(elements(un, plus(plus(un, 31).slice(0, 7)+"-01", -1))), tel = isMobile(), au = j => trier(L.filter(e => e.d===j)), nom = e => (e.k==="leave" ? nomDe(e.l)+" — " : "")+e.t;
    const suite = J.filter(j => j.slice(0, 7)===m && (j>=t0 || m!==t0.slice(0, 7)) && L.some(e => e.d===j));
    return `${barre(majus(dire(un, { month:"long", year:"numeric" })))}${filtres()}
      <div class="panel cal"><div class="cal-grid">${["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map(d => `<div class="cal-dow">${d}</div>`).join("")}</div><div class="cal-grid">
        ${J.map(j => { if(j.slice(0, 7)!==m) return `<div class="cal-cell other"><div class="d">${+j.slice(8)}</div></div>`; const E = au(j);
          return `<div class="cal-cell ${j===t0 ? "today" : ""}"><button class="d" id="pl-m-${j}" data-pl-m="${j}" aria-label="${esc(jourLong(j))}, ${E.length ? pl(E.length, "élément") : "rien de prévu"}">${+j.slice(8)}</button>${E.slice(0, 3).map(e => tel ? `<span class="cal-ev ${e.k}"></span>` : puce(Object.assign({}, e, { t:e.k==="leave" ? nomDe(e.l) : e.t, s:e.k==="leave" ? e.t+", "+e.s.toLowerCase() : e.s }))).join("")}${E.length>3 ? `<span class="pl-n">+${E.length-3}</span>` : ""}</div>`; }).join("")}</div></div>
      <div class="panel cal-liste"><h3>${m===t0.slice(0, 7) ? "À venir" : "Ce mois-là"}</h3>${suite.length ? suite.map(j => `<div class="ln"><time>${dateCourte(j)}</time><div class="ln-t">${au(j).map(e => `<span class="cal-l ${e.k}">${esc(nom(e))}</span>`).join("")}</div></div>`).join("") : `<p class="empty">Rien de prévu.</p>`}</div>`;
  }

  function vue(){ if(!ancre) aller(today()); _etroit = etroit(); vus = new Map(); return mode==="mois" ? vueMois() : etroit() ? vueJour() : vueSemaine(); }
  function aller(k){ jour = k; ancre = mode==="mois" ? k : lundi(k); ouvertes.clear(); }

  /* ---------- fenêtres ---------- */
  function ficheLivraison(d){
    const f = livree(d), lig = (n, v) => v ? `<div><dt>${n}</dt><dd>${v}</dd></div>` : "";
    openModal(`<div class="row" style="justify-content:space-between"><h3>Livraison ${esc(d.o.num||"")}</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>
      <dl class="pl-d">${lig("Client", esc(d.client))}${lig("Adresse", esc(d.address))}${lig("Téléphone", d.phone ? `<a href="tel:${esc(String(d.phone).replace(/[^+\d]/g, ""))}">${esc(d.phone)}</a>` : "")}${lig("État", esc(DLV_LABEL[d.st]||d.st)+(d.st==="partielle" ? ` (${d.done} sur ${d.n})` : ""))}${lig("Livreur", esc(d.driver||"Non attribué"))}${lig(f ? "Livrée" : "Date prévue", esc(dateCourte(f ? d.o.deliveredDate : d.planned)))}${lig("Dernier motif", esc(f ? "" : d.lastMotif))}</dl>
      <p class="muted">La date et le livreur se changent dans Gestion, fenêtre « Livraison ».</p>
      <div class="row pl-da">${d.address && !f ? `<a class="btn ghost" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.address)}" target="_blank" rel="noopener">${icon("map", 15)} Carte</a>` : ""}<button class="btn" id="pl-disc">${icon("chat", 15)} En discuter</button></div>`);
    el("pl-disc").onclick = () => { closeModal(); MG.aller("chan:obj:cmd:"+d.o.id); };
  }
  function fenetreRetards(l){
    const R = retards(ancre).filter(e => e.l===l && !caches.has(e.k));
    openModal(`<div class="row" style="justify-content:space-between"><h3>En retard : ${esc(nomDe(l))}</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div><p class="muted">Prévu avant cette semaine et pas encore terminé.</p><div class="pl-fr">${R.map(rangee).join("")}</div>`);
    document.querySelectorAll(".pl-fr [data-pl]").forEach((b, i) => b.onclick = () => R[i].ouvrir());
  }

  /* ---------- déplacer une tâche ---------- */
  function annoncer(msg, annuler){
    toast(msg); const t = el("toast"), b = document.createElement("button"); b.className = "pl-ann"; b.textContent = "Annuler"; b.onclick = () => { t.style.display = "none"; annuler(); };
    t.append(b); clearTimeout(t._t); t._t = setTimeout(() => t.style.display = "none", 7000);
  }
  const ecrire = (id, p) => wsUpdate("ws_tasks", id, p).catch(() => { toast("Déplacement non enregistré. Vérifiez la connexion."); renderMain(); });
  function deplacer(id, c){
    const t = wsTasks.find(x => x._id===id), i = c.lastIndexOf("|"), l = c.slice(0, i), due = c.slice(i+1); if(!t) return;
    const p = {}; if(due!==t.due) p.due = due; if(l[0]==="u" && +l.slice(1)!==t.assignee) p.assignee = +l.slice(1);
    if(l[0]==="x") return toast("Ce livreur n'a pas de compte : la tâche ne peut pas lui être confiée"); if(!Object.keys(p).length) return;
    const avant = {}; Object.keys(p).forEach(k => avant[k] = t[k]===undefined ? null : t[k]);
    const a = p.assignee||t.assignee, absent = absences(due, due).some(e => e.l==="u"+a && !e.attente);
    ecrire(id, p); annoncer((p.assignee ? "Tâche confiée à "+userName(a)+(p.due ? ", "+leJour(due) : "") : "Tâche déplacée à "+leJour(due))+(absent ? ". Attention, absence ce jour-là" : " ✓"), () => ecrire(id, avant));
  }
  function brancherGlisser(z){
    const nettoyer = () => z.querySelectorAll(".vise").forEach(x => x.classList.remove("vise"));
    z.querySelectorAll(".pl-e[draggable]").forEach(b => {
      b.addEventListener("dragstart", ev => { const e = vus.get(b.dataset.pl); if(!e) return; glisse = e.id; ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", e.t); b.classList.add("pris"); });
      b.addEventListener("dragend", () => { glisse = null; b.classList.remove("pris"); nettoyer(); if(enAttente){ enAttente = false; renderMain(); } });
    });
    z.querySelectorAll("[data-pl-c]").forEach(c => {
      c.addEventListener("dragover", ev => { if(!glisse) return; ev.preventDefault(); if(!c.classList.contains("vise")){ nettoyer(); c.classList.add("vise"); } });
      c.addEventListener("drop", ev => { if(!glisse) return; ev.preventDefault(); const id = glisse; glisse = null; nettoyer(); deplacer(id, c.dataset.plC); });
    });
  }
  /* Une mise à jour qui arrive pendant un glisser attend la fin du geste */
  function occupe(){ if(glisse && view==="calendar" && document.querySelector(".pl-t .pris")){ enAttente = true; return true; } glisse = null; return false; }

  function brancher(){
    const z = el("content"), sur = (id, f) => { const b = el(id); if(b) b.onclick = f; }, tous = (q, f) => z.querySelectorAll(q).forEach(b => b.onclick = () => f(b));
    const pas = s => { if(mode==="mois"){ const d = D(ancre.slice(0, 7)+"-01"); d.setUTCMonth(d.getUTCMonth()+s); aller(d.toISOString().slice(0, 10)); } else { const j = plus(jour, 7*s); aller(j); } renderMain(); };
    sur("pl-prec", () => pas(-1)); sur("pl-suiv", () => pas(1)); sur("pl-auj", () => { aller(today()); renderMain(); });
    sur("pl-new", () => taskDialog(null, { due:mode==="semaine" && etroit() ? jour : "", assignee:session.userId })); sur("pl-dlv", () => goView("deliveries"));
    tous("[data-pl-v]", b => { const v = b.dataset.plV; if(v==="tous" || v==="moi") qui = v; else if(v!==mode){ mode = v; const t = today(); aller(v==="semaine" && ancre.slice(0, 7)===t.slice(0, 7) ? t : v==="semaine" ? ancre.slice(0, 7)+"-01" : jour); } renderMain(); });
    tous("[data-pl-f]", b => { const k = b.dataset.plF; caches.has(k) ? caches.delete(k) : caches.add(k); renderMain(); });
    tous("[data-pl-j]", b => { jour = b.dataset.plJ; renderMain(); }); tous("[data-pl-m]", b => { mode = "semaine"; aller(b.dataset.plM); renderMain(); });
    tous("[data-pl]", b => { const e = vus.get(b.dataset.pl); if(e) e.ouvrir(); }); tous("[data-pl-p]", b => { ouvertes.add(b.dataset.plP); renderMain(); }); tous("[data-pl-r]", b => fenetreRetards(b.dataset.plR));
    z.querySelectorAll("td.libre").forEach(c => c.onclick = ev => { if(ev.target!==c) return; const [l, d] = c.dataset.plC.split("|"); taskDialog(null, { due:d, assignee:+l.slice(1) }); });      // le vide d'une case : nouvelle tâche
    z.querySelectorAll("div[data-pl]").forEach(b => b.onkeydown = ev => { if(ev.key==="Enter" || ev.key===" "){ ev.preventDefault(); b.click(); } });
    brancherGlisser(z);
  }
  function oublier(){ mode = "semaine"; ancre = jour = ""; qui = "tous"; caches = new Set(); ouvertes = new Set(); vus = new Map(); glisse = null; enAttente = false; gSource = null; gListe = []; }
  return { vue, brancher, occupe, oublier, elements, conflits, deplacer };
})();
window.PL = PL;
