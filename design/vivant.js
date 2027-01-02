/* DISTRIVIA Workspace — design 2027 (02/01/2027). Le décor (design/scenes.js) suit l'heure, les écrans suivent l'équipe :
   camion en marche seulement si une commande est en livraison, présence lue dans le pointage, podium lu dans le classement.
   Aucun calcul métier ici : tout vient des fonctions déjà présentes dans index.html. */
window.VIE = (function(){
  const CIEL={ nuit:["#0B1F38","#17395F"], aube:["#1B3D63","#8C5A52"], jour:["#1D4F80","#3D78AC"], soir:["#16304F","#A35A3E"] };
  const ciel=()=>{ const m=SCENES.moment(), c=CIEL[m]; return { st:`--c1:${c[0]};--c2:${c[1]}`, h:SCENES.decor(m) }; };
  const pl=(n,a,b)=>`${n} ${n>1?b:a}`;
  const visage=(u,c)=>`<span class="avatar ${c||""} ${teinte(u.name)}" title="${esc(u.name)}">${initials(u.name)}<i class="dot ${statusDotClass(u.id)}"></i></span>`;
  const actifs=()=>users.filter(u=>u.active!==false);

  /* ---------- Accueil ---------- */
  const enRoute=()=>{ try{ return gestionDeliveries().filter(d=>d.st==="expediee").length; }catch(e){ return 0; } };
  function scene(){
    const b=150, n=enRoute();
    return SCENES.svg("scene",640,150,`<g transform="translate(6 ${b}) scale(1.02)">${SCENES.depot(0,0,6)}</g>${SCENES.fourgon(224,b,196,n>0)}<g transform="translate(482 ${b})">${SCENES.boutique(0,0)}</g>`,' preserveAspectRatio="xMaxYMax meet"');
  }
  function equipe(){
    const L=actifs().filter(u=>isOnline(u.id)); if(L.length<2) return "";
    return `<button class="hm-eq" onclick="goView('team')" aria-label="${pl(L.length,"personne en ligne","personnes en ligne")}, ouvrir l'annuaire"><span class="hm-eq-v">${L.slice(0,5).map(u=>visage(u,"sm")).join("")}</span>${L.length} en ligne</button>`;
  }
  function bande(tel){
    const c=ciel(), t=`<h2>${salut()}, ${esc(session.name.split(" ")[0])}</h2><p>${resumeJour()}</p>${boutonPointer()}${equipe()}`;
    return tel ? `<div class="m-hero ciel" style="${c.st}">${c.h}<div class="hm-t">${t}</div>${scene()}</div>` : `<div class="hm-band ciel" style="${c.st}">${c.h}<div class="hm-t">${t}</div>${scene()}</div>`;
  }

  /* ---------- Connexion ---------- */
  function connexion(){
    const c=ciel(), b=330;
    return { st:c.st, h:c.h+SCENES.svg("scene",640,340,`<g transform="translate(14 ${b}) scale(1.6)">${SCENES.depot(0,0,7)}</g>${SCENES.fourgon(322,b,282,true)}`,' preserveAspectRatio="xMidYMax meet"') };
  }

  /* ---------- Écrans vides : un dessin au-dessus de la phrase déjà écrite ---------- */
  const DESSIN={ approvals:"chemise", announcements:"lettre", objectives:"bloc", leave:"bloc", attendance:"bloc", expenses:"papier", email:"lettre", clients:"lettre", wiki:"chemise", decisions:"chemise", crm:"lettre", feed:"bloc", tasks:"bloc", projects:"chemise", rappels:"bloc", deliveries:"camion", notifications:"lettre", meeting:"chaise", dashboard:"bloc", performance:"bloc", historique:"bloc" };
  function vides(c){
    const k=DESSIN[view]; if(!k) return;
    c.querySelectorAll(".empty").forEach(x=>{ if(x.querySelector(".art") || !x.textContent.trim() || x.textContent.trim()==="—") return; x.classList.add("empty-d"); x.insertAdjacentHTML("afterbegin", ART.draw(k)); });
  }
  /* Entrée douce, seulement quand on change d'écran : jamais pendant une mise à jour reçue d'un collègue */
  let vu="";
  function apres(c){
    vides(c);
    if(vu!==view){ vu=view; c.classList.remove("vie-in"); void c.offsetWidth; c.classList.add("vie-in"); setTimeout(()=>c.classList.remove("vie-in"),700); }
  }

  /* ---------- Annuaire : qui est là, sur quoi ---------- */
  function presence(u){
    const j=today(), a=wsAttendance.find(r=>r.userId===u.id && r.date===j && !r.out), cg=wsLeave.find(l=>l.user===u.id && l.status==="approved" && l.from<=j && l.to>=j);
    return cg && !a ? ["conge",`En congé jusqu'au ${dateCourte(cg.to).toLowerCase()}`] : a ? ["la",`Au travail depuis ${hhmm(a.in)}`] : ["non","Pas de pointage aujourd'hui"];
  }
  function annuaire(){
    const L=actifs(), P=new Map(L.map(u=>[u.id,presence(u)])), ordre={ la:0, non:1, conge:2 };
    const n=k=>L.filter(u=>P.get(u.id)[0]===k).length;
    return `<div class="eq-tete"><b>${pl(L.length,"personne","personnes")}</b>${n("la")?`<span>${n("la")} au travail</span>`:""}${n("conge")?`<span>${n("conge")} en congé</span>`:""}</div>
    <div class="eq">${[...L].sort((a,b)=>ordre[P.get(a.id)[0]]-ordre[P.get(b.id)[0]]||a.name.localeCompare(b.name)).map(u=>{
      const p=P.get(u.id), T=wsTasks.filter(t=>t.assignee===u.id && t.status!=="done"), ret=T.filter(t=>t.due && t.due<today()).length, doing=T.find(t=>t.status==="doing");
      return `<article class="panel pers eq-c">
        <div class="eq-h">${visage(u,"lg")}<div class="ln-t"><b>${esc(u.name)}</b><span>${u.role==="admin"?"Administrateur":"Employé"}, ${(isOnline(u.id)?STATUS[statusOf(u.id)]:"Hors ligne").toLowerCase()}</span></div></div>
        <p class="eq-p ${p[0]}">${p[1]}</p>
        <dl><div><dt>Tâches ouvertes</dt><dd>${T.length}${ret?`, <em>${ret} en retard</em>`:""}</dd></div><div><dt>En ce moment</dt><dd>${doing?esc(doing.title):"Rien de commencé"}</dd></div></dl>
        ${u.id!==session.userId?`<button class="btn ghost" onclick="openDM(${u.id})">${icon("chat",15)} Écrire</button>`:`<button class="btn ghost" onclick="goView('tasks')">Voir mes tâches</button>`}
      </article>`; }).join("")}</div>`;
  }

  /* ---------- Performance : les trois premiers, s'ils ont des points ---------- */
  function podium(S){
    const L=S.filter(s=>s.score>0).slice(0,3); if(L.length<2) return "";
    const marche=(s,i)=>s?`<div class="po po-${i+1}"><span class="avatar lg ${teinte(s.u.name)}">${initials(s.u.name)}</span><b>${esc(s.u.name)}</b><div class="po-m"><strong>${s.score}</strong><small>${s.score>1?"points":"point"}</small><i>${i+1}</i></div></div>`:"";
    return `<div class="podium" role="img" aria-label="${esc(L.map((s,i)=>`${i+1}. ${s.u.name}, ${s.score} points`).join(" ; "))}">${marche(L[1],1)}${marche(L[0],0)}${marche(L[2],2)}</div>`;
  }
  return { bande, connexion, apres, annuaire, podium };
})();
