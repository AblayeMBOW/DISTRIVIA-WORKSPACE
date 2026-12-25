/* ============================================================
   DISTRIVIA Workspace — Rappels
   « Rappeler Hôtel Azur demain à 9 h » : une phrase suffit. Un rappel est pour soi ou pour un collègue, une fois ou répété.

   Privé : enregistré dans ws_messages (type « rappel »), que les règles Firestore v2.4 ne laissent lire qu'à l'auteur et au
   destinataire. Le destinataire n'a le droit de modifier que « reactions » : son suivi y est rangé, reactions.suivi = { at, fait }.
   Sans serveur : un rappel sonne quand le Workspace est ouvert, sinon il attend à la prochaine ouverture. L'écran le dit.
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const RP = (function(){
  "use strict";
  const JOUR = 86400000, REP = { "":"Une seule fois", jour:"Chaque jour", semaine:"Chaque semaine", mois:"Chaque mois" };
  let brut = [], signature = "", lues = false, sonnes = new Set(), reduit = false, minute = "";
  const idDe = r => r._id||r.id, deux = n => String(n).padStart(2, "0");
  const jourDe = d => d.getFullYear()+"-"+deux(d.getMonth()+1)+"-"+deux(d.getDate()), heureDe = d => deux(d.getHours())+":"+deux(d.getMinutes());
  const suivi = r => ((r.reactions||{}).suivi)||{};
  const quand = r => suivi(r).at||r.at;
  const tacheDe = r => r.ref && r.ref.k==="tache" ? wsTasks.find(t => t._id===r.ref.id) : null;
  const sansObjet = r => { const t = tacheDe(r); return !!t && t.status==="done" && !r.rep; };                 // la tâche est finie : inutile de rappeler
  const fini = r => !!suivi(r).fait || !!r.annule || sansObjet(r);
  const pourMoi = r => r.to===session.userId;
  const miens = () => session ? brut.filter(r => pourMoi(r) && !fini(r)).sort((a, b) => quand(a)<quand(b) ? -1 : 1) : [];
  const dus = () => miens().filter(r => (lues || !r.ref || r.ref.k!=="tache") && Date.parse(quand(r))<=Date.now());
  const nonFaits = () => dus().length;

  function dire(iso){
    const d = new Date(iso), n = Math.round((Date.parse(jourDe(d)+"T12:00:00")-Date.parse(jourDe(new Date())+"T12:00:00"))/JOUR), h = heureDe(d).replace(/^0/, "").replace(":00", " h").replace(":", " h ");
    const j = n===0 ? "aujourd'hui" : n===1 ? "demain" : n===-1 ? "hier" : n>1 && n<7 ? d.toLocaleDateString("fr-FR", { weekday:"long" }) : "le "+d.toLocaleDateString("fr-FR", { day:"numeric", month:"long", ...(d.getFullYear()!==new Date().getFullYear() ? { year:"numeric" } : {}) });
    return j+" à "+h;
  }
  const majus = s => s[0].toUpperCase()+s.slice(1);

  /* ---------- phrase → rappel (règles écrites ici, aucune IA) ---------- */
  function lire(phrase){
    const txt = String(phrase||"").replace(/\s+/g, " ").trim(), t = MG.sansAccent(txt); if(!txt) return null;
    const dt = MG.lireDate(t); let rep = "", m, to = session.userId;
    if((m = /\b(?:chaque|tous les|toutes les) (jours?|matins?|soirs?|semaines?|mois|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?)\b/.exec(t))) rep = /^(jour|matin|soir)/.test(m[1]) ? "jour" : m[1]==="mois" ? "mois" : "semaine";
    let due = dt.due, h = dt.heure;
    if(rep==="semaine" && /di/.test(m[1])){ const j = m[1].replace(/s$/, ""), auj = new Date().toLocaleDateString("fr-FR", { weekday:"long" })===j;     // le jour nommé l'emporte sur « demain », déduit de l'heure seule
      due = auj && (h||"08:00")>heureDe(new Date()) ? jourDe(new Date()) : MG.lireDate(j).due; }
    if(!h) h = /\bsoirs?\b/.test(t) ? "18:00" : /\bapres[- ]midi\b/.test(t) ? "14:00" : /\bmidi\b/.test(t) ? "12:00" : (due || rep) ? "08:00" : "";
    if(!due && h) due = jourDe(new Date(Date.now()+(h>heureDe(new Date()) ? 0 : JOUR)));
    let at = due ? new Date(due+"T"+h+":00") : null;
    if(at && at<=new Date()) at = dt.heure && !/\baujourd'hui|\bce (soir|matin)\b/.test(t) ? new Date(at.getTime()+JOUR) : new Date(Date.now()+3600000);    // l'heure est passée : on ne crée pas un rappel déjà en retard
    // « rappeler à Moussa de… », « rappelle à @Awa de… » : pour un collègue
    let quoi = txt; const c = /^(?:rappel(?:er|le|ez)?|dire|dis) a @?/.exec(t);
    if(c){ const reste = t.slice(c[0].length), u = users.filter(u => u.active!==false).map(u => [u, [u.name, u.name.split(" ")[0]].map(MG.sansAccent).find(n => new RegExp("^"+n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")+"(?= |$)").test(reste))]).filter(x => x[1]).sort((a, b) => b[1].length-a[1].length)[0];
      if(u){ to = u[0].id; quoi = txt.slice(c[0].length+u[1].length).trim(); } }
    quoi = MG.sansDate(quoi.replace(/(^|\s)(?:chaque|tous les|toutes les) (?:jours?|matins?|soirs?|semaines?|mois|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?)(?=\s|$|[,.])/i, "$1"));
    quoi = quoi.replace(/^\s*(?:me rappeler|rappelle[- ]moi|rappelez[- ]moi)\s+/i, "").replace(/^\s*(?:de |d['’]|que )/i, "").replace(/\s+/g, " ").replace(/^[\s,.:]+|[\s,.:]+$/g, "");
    return { text:quoi ? majus(quoi).slice(0, 300) : "", at:at ? at.toISOString() : "", rep, to };
  }

  /* ---------- écriture ---------- */
  function creer(x){ return wsAdd("ws_messages", { id:uid(), type:"rappel", from:session.userId, to:x.to, text:x.text, at:x.at, rep:x.rep||"", ref:x.ref||null, reactions:{}, created:nowISO() }); }
  /* Prochaine date d'un rappel répété. Le 31 devient le dernier jour des mois courts, sans glisser pour les suivants. */
  function prochain(r){
    const o = new Date(r.at); let d = o, n = 0;
    do{ n++; if(r.rep==="mois"){ d = new Date(o.getFullYear(), o.getMonth()+n, 1, o.getHours(), o.getMinutes()); d.setDate(Math.min(o.getDate(), new Date(d.getFullYear(), d.getMonth()+1, 0).getDate())); } else d = new Date(o.getFullYear(), o.getMonth(), o.getDate()+n*(r.rep==="semaine" ? 7 : 1), o.getHours(), o.getMinutes()); }while(d<=new Date() || d.toISOString()<=quand(r));
    return d.toISOString();
  }
  const noter = (r, s) => wsUpdate("ws_messages", idDe(r), { "reactions.suivi":s }).catch(() => toast("Rappel non enregistré. Vérifiez la connexion."));
  const fait = r => noter(r, r.rep ? { at:prochain(r), dernier:nowISO() } : { at:quand(r), fait:nowISO() });
  const reporter = (r, iso) => noter(r, { at:iso, reporte:nowISO() });
  const dans = min => new Date(Date.now()+min*60000).toISOString();
  function demain(){ const d = new Date(); d.setDate(d.getDate()+1); d.setHours(8, 0, 0, 0); return d.toISOString(); }

  /* ---------- quand il est l'heure ---------- */
  function recevoir(rows){
    brut = (rows||[]).filter(m => m.type==="rappel"); const s = JSON.stringify(brut); if(s===signature) return; signature = s;
    passer(); if(view==="rappels" || view==="home" || view==="calendar") renderMain();
  }
  function tachesLues(){ lues = true; if(brut.length) passer(); }        // une tâche finie ne doit pas sonner à l'ouverture
  function passer(){
    if(!session){ const z = document.getElementById("rp-c"); if(z) z.remove(); return; }
    const D = dus(), neufs = D.filter(r => !sonnes.has(idDe(r)+quand(r)));
    if(neufs.length){
      neufs.forEach(r => sonnes.add(idDe(r)+quand(r))); reduit = false;
      if(myStatus!=="dnd"){ notifySound(); pushNotif(neufs.length>1 ? neufs.length+" rappels" : "Rappel", neufs.map(r => r.text).slice(0, 3).join(" · ")); }
    }
    carte(D); updateBadges();
  }
  /* Carte posée au-dessus de l'écran, tant que le rappel n'a pas reçu de réponse */
  function carte(D){
    let z = document.getElementById("rp-c"); if(!D.length || view==="rappels"){ if(z) z.remove(); return; }              // l'écran Rappels montre déjà la même chose
    if(!z){ z = document.createElement("div"); z.id = "rp-c"; z.setAttribute("role", "status"); document.body.append(z); }
    const cle = reduit+"|"+D.map(r => idDe(r)+quand(r)+r.text).join()+"|"+heureDe(new Date()); if(z.dataset.cle===cle) return; z.dataset.cle = cle;
    if(z.querySelector("[data-rp-menu]:not([hidden])")) return;                                              // un choix est ouvert : on ne le retire pas sous le doigt
    z.className = reduit ? "reduit" : "";
    z.innerHTML = reduit ? `<button data-rp-voir>${icon("clock",16)} ${D.length} rappel${D.length>1?"s":""}</button>` :
      `<div class="rp-h"><b>${icon("clock",16)} ${D.length>1 ? D.length+" rappels" : "Rappel"}</b><button data-rp-reduire aria-label="Réduire">${icon("x",16)}</button></div>`+D.slice(0, 3).map(r => `<div class="rp-l" data-rp="${esc(idDe(r))}"><p>${esc(r.text)}</p><span>${esc(majus(dire(quand(r))))}${r.from!==session.userId ? ", de la part de "+esc(userName(r.from)) : ""}</span>${actions(r)}</div>`).join("")+(D.length>3 ? `<button class="lien" data-rp-tous>Voir les ${D.length} rappels</button>` : "");
    const v = z.querySelector("[data-rp-voir]"); if(v) v.onclick = () => { reduit = false; carte(dus()); };
    const x = z.querySelector("[data-rp-reduire]"); if(x) x.onclick = () => { reduit = true; carte(dus()); };
    const a = z.querySelector("[data-rp-tous]"); if(a) a.onclick = () => { reduit = true; goView("rappels"); };
    brancherActions(z);
  }
  const lienDe = r => r.ref && ((r.ref.k==="tache" && tacheDe(r)) || (r.ref.k==="projet" && PJ.parId(r.ref.id)));
  const actions = r => `<div class="rp-b"><button class="btn sm" data-rp-fait>${r.rep ? "Fait pour cette fois" : "C'est fait"}</button><button class="btn ghost sm" data-rp-tard aria-expanded="false">Plus tard</button>${lienDe(r) ? `<button class="btn ghost sm" data-rp-aller>Ouvrir ${r.ref.k==="tache" ? "la tâche" : "le projet"}</button>` : ""}</div><div class="rp-m" data-rp-menu hidden><button data-m="10">Dans 10 min</button><button data-m="60">Dans 1 heure</button><button data-m="d">Demain à 8 h</button><button data-m="x">Choisir…</button></div>`;
  function brancherActions(z){
    z.querySelectorAll("[data-rp]").forEach(l => {
      const r = brut.find(x => idDe(x)===l.dataset.rp); if(!r) return; const sur = (q, f) => { const b = l.querySelector(q); if(b) b.onclick = f; };
      sur("[data-rp-fait]", () => fait(r)); sur("[data-rp-tard]", ev => { const m = l.querySelector("[data-rp-menu]"); m.hidden = !m.hidden; ev.currentTarget.setAttribute("aria-expanded", String(!m.hidden)); });
      l.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { l.querySelector("[data-rp-menu]").hidden = true; const m = b.dataset.m; if(m==="x") fenetre({ rappel:r }); else reporter(r, m==="d" ? demain() : dans(+m)).then(() => toast("Rappel reporté ✓")); });
      sur("[data-rp-aller]", () => ouvrirRef(r)); sur("[data-rp-mod]", () => fenetre({ rappel:r }));
      sur("[data-rp-non]", () => confirmDialog(r.rep ? "Ce rappel ne reviendra plus." : "Ce rappel ne sonnera pas.", () => (r.from===session.userId ? wsUpdate("ws_messages", idDe(r), { annule:true }).catch(() => toast("Suppression refusée")) : noter(r, { at:quand(r), fait:nowISO() })), { title:"Supprimer ce rappel ?", ok:"Supprimer", danger:true }));
    });
  }
  function ouvrirRef(r){ if(r.ref.k==="projet") return PJ.ouvrir(r.ref.id); const t = tacheDe(r); if(t) taskDialog(t); }
  setInterval(() => { if(!session){ passer(); return; } if(brut.length) passer(); const m = jourDe(new Date()); if(minute && minute!==m && view==="rappels") renderMain(); minute = m; }, 10000);
  document.addEventListener("visibilitychange", () => { if(!document.hidden && session && brut.length) passer(); });
  function oublier(){ brut = []; signature = ""; lues = false; sonnes = new Set(); reduit = false; const z = document.getElementById("rp-c"); if(z) z.remove(); }

  /* ---------- écran ---------- */
  const rangee = (r, moi) => `<div class="rp-r" data-rp="${esc(idDe(r))}"><div class="rp-t"><b>${esc(r.text)}</b><span class="${moi && Date.parse(quand(r))<=Date.now() && !fini(r) ? "late" : ""}">${esc(majus(dire(quand(r))))}${r.rep ? ", "+REP[r.rep].toLowerCase() : ""}${moi ? (r.from!==session.userId ? ", de la part de "+esc(userName(r.from)) : "") : ", pour "+esc(userName(r.to))}${tacheDe(r) ? " · tâche « "+esc(tacheDe(r).title)+" »" : ""}</span></div>
    ${moi && !fini(r) ? (Date.parse(quand(r))<=Date.now() ? actions(r) : `<div class="rp-b"><button class="lien" data-rp-mod>Modifier</button><button class="lien" data-rp-non>Supprimer</button></div>`) : moi ? "" : fini(r) ? `<span class="pill approved">Fait</span>` : `<div class="rp-b"><button class="lien" data-rp-non>Supprimer</button></div>`}</div>`;
  function vue(){
    const M = miens(), f = jourDe(new Date()), D = M.filter(r => Date.parse(quand(r))<=Date.now()), A = M.filter(r => !D.includes(r)), auj = A.filter(r => jourDe(new Date(quand(r)))===f), plus = A.filter(r => !auj.includes(r));
    const lim = Date.now()-7*JOUR, eux = brut.filter(r => r.from===session.userId && r.to!==session.userId && !r.annule && (!fini(r) || Date.parse(suivi(r).fait||quand(r))>lim)).sort((a, b) => quand(a)<quand(b) ? 1 : -1), faits = brut.filter(r => pourMoi(r) && !r.annule && suivi(r).fait && Date.parse(suivi(r).fait)>lim).sort((a, b) => suivi(a).fait<suivi(b).fait ? 1 : -1);
    const g = (t, L, moi) => L.length ? `<section class="panel"><h3>${t}</h3>${L.map(r => rangee(r, moi)).join("")}</section>` : "";
    return `<section class="panel rp-n"><label for="rp-q">Que faut-il vous rappeler ?</label><div class="rp-s"><input id="rp-q" autocomplete="off" placeholder="Ex. Rappeler Hôtel Azur demain à 9 h"><button class="btn b" id="rp-ok">${icon("plus",16)} Ajouter</button></div><p id="rp-a" aria-live="polite">Écrivez une phrase avec le jour et l'heure. <button class="lien" id="rp-plus">Remplir une fiche</button></p></section>
      ${g("C'est l'heure", D, true)}${g("Aujourd'hui", auj, true)}${g("À venir", plus, true)}
      ${M.length ? "" : `<section class="panel"><div class="rien"><span class="ln-art tb">${ART.draw("bloc")}</span><p>Aucun rappel en attente.<br>Essayez « Rappeler à Moussa de charger le camion demain à 7 h ».</p></div></section>`}
      ${g("Envoyés à l'équipe", eux, false)}${g("Faits cette semaine", faits, true)}
      <p class="su-fin">Un rappel sonne quand le Workspace est ouvert sur votre téléphone ou votre ordinateur. S'il est fermé, le rappel vous attend à la prochaine ouverture.</p>`;
  }
  const APERCU = () => `Écrivez une phrase avec le jour et l'heure. <button class="lien" id="rp-plus">Remplir une fiche</button>`;
  function brancher(){
    const q = el("rp-q"), a = el("rp-a"), fiche = () => { const b = el("rp-plus"); if(b) b.onclick = () => { const x = lire(q.value); fenetre(x||{}); }; };
    const montrer = () => { const x = lire(q.value); a.innerHTML = !x ? APERCU() : !x.at ? `Quand ? Ajoutez par exemple « demain à 9 h ». <button class="lien" id="rp-plus">Choisir la date</button>` : !x.text ? "Que faut-il rappeler ?" : `<b>${esc(majus(dire(x.at)))}</b>${x.rep ? ", "+REP[x.rep].toLowerCase() : ""}, ${x.to===session.userId ? "pour vous" : "pour "+esc(userName(x.to))} : ${esc(x.text)}. <button class="lien" id="rp-plus">Modifier</button>`; fiche(); };
    const go = async () => { const x = lire(q.value); if(!x || !x.text) return toast("Écrivez ce qu'il faut rappeler"); if(!x.at) return fenetre(x); q.value = ""; montrer(); try{ await creer(x); toast("Rappel enregistré : "+dire(x.at)+" ✓"); }catch(e){ q.value = x.text; montrer(); toast("Rappel non enregistré"); } };
    q.oninput = montrer; q.onkeydown = e => { if(e.key==="Enter"){ e.preventDefault(); go(); } }; el("rp-ok").onclick = go; montrer(); brancherActions(el("content"));
  }
  /* Fiche : { text, at, to, rep, ref } pour un nouveau rappel, { rappel } pour en changer la date ou le texte */
  function fenetre(x){
    const r = x.rappel, mien = !r || r.from===session.userId, d = new Date(r ? Math.max(Date.parse(quand(r)), Date.now()+600000) : x.at || demain());
    const choix = [["Dans 1 heure", dans(60)], ["Ce soir", (() => { const s = new Date(); s.setHours(18, 0, 0, 0); return s>new Date() ? s.toISOString() : ""; })()], ["Demain matin", demain()], ["Lundi", (() => { const s = new Date(); s.setDate(s.getDate()+((8-s.getDay())%7||7)); s.setHours(8, 0, 0, 0); return s.toISOString(); })()]].filter(c => c[1]);
    openModal(`<div class="row" style="justify-content:space-between"><h3>${r ? "Modifier le rappel" : "Nouveau rappel"}</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>
      <label for="rp-t">Quoi</label><input id="rp-t" value="${esc(r ? r.text : x.text||"")}" ${mien ? "" : "disabled"} placeholder="Ex. Appeler le transitaire">
      <div class="rp-ch">${choix.map(([n, i]) => `<button type="button" data-rp-ch="${i}">${n}</button>`).join("")}</div>
      <div class="grid g2"><div><label for="rp-d">Jour</label><input type="date" id="rp-d" value="${jourDe(d)}"></div><div><label for="rp-h">Heure</label><input type="time" id="rp-h" value="${heureDe(d)}"></div>
      ${r ? "" : `<div><label for="rp-rep">Répéter</label><select id="rp-rep">${Object.entries(REP).map(([k, n]) => `<option value="${k}" ${(x.rep||"")===k?"selected":""}>${n}</option>`).join("")}</select></div><div><label for="rp-to">Pour</label><select id="rp-to">${users.filter(u => u.active!==false).sort((a, b) => (b.id===session.userId)-(a.id===session.userId)).map(u => `<option value="${u.id}" ${u.id===(x.to||session.userId)?"selected":""}>${u.id===session.userId ? "Moi" : esc(u.name)}</option>`).join("")}</select></div>`}</div>
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn" id="rp-go">Enregistrer</button></div>`);
    document.querySelectorAll("[data-rp-ch]").forEach(b => b.onclick = () => { const s = new Date(b.dataset.rpCh); el("rp-d").value = jourDe(s); el("rp-h").value = heureDe(s); });
    el("rp-go").onclick = async () => {
      const text = el("rp-t").value.trim(), s = new Date(el("rp-d").value+"T"+(el("rp-h").value||"08:00")+":00"); if(!text) return toast("Écrivez ce qu'il faut rappeler"); if(isNaN(s)) return toast("Choisissez un jour"); if(s<=new Date()) return toast("Cette heure est déjà passée");
      try{
        if(!r) await creer({ text, at:s.toISOString(), rep:el("rp-rep").value, to:+el("rp-to").value, ref:x.ref });
        else if(mien && pourMoi(r)) await wsUpdate("ws_messages", idDe(r), Object.assign({ text }, r.rep ? { "reactions.suivi":{ at:s.toISOString() } } : { at:s.toISOString(), "reactions.suivi":{} }));
        else await wsUpdate("ws_messages", idDe(r), { "reactions.suivi":{ at:s.toISOString(), reporte:nowISO() } });
        closeModal(); toast("Rappel enregistré : "+dire(s.toISOString())+" ✓");
      }catch(e){ toast("Rappel non enregistré"); }
    };
  }
  /* Accueil : ce qui sonne aujourd'hui */
  function panneau(){
    const L = miens().filter(r => jourDe(new Date(quand(r)))<=jourDe(new Date())).slice(0, 4); if(!L.length) return "";
    return `<section class="panel"><h3>Rappels du jour <button class="lien" onclick="goView('rappels')">Tous</button></h3>${L.map(r => `<button class="ln" onclick="goView('rappels')"><i class="prio ${Date.parse(quand(r))<=Date.now()?"high":"low"}"></i><span class="ln-t"><b>${esc(r.text)}</b>${r.from!==session.userId ? `<span>de la part de ${esc(userName(r.from))}</span>` : ""}</span><time class="${Date.parse(quand(r))<=Date.now()?"late":""}">${esc(majus(dire(quand(r))))}</time></button>`).join("")}</section>`;
  }
  /* Planning : chaque passage de mes rappels entre deux jours (AAAA-MM-JJ), répétitions comprises */
  function occurrences(de, a){
    const L = [], ajouter = (r, d) => { const k = jourDe(d); if(k>=de && k<=a) L.push({ id:idDe(r), date:k, heure:heureDe(d), text:r.text, r, du:d<=new Date() }); };
    miens().forEach(r => {
      const q = new Date(quand(r)), o = new Date(r.at); ajouter(r, q); if(!r.rep) return;
      const pas = r.rep==="semaine" ? 7 : 1, au = n => { if(r.rep!=="mois") return new Date(o.getFullYear(), o.getMonth(), o.getDate()+n*pas, o.getHours(), o.getMinutes()); const d = new Date(o.getFullYear(), o.getMonth()+n, 1, o.getHours(), o.getMinutes()); d.setDate(Math.min(o.getDate(), new Date(d.getFullYear(), d.getMonth()+1, 0).getDate())); return d; };
      const apres = q>new Date() ? q : new Date(), ecart = (Date.parse(de+"T00:00:00")-o)/JOUR;                    // les passages manqués ne sont pas inventés
      for(let n = Math.max(1, Math.floor(ecart/(r.rep==="mois" ? 31 : pas))-1), d; jourDe(d = au(n))<=a; n++) if(d>apres) ajouter(r, d);
    });
    return L;
  }
  return { recevoir, tachesLues, passer, lire, prochain, dus, nonFaits, vue, brancher, fenetre, panneau, occurrences, oublier, creer };
})();
window.RP = RP;
