/* ============================================================
   DISTRIVIA Workspace — Projets
   Un projet réunit des tâches, un responsable et une date de fin. L'avancement se calcule sur les tâches : rien à saisir.

   Stockage : ws_announcements (type « projet »), comme les décisions et les relances ; une tâche porte le champ « projet ».
   Aucune collection nouvelle, aucun changement des règles Firestore v2.4. Un projet ne se supprime pas : il se termine ou
   s'abandonne, et son historique reste. Une tâche que l'employé n'a pas le droit de voir n'est ni montrée ni comptée.
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const PJ = (function(){
  "use strict";
  const ETATS = { actif:"En cours", pause:"En pause", termine:"Terminé", abandonne:"Abandonné" };
  /* Modèles : [tâche, jours avant la fin] */
  const MODELES = {
    conteneur:{ nom:"Recevoir un conteneur", art:"camion", T:[["Suivre le bateau et la date d'arrivée",14],["Réunir les papiers de douane",10],["Réserver le transitaire et le camion",7],["Faire de la place au dépôt",3],["Compter la marchandise à l'arrivée",1],["Entrer les quantités et les coûts dans Gestion",0]] },
    client:{ nom:"Gagner un gros client", art:"chemise", T:[["Prendre rendez-vous",21],["Noter ses besoins et ses quantités",17],["Préparer les échantillons",14],["Envoyer le devis",10],["Relancer pour la réponse",5],["Préparer la première livraison",0]] },
    fete:{ nom:"Préparer une fête (Tabaski, Magal…)", art:"carton", T:[["Lister les produits qui partiront le plus",45],["Commander aux fournisseurs",40],["Prévenir les clients et prendre les précommandes",21],["Vérifier les stocks reçus",10],["Prévoir les livreurs et les tournées",5],["Livrer les précommandes",1]] },
    inventaire:{ nom:"Faire l'inventaire", art:"bloc", T:[["Ranger le dépôt par famille",5],["Choisir le jour et prévenir l'équipe",5],["Compter les produits",1],["Recompter les écarts",0],["Corriger les stocks dans Gestion",0]] }
  };
  let ouvert = null, filtre = "actif";
  const pl = (n, s, p) => n+" "+(n>1 ? (p||s+"s") : s);
  const tous = () => wsAnnouncements.filter(a => a.type==="projet");
  const parId = id => tous().find(p => p._id===id)||null;
  const vivants = () => tous().filter(p => p.status==="actif" || p.status==="pause").sort((a, b) => String(a.title).localeCompare(b.title));
  const taches = id => wsTasks.filter(t => t.projet===id);
  const peutGerer = p => isAdmin() || p.lead===session.userId || p.author===session.userId;
  const enCours = p => p.status==="actif" || p.status==="pause";
  function bilan(p){
    const T = taches(p._id), fait = T.filter(t => t.status==="done").length, tard = T.filter(t => t.status!=="done" && t.due && t.due<today()).length, suite = T.filter(t => t.status!=="done").sort((a, b) => (a.due||"9")<(b.due||"9") ? -1 : 1)[0];
    return { n:T.length, fait, tard, suite, pct:T.length ? Math.round(fait/T.length*100) : 0, retard:p.status==="actif" && !!p.due && p.due<today() };
  }
  const barre = b => `<div class="prog ${b.tard || b.retard ? "warn" : ""}"><i style="width:${b.pct}%"></i></div>`;
  const leJour = d => { const x = dateCourte(d); return /^(Aujourd|Demain|Hier)/.test(x) ? x.toLowerCase() : "le "+x; };
  const fin = p => !enCours(p) ? ETATS[p.status]+(p.closedAt ? " "+leJour(p.closedAt) : "") : !p.due ? "Sans date de fin" : (p.due<today() ? "Fin dépassée, prévue " : "Fin prévue ")+leJour(p.due);

  /* ---------- liste ---------- */
  function carte(p){
    const b = bilan(p);
    return `<button class="panel pj-c" data-pj="${esc(p._id)}"><span class="pj-h"><b>${esc(p.title)}</b>${p.status!=="actif" ? `<span class="pill">${ETATS[p.status]}</span>` : ""}</span>
      ${barre(b)}<span class="pj-m"><span>${b.n ? `${b.fait} sur ${pl(b.n, "tâche")}` : "Aucune tâche"}${b.tard ? `<em>, ${b.tard} en retard</em>` : ""}</span><span class="avatar sm ${teinte(userName(p.lead))}" title="${esc(userName(p.lead))}">${initials(userName(p.lead))}</span></span>
      <span class="pj-f ${b.retard?"late":""}">${esc(fin(p))}</span>${b.suite && enCours(p) ? `<span class="pj-f">Ensuite : ${esc(b.suite.title)}</span>` : ""}</button>`;
  }
  function vueListe(){
    const T = tous(), g = { actif:T.filter(enCours), clos:T.filter(p => !enCours(p)), moi:T.filter(p => enCours(p) && (p.lead===session.userId || taches(p._id).some(t => t.assignee===session.userId))) };
    const L = g[filtre].sort((a, b) => filtre==="clos" ? (String(a.closedAt)<String(b.closedAt) ? 1 : -1) : (a.due||"9")<(b.due||"9") ? -1 : 1);
    return `<div class="row barre"><div class="row">${[["actif","En cours"],["moi","Les miens"],["clos","Terminés"]].map(([k, n]) => `<button class="btn sm ${filtre===k?"":"ghost"}" data-pj-f="${k}">${n} (${g[k].length})</button>`).join("")}</div><button class="btn b" id="pj-new">${icon("plus",16)} Nouveau projet</button></div>
      ${L.length ? `<div class="pj-g">${L.map(carte).join("")}</div>` : filtre!=="actif" ? `<div class="panel"><p class="empty">${filtre==="clos" ? "Aucun projet terminé pour l'instant." : "Aucun projet ne vous concerne pour l'instant."}</p></div>` :
      `<section class="panel"><h3>Commencer par un modèle</h3><p class="muted">Les tâches sont créées et datées pour vous. Vous pourrez tout changer.</p><div class="pj-mo">${Object.entries(MODELES).map(([k, m]) => `<button data-pj-mo="${k}"><span class="ln-art tf">${ART.draw(m.art)}</span><b>${esc(m.nom)}</b><span>${pl(m.T.length, "tâche")}</span></button>`).join("")}</div></section>`}`;
  }

  /* ---------- un projet ---------- */
  function histoire(p){
    const L = HA.lignes(p); taches(p._id).forEach(t => HA.lignes(t).forEach(l => L.push(Object.assign({ sur:"« "+t.title+" »" }, l))));
    return L.sort((a, b) => a.at<b.at ? 1 : -1);
  }
  function vueProjet(p){
    const b = bilan(p), H = histoire(p), g = peutGerer(p), opt = users.filter(u => u.active!==false).map(u => `<option value="${u.id}" ${u.id===session.userId?"selected":""}>${esc(u.name)}</option>`).join("");
    return `<button class="lien pj-r" id="pj-retour">${icon("back",15)} Tous les projets</button>
      <section class="panel"><div class="pj-t"><div><h2>${esc(p.title)}</h2><p class="muted">${esc(userName(p.lead))}, responsable. <span class="${b.retard?"late":""}">${esc(fin(p))}.</span></p></div>${p.status!=="actif" ? `<span class="pill">${ETATS[p.status]}</span>` : ""}</div>
        ${p.desc ? `<p class="pj-d">${linkify(esc(p.desc))}</p>` : ""}
        <div class="pj-av"><b>${b.pct} %</b>${barre(b)}<span>${b.n ? `${b.fait} sur ${pl(b.n, "tâche")}` : "Aucune tâche"}${b.tard ? `, <em>${b.tard} en retard</em>` : ""}</span></div>
        <div class="row pj-b"><button class="btn ghost sm" id="pj-conv">${icon("chat",14)} Conversation</button><button class="btn ghost sm" id="pj-rap">${icon("clock",14)} Me le rappeler</button>${g ? `<button class="btn ghost sm" id="pj-mod">${icon("edit",14)} Modifier</button>${enCours(p) ? `<button class="btn ghost sm" data-pj-st="${p.status==="pause"?"actif":"pause"}">${p.status==="pause"?"Reprendre":"Mettre en pause"}</button><button class="btn sm" data-pj-st="termine">${icon("check",14)} Terminer</button>` : `<button class="btn ghost sm" data-pj-st="actif">Rouvrir</button>`}` : ""}</div></section>
      ${enCours(p) ? `<section class="panel pj-a"><input id="pj-at" placeholder="Ajouter une tâche au projet…" aria-label="Nouvelle tâche" autocomplete="off"><select id="pj-aq" aria-label="Pour qui">${opt}</select><input type="date" id="pj-ad" aria-label="Échéance"><button class="btn" id="pj-ao">Ajouter</button></section>` : ""}
      ${tableauTaches(taches(p._id))}
      <section class="panel pj-hi"><h3>Qui a fait quoi</h3>${HA.listeHTML(H.slice(0, 12))}${H.length>12 ? `<details class="su-d"><summary>Voir les ${H.length-12} plus anciennes</summary>${HA.listeHTML(H.slice(12))}</details>` : ""}</section>`;
  }
  const vue = () => { const p = ouvert && parId(ouvert); return p ? vueProjet(p) : vueListe(); };
  function brancher(){
    const p = ouvert && parId(ouvert), sur = (id, f) => { const b = el(id); if(b) b.onclick = f; };
    if(!p){
      document.querySelectorAll("[data-pj]").forEach(b => b.onclick = () => ouvrir(b.dataset.pj)); document.querySelectorAll("[data-pj-f]").forEach(b => b.onclick = () => { filtre = b.dataset.pjF; renderMain(); });
      document.querySelectorAll("[data-pj-mo]").forEach(b => b.onclick = () => fenetre(null, b.dataset.pjMo)); sur("pj-new", () => fenetre(null)); return;
    }
    bindTasks(); sur("pj-retour", () => retour()); sur("pj-conv", () => MG.aller("chan:obj:prj:"+p._id)); sur("pj-rap", () => RP.fenetre({ text:"Faire le point sur « "+p.title+" »", ref:{ k:"projet", id:p._id } })); sur("pj-mod", () => fenetre(p));
    document.querySelectorAll("[data-pj-st]").forEach(b => b.onclick = () => changer(p, b.dataset.pjSt));
    const ajouter = async () => {
      const t = el("pj-at"), title = t.value.trim(); if(!title) return toast("Écrivez la tâche"); const x = tache(p._id, title, +el("pj-aq").value, el("pj-ad").value||""); t.value = "";
      try{ await wsAdd("ws_tasks", x); toast("Tâche ajoutée ✓"); }catch(e){ const c = el("pj-at"); if(c && !c.value) c.value = title; toast("Tâche non enregistrée"); }
    };
    sur("pj-ao", ajouter); const at = el("pj-at"); if(at) at.onkeydown = e => { if(e.key==="Enter"){ e.preventDefault(); ajouter(); } };
  }
  function ouvrir(id){ ouvert = id; closeModal(); goView("projects"); window.scrollTo(0, 0); }
  function retour(){ if(!ouvert) return false; ouvert = null; renderMain(); return true; }
  const oublier = () => { ouvert = null; filtre = "actif"; };

  /* ---------- écriture ---------- */
  const tache = (projet, title, assignee, due) => ({ id:uid(), title, desc:"", assignee, priority:"low", due, linkOrder:"", projet, status:"todo", subtasks:[], comments:[], creator:session.userId, created:nowISO() });
  function changer(p, st){
    const n = taches(p._id).filter(t => t.status!=="done").length, f = async () => { try{ await wsUpdate("ws_announcements", p._id, { status:st, closedAt:st==="termine" || st==="abandonne" ? nowISO() : null }); toast(st==="termine" ? "Projet terminé ✓" : "Projet : "+ETATS[st].toLowerCase()+" ✓"); }catch(e){ toast("Modification refusée"); } };
    if(st==="termine" && n) confirmDialog(`Il reste ${pl(n, "tâche")} à finir. Elles resteront dans l'écran Tâches.`, f, { title:"Terminer ce projet ?", ok:"Terminer" }); else f();
  }
  function fenetre(p, modele){
    const qui = p ? p.lead : session.userId;
    openModal(`<div class="row" style="justify-content:space-between"><h3>${p ? "Modifier le projet" : "Nouveau projet"}</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>
      ${p ? "" : `<label for="pj-m">Partir de</label><select id="pj-m"><option value="">Un projet vide</option>${Object.entries(MODELES).map(([k, m]) => `<option value="${k}" ${k===modele?"selected":""}>${esc(m.nom)}, ${pl(m.T.length, "tâche")}</option>`).join("")}</select>`}
      <label for="pj-n">Nom du projet</label><input id="pj-n" value="${esc(p ? p.title : "")}" placeholder="Ex. Conteneur de février">
      <label for="pj-de">But (facultatif)</label><textarea id="pj-de" rows="3" placeholder="Ce qui doit être obtenu à la fin">${esc(p ? p.desc||"" : "")}</textarea>
      <div class="grid g2"><div><label for="pj-l">Responsable</label><select id="pj-l">${users.filter(u => u.active!==false || u.id===qui).map(u => `<option value="${u.id}" ${u.id===qui?"selected":""}>${esc(u.name)}</option>`).join("")}</select></div><div><label for="pj-e">Fin prévue</label><input type="date" id="pj-e" value="${p ? p.due||"" : ""}"></div></div>
      <div id="pj-ap"></div>
      <div class="row" style="justify-content:space-between;margin-top:16px">${p && enCours(p) ? `<button class="btn r sm" id="pj-ab">Abandonner</button>` : "<span></span>"}<button class="btn" id="pj-ok">${p ? "Enregistrer" : "Créer le projet"}</button></div>`);
    const m = el("pj-m"), jourDe = (due, j) => { if(!due) return ""; const d = new Date(due+"T12:00:00Z"); d.setUTCDate(d.getUTCDate()-j); const k = d.toISOString().slice(0,10); return k<today() ? today() : k; };
    const montrer = () => { const M = m && MODELES[m.value], due = el("pj-e").value; el("pj-ap").innerHTML = M ? `<div class="pj-ap"><b>Tâches créées, à confier ensuite à qui vous voulez</b><ul>${M.T.map(([t, j]) => `<li>${esc(t)}${due ? `<time>${dateCourte(jourDe(due, j))}</time>` : ""}</li>`).join("")}</ul>${due ? "" : `<p class="muted">Donnez une fin prévue pour que chaque tâche reçoive sa date.</p>`}</div>` : ""; };
    if(m) m.onchange = montrer; el("pj-e").onchange = montrer; montrer();
    if(el("pj-ab")) el("pj-ab").onclick = () => confirmDialog("Le projet sera rangé avec les projets terminés. Son historique reste, et vous pourrez le rouvrir.", () => changer(p, "abandonne"), { title:"Abandonner ce projet ?", ok:"Abandonner", danger:true });
    let envoi = false;
    el("pj-ok").onclick = async () => {
      const title = el("pj-n").value.trim(); if(!title) return toast("Donnez un nom au projet"); if(envoi) return; envoi = true;
      const d = { title, desc:el("pj-de").value.trim(), lead:+el("pj-l").value, due:el("pj-e").value||"" }, M = m && MODELES[m.value];
      try{
        if(p){ await wsUpdate("ws_announcements", p._id, d); closeModal(); toast("Projet mis à jour ✓"); return; }
        const id = uid(); await wsAdd("ws_announcements", { id, type:"projet", ...d, status:"actif", author:session.userId, created:nowISO() });
        if(M) await Promise.all(M.T.map(([t, j]) => wsAdd("ws_tasks", tache(id, t, d.lead, jourDe(d.due, j)))));
        toast("Projet créé ✓"); ouvrir(id);
      }catch(e){ envoi = false; toast("Projet non enregistré entièrement. Vérifiez la connexion."); }
    };
  }

  /* ---------- ailleurs dans l'application ---------- */
  const choix = t => { const L = vivants(), a = t && t.projet && parId(t.projet); if(a && !L.includes(a)) L.push(a); return L.length ? `<div><label for="tk-pj">Projet</label><select id="tk-pj"><option value="">Aucun</option>${L.map(p => `<option value="${esc(p._id)}" ${t && t.projet===p._id?"selected":""}>${esc(p.title)}</option>`).join("")}</select></div>` : ""; };
  const marque = t => { const p = t.projet && !(view==="projects" && ouvert) && parId(t.projet); return p ? `<div class="ta-r pj-k">${icon("target",13)}<span>${esc(p.title)}</span></div>` : ""; };
  function panneau(){
    const L = tous().filter(p => p.status==="actif" && (isAdmin() || p.lead===session.userId || taches(p._id).some(t => t.assignee===session.userId))).sort((a, b) => (a.due||"9")<(b.due||"9") ? -1 : 1); if(!L.length) return "";
    return `<section class="panel"><h3>Projets <button class="lien" onclick="goView('projects')">Tous</button></h3>${L.slice(0, 4).map(p => { const b = bilan(p); return `<button class="obj pj-o" data-pj="${esc(p._id)}"><div><b>${esc(p.title)}</b><span>${b.pct} %</span></div>${barre(b)}<small class="${b.retard || b.tard ? "late" : ""}">${b.tard ? pl(b.tard, "tâche")+" en retard" : esc(fin(p))}</small></button>`; }).join("")}</section>`;
  }
  const brancherPanneau = () => document.querySelectorAll(".pj-o[data-pj]").forEach(b => b.onclick = () => ouvrir(b.dataset.pj));
  return { tous, parId, taches, bilan, vue, brancher, ouvrir, retour, fenetre, choix, marque, panneau, brancherPanneau, oublier, fin, ETATS };
})();
window.PJ = PJ;
