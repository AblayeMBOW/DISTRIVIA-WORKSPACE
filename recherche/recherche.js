/* ============================================================
   DISTRIVIA Workspace — Tout retrouver
   Une seule recherche (Ctrl K) pour les clients, commandes, tâches, projets, messages, e-mails, pages, décisions, collègues, écrans…
   Elle accepte les fautes (« hotel azurr », « mousa »), les noms écrits comme on les entend (« jop » pour Diop) et des mots
   de tous les jours (« tâches de Moussa en retard », « messages d'hier »). Chaque résultat mène à l'action.

   Tout se passe dans l'appareil, sur ce que l'application a déjà chargé : aucune requête, aucune IA, et elle marche sans réseau.
   Droits : chaque genre applique la règle de son écran (WS_DROITS, concerne, wsVoit). Ce qu'un employé ne voit pas dans un écran
   n'entre pas dans son index : ni le résultat, ni le nombre de résultats ne le trahit.
   Ajouter un genre = une entrée dans GENRES et un bloc dans construire().
   Chargé AVANT le script principal, après la messagerie : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const RU = (function(){
  "use strict";
  const JOUR = 86400000, PAR_GENRE = 4, MAX_TEXTE = 4000;
  /* genre : [pluriel, singulier, icône, avance au classement] */
  const GENRES = {
    ecran:["Écrans","Écran","grid",.5], faire:["Actions","Action","plus",.4], cli:["Clients","Client","store",.6], cmd:["Commandes","Commande","box",.35], pers:["Collègues","Collègue","users",.55], tache:["Tâches","Tâche","task",.3], prj:["Projets","Projet","target",.35],
    msg:["Messages","Message","chat",0], mail:["E-mails","E-mail","inbox",.05], portail:["Messages clients","Message client","chat",.1], relance:["Relances","Relance","phone",.15], valid:["Validations","Validation","approve",.1], page:["Pages","Page","book",.2],
    decision:["Décisions","Décision","scale",.15], annonce:["Annonces","Annonce","megaphone",.1], reunion:["Réunions","Réunion","video",.05], conge:["Congés","Congé","leave",0], frais:["Notes de frais","Note de frais","receipt",0], pro:["Produits","Produit","receipt",.25]
  };
  const pl = (n, s, p) => n+" "+(n>1 ? (p||s+"s") : s), sansAccent = t => MG.sansAccent(t), F = n => moneyF(n)+" F";
  const jourDe = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2, "0")+"-"+String(d.getDate()).padStart(2, "0");
  const jourIso = iso => { const s = String(iso||""); if(s.length<=10) return s; const d = new Date(s); return isNaN(d) ? s.slice(0, 10) : jourDe(d); };
  const montants = () => wsPeut("creances") || wsPeut("finance");
  const telDe = c => String(c.phone||((c.dial||"")+(c.local||""))||"").trim();

  /* ---------- mots ---------- */
  const RX_MOT = /\p{L}+|\p{N}+/gu;
  const norme = m => sansAccent(m).replace(/œ/g, "oe").replace(/æ/g, "ae");
  const mots = t => (String(t||"").match(RX_MOT)||[]).map(norme);
  /* Comme on l'entend : Diop = Jop, Ndiaye = Njaay, Fatou = Fatu, pharmacie = farmacie */
  function son(m){
    if(m.length<4 && !/^j/.test(m)) return "";
    const s = m.replace(/ph/g, "f").replace(/ch/g, "1").replace(/qu|q/g, "k").replace(/c(?=[eiy])/g, "s").replace(/[ck]h?/g, "k").replace(/dj|di(?=[aou])|g(?=[eiy])/g, "j").replace(/h/g, "").replace(/ou|w/g, "u").replace(/y/g, "i").replace(/eau|au/g, "o").replace(/z/g, "s").replace(/(.)\1+/g, "$1").replace(/(es|[estx])$/, "").replace(/(.)\1+/g, "$1");
    return s.length>=3 ? s : "";
  }
  /* Nombre de lettres à changer, ajouter, ôter ou échanger ; au-delà de max, inutile de compter */
  function ecart(a, b, max){
    if(Math.abs(a.length-b.length)>max) return max+1;
    let pp = null, p = Array.from({ length:b.length+1 }, (_, i) => i);
    for(let i=1; i<=a.length; i++){
      const c = [i]; let bas = i;
      for(let j=1; j<=b.length; j++){
        let v = Math.min(p[j]+1, c[j-1]+1, p[j-1]+(a[i-1]===b[j-1] ? 0 : 1));
        if(pp && i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1]) v = Math.min(v, pp[j-2]+1);
        c[j] = v; if(v<bas) bas = v;
      }
      if(bas>max) return max+1; pp = p; p = c;
    }
    return p[b.length];
  }
  const nu = n => n.replace(/^0+(?=\d)/, "");
  /* À quel point le mot tapé t désigne le mot m : 1 exact, 0 rien. Sous SUR, c'est une approximation. */
  const SUR = .55;
  function proche(t, m, st, sm){
    if(t===m) return 1;
    if(/^\d/.test(t)) return !/^\d/.test(m) ? 0 : nu(t)===nu(m) ? .98 : t.length>1 && m.startsWith(t) ? .8 : 0;      // un numéro ne se devine pas : 42 n'est pas 43
    if(/^\d/.test(m)) return 0;
    if(m.startsWith(t)) return t.length>1 ? .75+.2*t.length/m.length : .6;
    if(t.length>=3 && m.includes(t)) return .6;
    if(t.length<4) return st && st===sm ? .48 : 0;
    if(st && st===sm) return .5;
    const max = t.length>=8 ? 2 : 1; let e = ecart(t, m, max);
    if(e>max && t.length>=5 && m.length>t.length) for(let l=t.length-1; l<=t.length+1 && e>max; l++) e = Math.min(e, ecart(t, m.slice(0, l), max));      // mot pas encore fini d'écrire
    return e>max ? 0 : e===1 ? .45 : .34;
  }

  /* ---------- index : refait seulement quand une donnée a changé ---------- */
  let I = null;
  const sources = () => [session && session.userId, JSON.stringify([session.role, session.droits]), gestionState, users, wsMessages, wsTasks, wsApprovals, wsAnnouncements, wsLeave, wsExpenses, webThreads, webOrdersW, today()];
  function index(){
    const S = sources(); if(I && I.S.every((x, i) => x===S[i])) return I;
    const voc = new Map(), liste = [], sons = [], num = m => { let n = voc.get(m); if(n===undefined){ n = liste.length; voc.set(m, n); liste.push(m); sons.push(son(m)); } return n; };
    const D = construire(); D.forEach(d => { d.wt = mots(d.t).map(num); d.ws = mots(d.s).map(num); d.wx = [...new Set(mots(String(d.x||"").slice(0, MAX_TEXTE)).map(num))]; });
    I = { S, D, liste, sons, cle:new Map(D.map(d => [d.k+":"+d.id, d])) }; return I;
  }

  /* d : { k genre, id, t titre, s précision, x autres mots, d date, dd dates (échéance…), qui personnes, e états, po avance, o objet, ouvrir } */
  function construire(){
    const D = [], g = gestionState||{}, moi = session.userId, add = d => { d.id = String(d.id); D.push(d); }, noms = L => (L||[]).map(userName).join(" ");
    const clients = new Map((g.clients||[]).filter(Boolean).map(c => [String(c.id), c])), commandes = (g.orders||[]).filter(Boolean), parNum = new Map(commandes.map(o => [String(o.num||"").toUpperCase(), o]));
    const nomCli = o => (clients.get(String(o.clientId))||{}).name||"Client", M = montants(), auj = today();

    NAV.filter(n => wsVoit(n[0])).forEach(n => add({ k:"ecran", id:n[0], t:n[1], s:"", x:VIEW_TITLES[n[0]]+" "+(SYNONYMES[n[0]]||""), ic:n[2], ouvrir:() => goView(n[0]) }));
    ACTIONS.filter(a => !a.si || a.si()).forEach(a => add({ k:"faire", id:a.id, t:a.t, s:"", x:a.x, ic:a.ic, ouvrir:a.f }));
    users.filter(u => u.active!==false).forEach(u => add({ k:"pers", id:u.id, t:u.name, s:u.role==="admin" ? "Administrateur" : "Employé", x:u.login||"", qui:[u.id], o:u, ouvrir:() => u.id===moi ? goView("team") : openDM(u.id) }));

    const parClient = new Map(); commandes.forEach(o => { const k = String(o.clientId); if(!parClient.has(k)) parClient.set(k, []); parClient.get(k).push(o); });
    commandes.forEach(o => {
      const r = MG.resume(o, null), e = [r.st], dlv = o.dlv||{}, finie = o.status==="cancelled" || r.st==="livree" || r.st==="retournee";
      if(o.status==="cancelled") e.push("annulee"); else if(!finie){ e.push("cours"); if(dlv.planned && dlv.planned<auj) e.push("retard"); }
      if(M && r.du>0){ e.push("impaye"); if(o.dueDate && o.dueDate<auj) e.push("retard"); }
      const liv = users.filter(u => dlv.driver && sansAccent(u.name)===sansAccent(dlv.driver)).map(u => u.id), aut = users.filter(u => o.createdBy && u.name===o.createdBy).map(u => u.id);
      add({ k:"cmd", id:o.id, t:(o.num||"Commande")+" "+nomCli(o), s:r.nom, x:[...new Set((o.lines||[]).map(l => l.name))].join(" ")+" "+(dlv.driver||"")+" "+(o.invoiceNum||""), d:o.date, dd:[o.date, dlv.planned, o.deliveredDate], qui:liv.concat(aut), e, po:finie ? -.12 : .05, o, r, ouvrir:() => MG.aller("chan:obj:cmd:"+o.id) });
    });
    clients.forEach(c => { const L = (parClient.get(String(c.id))||[]).filter(o => o.status!=="cancelled"), du = M ? L.reduce((a, o) => a+DistriviaCalcul.orderDue(o), 0) : 0;
      add({ k:"cli", id:c.id, t:c.name||"Client", s:[c.zone, pl(L.length, "commande")].filter(Boolean).join(", "), x:[c.address, c.contact, c.email].filter(Boolean).join(" "), tel:telDe(c), d:L.map(o => o.date).sort().pop()||"", e:du>0 ? ["impaye"] : [], o:c, L, du, ouvrir:() => MG.aller("chan:obj:cli:"+c.id) }); });
    (g.products||[]).filter(Boolean).forEach(p => { const n = +p.stock||0; add({ k:"pro", id:p.id, t:p.name||"Produit", s:n<=0 ? "Épuisé" : n+" en stock", x:[p.ref, p.category, p.brand].filter(x => typeof x==="string").join(" "), e:n<=0 ? ["epuise","bas"] : n<=(+p.alert||0) ? ["bas"] : [], o:p, ouvrir:() => MG.aller("chan:obj:pro:"+p.id) }); });

    wsTasks.forEach(t => { const o = t.linkOrder && parNum.get(String(t.linkOrder).toUpperCase()), p = t.projet && PJ.parId(t.projet), fini = t.status==="done", retard = !fini && t.due && t.due<auj;
      add({ k:"tache", id:t._id, t:t.title||"", s:[userName(t.assignee), fini ? "terminée" : retard ? "en retard" : t.status==="doing" ? "en cours" : t.due ? dateCourte(t.due).toLowerCase() : "à faire"].join(", "), x:[t.desc, t.linkOrder, o && nomCli(o), p && p.title, (t.subtasks||[]).map(x => x.text).join(" "), (t.comments||[]).map(x => x.text).join(" ")].filter(Boolean).join(" "),
        d:t.doneAt||t.created, dd:fini ? [t.doneAt] : t.due ? [t.due] : [t.created], qui:[t.assignee], e:[fini ? "fini" : "cours", !fini && "afaire", retard && "retard", t.priority==="high" && !fini && "urgent"].filter(Boolean), po:fini ? -.3 : t.assignee===moi ? .12 : 0, tri:fini ? "" : t.due||"9999", o:t, ouvrir:() => { const x = wsTasks.find(y => y._id===t._id); if(x) taskDialog(x); else toast("Cette tâche n'existe plus"); } }); });
    PJ.tous().forEach(p => { const fini = p.status==="termine" || p.status==="abandonne"; add({ k:"prj", id:p._id, t:p.title||"", s:PJ.fin(p), x:(p.desc||"")+" "+userName(p.lead), d:p.created, dd:[p.due, p.created], qui:[p.lead], e:[fini ? "fini" : "cours", !fini && p.due && p.due<auj && "retard"].filter(Boolean), po:fini ? -.2 : 0, o:p, ouvrir:() => PJ.ouvrir(p._id) }); });

    MG.tousMessages().forEach(({ m, cle, ou, nonlu }) => { const a = m.attachment;
      add({ k:"msg", id:m.id||m._id, t:MG.extrait(m, 400), s:userName(m.from)+", "+ou, x:a ? a.name||"" : "", d:m.created, dd:[m.created], qui:[m.from], avec:cle.startsWith("dm:") ? cle.slice(3).split("-").map(Number) : null, e:[a && "fichier", nonlu && "nonlu"].filter(Boolean), o:m, ou, ouvrir:() => MG.voirMessage(m.id||m._id) }); });
    allEmails().filter(e => !e.draft || e.from===moi).forEach(e => { const recu = (e.to||[]).includes(moi), nonlu = !e.draft && recu && !(e.readBy||[]).includes(moi);
      add({ k:"mail", id:e._id, t:e.subject||"(sans objet)", s:e.draft ? "Brouillon" : e.from===moi ? "À "+(e.to||[]).map(userName).join(", ") : userName(e.from), x:(e.body||"")+" "+((e.attachment||{}).name||""), d:e.created, dd:[e.created], qui:[e.from], avec:[e.from].concat(e.to||[]), e:[nonlu && "nonlu", e.attachment && "fichier"].filter(Boolean), o:e,
        ouvrir:() => { emailFolder = e.draft ? "drafts" : recu ? "inbox" : "sent"; activeEmail = e._id; markEmailRead(e._id); goView("email"); } }); });
    webThreads.forEach(t => { const L = t.messages||[], z = L[L.length-1]||{}; add({ k:"portail", id:t._id, t:threadName(t), s:z.text ? String(z.text).replace(/\s+/g, " ").slice(0, 90) : "Aucun message", x:L.slice(-40).map(m => m.text).join(" "), d:z.date||t.updated, dd:[z.date||t.updated], e:t.unreadForAdmin ? ["nonlu"] : [], o:t, ouvrir:() => { activeClientThread = t._id; goView("clients"); } }); });

    wsApprovals.forEach(a => { const v = concerne(a.requester, a.approver), att = a.status==="pending"; add({ k:"valid", id:a._id, t:a.title||"", s:userName(a.requester)+", "+apprStatus(a.status).toLowerCase()+(v && +a.amount ? ", "+F(+a.amount) : ""), x:apprType(a.kind)+" "+(v ? (a.note||"")+" "+(+a.amount||"") : ""), d:a.created, dd:[a.created], qui:[a.requester], e:[att ? "attente" : a.status==="approved" ? "approuve" : "refuse", att && "cours"].filter(Boolean), po:att ? .1 : -.1, o:a, ouvrir:() => { apprFilter = "all"; goView("approvals"); viser(a.title); } }); });
    wsLeave.filter(l => wsPeut("rh") || concerne(l.user)).forEach(l => add({ k:"conge", id:l._id, t:"Congé de "+userName(l.user), s:"du "+frDate(l.from)+" au "+frDate(l.to)+", "+apprStatus(l.status).toLowerCase(), x:(l.type||"")+" "+(l.reason||""), d:l.from, dd:[l.from, l.to], qui:[l.user], e:[l.status==="pending" ? "attente" : l.status==="approved" ? "approuve" : "refuse"], o:l, ouvrir:() => goView(l.user===moi || (isAdmin() && l.status==="pending") ? "leave" : "calendar") }));
    wsExpenses.filter(x => isAdmin() || x.userId===moi).forEach(x => add({ k:"frais", id:x._id, t:(x.desc||x.category||"Note de frais"), s:(x.name||userName(x.userId))+", "+F(+x.amount||0)+", "+expStatus(x.status).toLowerCase(), x:(x.category||"")+" "+(+x.amount||""), d:x.date||x.created, dd:[x.date||x.created], qui:[x.userId], e:[x.status==="pending" ? "attente" : x.status==="approved" ? "approuve" : "refuse"], o:x, ouvrir:() => { expFilter = x.userId===moi ? "me" : "all"; goView("expenses"); viser(x.desc); } }));
    wsAnnouncements.forEach(a => {
      const b = { id:a._id, t:a.title||"", x:a.body||"", d:a.updated||a.created, dd:[a.updated||a.created], qui:[a.author], o:a };
      if(estAnnonce(a)) add(Object.assign(b, { k:"annonce", s:userName(a.author), ouvrir:() => { goView("announcements"); viser(a.title); } }));
      else if(a.type==="wiki") add(Object.assign(b, { k:"page", s:a.cat||"Autre", ouvrir:() => { wikiCat = "Toutes"; activeWiki = a._id; goView("wiki"); } }));
      else if(a.type==="decision") add(Object.assign(b, { k:"decision", s:[a.domain, a.status||"en vigueur"].filter(Boolean).join(", "), d:a.decidedOn||a.created, dd:[a.decidedOn||a.created], po:a.status==="remplacée" ? -.2 : 0, ouvrir:() => { decFilter = "toutes"; goView("decisions"); viser(a.title); } }));
      else if(a.type==="meeting" && a.meetingUrl) add(Object.assign(b, { k:"reunion", t:a.title||"Réunion", s:userName(a.author), x:"", ouvrir:() => goView("meeting") }));
      else if(a.type==="crm" && wsVoit("crm")){ const f = a.status==="won" || a.status==="lost"; add(Object.assign(b, { k:"relance", t:a.client||"Client", s:(CRM_STATUS[a.status]||"À relancer")+(a.nextDate && !f ? ", "+dateCourte(a.nextDate).toLowerCase() : ""), x:a.note||"", tel:a.phone||"", dd:[a.nextDate||a.created], e:[f ? "fini" : "cours", !f && "afaire", !f && a.nextDate && a.nextDate<auj && "retard"].filter(Boolean), po:f ? -.2 : 0, ouvrir:() => { const x = crmList().find(y => y._id===a._id); goView("crm"); if(x) crmDialog(x); } })); }
    });
    return D;
  }
  const SYNONYMES = { home:"début", tasks:"travail à faire kanban", messages:"discussion chat conversation", email:"mail courriel", clients:"réclamation portail", crm:"dettes créances impayés rappeler", deliveries:"commandes livreur colis camion", calendar:"calendrier agenda semaine", point:"réunion du matin mot du jour engagements promesses compte rendu", wiki:"procédures wiki documentation", dashboard:"chiffre d'affaires statistiques ventes", approvals:"approuver demandes", leave:"vacances absence maladie", attendance:"présence arrivée départ heures", expenses:"remboursement dépenses", team:"équipe collègues employés", meeting:"visio appel vidéo", notifications:"alertes stock", historique:"journal qui a fait quoi", performance:"classement" };
  const ACTIONS = [
    { id:"tache", t:"Nouvelle tâche", ic:"plus", x:"créer ajouter", f:() => taskDialog(null) }, { id:"projet", t:"Nouveau projet", ic:"target", x:"créer ajouter", f:() => { goView("projects"); PJ.fenetre(null); } }, { id:"rappel", t:"Nouveau rappel", ic:"clock", x:"créer me rappeler alarme", f:() => RP.fenetre({}) },
    { id:"mail", t:"Écrire un e-mail", ic:"send", x:"nouveau envoyer mail courriel", f:() => composeEmail() }, { id:"conge", t:"Demander un congé", ic:"leave", x:"absence vacances", f:() => goView("leave") }, { id:"valid", t:"Demander une validation", ic:"approve", x:"nouvelle approbation accord", f:() => approvalDialog() }, { id:"frais", t:"Déposer une note de frais", ic:"receipt", x:"nouvelle dépense remboursement", f:() => { goView("expenses"); expenseDialog(); } },
    { id:"relance", t:"Nouvelle relance client", ic:"phone", x:"créer rappeler", si:() => wsVoit("crm"), f:() => { goView("crm"); crmDialog(null); } }, { id:"annonce", t:"Publier une annonce", ic:"megaphone", x:"nouvelle", si:() => isAdmin(), f:() => { goView("announcements"); announcementDialog(); } }, { id:"theme", t:"Changer de thème", ic:"moon", x:"sombre clair nuit jour", f:() => toggleTheme() }, { id:"manque", t:"Ce que j'ai manqué", ic:"recall", x:"nouveautés absence depuis dernière visite résumé", f:() => NV.fenetre() }
  ];

  /* ---------- la phrase : genre, personne, état, moment ---------- */
  const TYPES = [[/^taches?$/,"tache"],[/^messages?$/,"msg"],[/^(e?mails?|courriels?)$/,"mail"],[/^clients?$/,"cli"],[/^(commandes?|livraisons?|factures?)$/,"cmd"],[/^projets?$/,"prj"],[/^relances?$/,"relance"],[/^(validations?|demandes?)$/,"valid"],[/^decisions?$/,"decision"],[/^(pages?|procedures?)$/,"page"],[/^annonces?$/,"annonce"],[/^(produits?|articles?)$/,"pro"],[/^(conges?|absences?)$/,"conge"],[/^frais$/,"frais"],[/^reunions?$/,"reunion"],[/^(collegues?|employes?)$/,"pers"],[/^(fichiers?|photos?|documents?)$/,"*fichier"]];
  const ETATS = [["retard","en retard",/en retard/],["impaye","non payé",/(?:pas |non )payee?s?|impayee?s?/],["apreparer","à préparer",/a preparer/],["expediee","en livraison",/en livraison|en route/],["preparee","préparé",/preparee?s?/],["livree","livré",/livree?s?/],["echouee","échec",/echouee?s?|en echec/],["annulee","annulé",/annulee?s?/],["cours","en cours",/en cours|ouverte?s?/],["afaire","à faire",/a faire/],["fini","terminé",/terminee?s?|finie?s?|faite?s?/],["urgent","urgent",/urgente?s?/],["attente","en attente",/en attente/],["nonlu","non lu",/(?:non|pas) lue?s?/],["epuise","épuisé",/epuisee?s?|en rupture/],["bas","stock bas",/(?:en )?stock bas/]];
  const MOIS = ["janvier","fevrier","mars","avril","mai","juin","juillet","aout","septembre","octobre","novembre","decembre"], MOIS_A = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];
  const VIDES = new Set("le la les l de du des d un une et a au aux en pour par avec sur dans chez que qui est sont mes mon ma moi tous toutes tout toute quelles quels quelle quel s".split(" "));
  function periode(t){
    const D = (n, b) => { const d = b ? new Date(b) : new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate()+n); return d; }, lundi = D(-((new Date().getDay()+6)%7)), an = new Date().getFullYear(), m0 = new Date().getMonth(), mois = (a, m) => [jourDe(new Date(a, m, 1, 12)), jourDe(new Date(a, m+1, 0, 12))];
    const P = [[/avant[- ]hier/, () => ["avant-hier", jourDe(D(-2)), jourDe(D(-2))]], [/aujourd[' ]?hui/, () => ["aujourd'hui", jourDe(D(0)), jourDe(D(0))]], [/hier/, () => ["hier", jourDe(D(-1)), jourDe(D(-1))]], [/demain/, () => ["demain", jourDe(D(1)), jourDe(D(1))]], [/cette semaine/, () => ["cette semaine", jourDe(lundi), jourDe(D(6, lundi))]], [/(?:la )?semaine (?:derniere|passee)/, () => ["la semaine dernière", jourDe(D(-7, lundi)), jourDe(D(-1, lundi))]], [/(?:la )?semaine prochaine/, () => ["la semaine prochaine", jourDe(D(7, lundi)), jourDe(D(13, lundi))]],
      [/ce mois(?:[- ]ci)?/, () => ["ce mois", ...mois(an, m0)]], [/(?:le )?mois (?:dernier|passe)/, () => ["le mois dernier", ...mois(an, m0-1)]], [new RegExp("(?:en |de |d'|du mois de |du mois d')("+MOIS.join("|")+")"), x => { const m = MOIS.indexOf(x[1]); return ["en "+MOIS_A[m], ...mois(m>m0 ? an-1 : an, m)]; }]];
    for(const [r, f] of P){ const x = new RegExp("(?<![a-z0-9])(?:d'|de )?(?:"+r.source+")(?![a-z0-9])").exec(t); if(x) return { x, v:f(x) }; }
    return null;
  }
  /* « sauf » : ce que l'utilisateur a refusé de laisser interpréter (croix sur l'étiquette) */
  function lire(q, sauf){
    let t = " "+sansAccent(q).replace(/’/g, "'").replace(/\be-mail/gi, "mail").replace(/\s+/g, " ").trim()+" "; const P = { type:"", fichier:false, qui:null, etat:"", per:null, chips:[] }, ote = (i, n) => { t = t.slice(0, i)+" ".repeat(n)+t.slice(i+n); };
    const non = c => sauf && sauf.has(c), chip = (c, n) => P.chips.push({ c, n });
    const p = !non("per") && periode(t), et = !non("etat") && ETATS.map(([k, n, r]) => ({ k, n, x:new RegExp("(?<![a-z0-9])(?:"+r.source+")(?![a-z0-9])").exec(t) })).find(e => e.x && (e.k!=="impaye" || montants()));
    const T0 = [...t.matchAll(/[a-z0-9]+/g)], tete = T0.find(x => !VIDES.has(x[0]) && !/^(notes?|messages?)$/.test(x[0]) || /^messages?$/.test(x[0]));      // le genre se dit en premier : « tâches de… »
    const ty = tete && !(et && tete.index>=et.x.index && tete.index<et.x.index+et.x[0].length) && !non("type") && TYPES.find(([r]) => r.test(tete[0]));
    let ty2 = ty; if(ty && ty[1]==="msg" && /messages? (des |de )?clients?/.test(t)) ty2 = [null, "portail"];
    if(ty2){
      if(ty2[1][0]==="*") P.fichier = true; else P.type = ty2[1]; chip("type", P.fichier ? "Avec un fichier" : GENRES[P.type][0]);
      const n = ty2[1]==="portail" ? /messages? (des |de )?clients?/.exec(t) : ty2[1]==="frais" ? /(notes? de )?frais/.exec(t) : { index:tete.index, 0:tete[0] }; ote(n.index, n[0].length);
    }
    if(ty2 && !non("qui")){
      const mes = /(?<![a-z])(mes|mon|ma|moi)(?![a-z])/.exec(t);
      if(mes){ P.qui = session.userId; chip("qui", "Vous"); ote(mes.index, mes[0].length); }
      else {
        const R = [...t.matchAll(/(?<![a-z])(?:de |d'|par |pour |a )([a-z]{3,})(?: ([a-z]+))?/g)];
        for(const x of R){ const a = users.map(u => ({ u, m:mots(u.name).concat(norme(u.login||"")) })), n = f => a.filter(v => v.m.some(w => f(x[1], w))); let L = n((a, b) => a===b); if(!L.length) L = n((a, b) => proche(a, b, son(a), son(b))>=.45);
          const deux = x[2] && L.filter(v => v.m.some(w => proche(x[2], w, son(x[2]), son(w))>=.45)); const pris = deux && deux.length ? deux : L; if(pris.length!==1) continue;
          P.qui = pris[0].u.id; chip("qui", pris[0].u.name); ote(x.index, x[0].length-(deux && deux.length ? 0 : x[2] ? x[2].length+1 : 0)); break; }
      }
    }
    const seul = !t.replace(et ? et.x[0] : "", " ").replace(p ? p.x[0] : "", " ").split(/[^a-z0-9]+/).some(m => m && !VIDES.has(m));
    if(p && (ty2 || seul)){ P.per = p.v; chip("per", p.v[0]); ote(p.x.index, p.x[0].length); }
    if(et && (ty2 || seul)){ P.etat = et.k; chip("etat", et.n); ote(et.x.index, et.x[0].length); }
    P.reste = mots(t).filter(m => P.chips.length ? !VIDES.has(m) : true); if(P.reste.length>1) { const s = P.reste.filter(m => !VIDES.has(m)); if(s.length) P.reste = s; }
    return P;
  }
  const ALIAS = { apreparer:"a_preparer" };
  function passe(d, P){
    if(P.type && d.k!==P.type) return false; if(P.fichier && !(d.e||[]).includes("fichier")) return false;
    if(P.qui!=null && !(d.avec && d.avec.length===2 && d.k==="msg" ? d.avec.includes(P.qui) : (d.qui||[]).includes(P.qui))) return false;
    if(P.etat && !(d.e||[]).includes(ALIAS[P.etat]||P.etat)) return false;
    if(P.per && !(d.dd||[]).some(x => { const j = jourIso(x); return j && j>=P.per[1] && j<=P.per[2]; })) return false;
    return true;
  }

  /* ---------- classement ---------- */
  function chercher(q, sauf){
    const X = index(), P = lire(q, sauf), filtre = P.chips.length>0, tel = q.replace(/[^\d]/g, ""), estTel = tel.length>=4 && /^[\s+\d().-]+$/.test(q), R = new Map(), vus = new Set();
    const noter = (D, T, malus) => {
      if(!T.length){ if(filtre && !malus) D.forEach(d => R.set(d, { d, n:1+fraicheur(d), sur:true })); return; }
      const V = T.map(t => { const st = son(t), v = new Float32Array(X.liste.length); X.liste.forEach((m, i) => { v[i] = proche(t, m, st, X.sons[i]); }); return v; });
      const mieux = (W, v) => { let b = 0; for(const i of W) if(v[i]>b) b = v[i]; return b; }, qn = T.join(" ");
      D.forEach(d => {
        let n = 0, sur = true, titre = true;
        for(const v of V){ const a = mieux(d.wt, v), b = mieux(d.ws, v), c = mieux(d.wx, v), m = Math.max(a*3, b*1.7, c); if(!m){ n = -1; break; } n += m; if(Math.max(a, b, c)<SUR) sur = false; if(!a) titre = false; }
        if(n<0) return; n /= T.length; const nt = mots(d.t).join(" "); if(nt===qn) n += 1.5; else if(nt.startsWith(qn)) n += .7;
        n += (d.po||0)+GENRES[d.k][3]+fraicheur(d)*.6-(malus||0); const x = R.get(d); if(!x || x.n<n) R.set(d, { d, n, sur, titre });
      });
      X.liste.forEach((m, i) => { if(V.some(v => v[i]>0)) vus.add(m); });
    };
    if(estTel) X.D.forEach(d => { if(d.tel && d.tel.replace(/\D/g, "").includes(tel)) R.set(d, { d, n:4, sur:true, titre:true }); });
    noter(filtre ? X.D.filter(d => passe(d, P)) : X.D, P.reste, 0);
    if(filtre){ const T = mots(q).filter(m => !VIDES.has(m)), B = R.size; noter(X.D, T, .4); if(B) [...R.values()].forEach(r => { if(!passe(r.d, P) && !(r.sur && r.titre)) R.delete(r.d); }); }      // « Projets » : l'écran aussi, pas seulement la liste
    let L = [...R.values()]; const exact = L.some(r => r.sur), G = new Set(L.filter(r => r.sur).map(r => r.d.k));
    if(exact) L = L.filter(r => r.sur || (r.titre && !G.has(r.d.k)));
    const parDate = filtre && !P.reste.length;
    L.sort((a, b) => parDate && a.d.k===b.d.k ? ((a.d.tri||"")!==(b.d.tri||"") ? (!a.d.tri ? 1 : !b.d.tri ? -1 : a.d.tri<b.d.tri ? -1 : 1) : String(b.d.d||"").localeCompare(String(a.d.d||""))) : b.n-a.n);
    return { P, L:L.map(r => r.d), exact:exact || !L.length, vus };
  }
  const fraicheur = d => { const a = d.d ? (Date.now()-Date.parse(d.d))/JOUR : NaN; return isNaN(a) ? 0 : 1/(1+Math.max(0, a)/30); };

  /* ---------- ce que la phrase permet de faire ---------- */
  function propositions(q){
    if(q.length<4) return []; const L = [], court = s => s.length>60 ? s.slice(0, 59)+"…" : s, maj = s => s ? s[0].toUpperCase()+s.slice(1) : s, pour = u => u===session.userId ? "" : " pour "+userName(u);
    const r = RP.lire(q), veut = /^(me )?rappel/i.test(sansAccent(q)), dite = /^\s*((creer|ajouter|nouvelle?)\s+(une\s+)?)?tache\b/i.test(sansAccent(q)); if(r && r.text && !dite && (r.at || veut)) L.push({ ic:"clock", t:"Rappel"+pour(r.to)+" : "+court(r.text), s:r.at ? dateCourte(jourIso(r.at)).toLowerCase()+" à "+clockHM(r.at) : "choisir l'heure", f:() => RP.fenetre({ text:r.text, at:r.at||undefined, rep:r.rep, to:r.to }), fort:veut || !!r.at });
    const d = MG.lireDemande(q, null), nue = q.replace(/^\s*(?:(?:cr[ée]er|ajouter|nouvelle?)\s+(?:une\s+)?)?t[âa]che\s*:?\s+/i, ""), dt = MG.lireDate(sansAccent(nue)), titre = d ? d.titre : maj((dt.due ? MG.sansDate(nue) : nue).trim())||maj(nue.trim()), due = d ? d.due : dt.due;
    L.push({ ic:"task", t:"Tâche"+(d ? pour(d.qui) : "")+" : "+court(titre), s:due ? dateCourte(due).toLowerCase() : "", f:() => taskDialog(null, { title:titre, due:due||"", assignee:d ? d.qui : session.userId }), fort:!!d || nue!==q });
    return L;
  }

  /* ---------- actions d'un résultat ---------- */
  const lienTel = (t, wa) => { let n = String(t).replace(/[^\d+]/g, ""); if(!wa) return "tel:"+n; n = n.replace(/^\+|^00/, ""); return "https://wa.me/"+(n.length===9 ? "221"+n : n); };      // numéro sénégalais écrit sans indicatif
  function actions(d){
    const A = [], a = (n, ic, f) => A.push({ n, ic, f }), href = (n, ic, u) => A.push({ n, ic, u }), o = d.o, appeler = t => { if(t && t.replace(/\D/g, "").length>=7){ href("Appeler", "phone", lienTel(t)); href("WhatsApp", "chat", lienTel(t, true)); } };
    const cli = d.k==="cmd" ? gClients().find(c => String(c.id)===String(o.clientId)) : null;
    a({ cli:"Ouvrir le dossier", cmd:"Ouvrir le dossier", pro:"Ouvrir le dossier", pers:"Écrire", msg:"Voir le message", mail:"Lire", portail:"Répondre", faire:"Lancer" }[d.k]||"Ouvrir", d.k==="pers" || d.k==="portail" ? "chat" : "chevron", d.ouvrir);
    if(d.k==="pers" && o.id===session.userId){ A.length = 0; a("Voir l'annuaire", "users", d.ouvrir); }
    if(d.k==="cli"){ appeler(d.tel); a("Créer une tâche", "task", () => taskDialog(null, { title:"Rappeler "+o.name, assignee:session.userId })); if(wsVoit("crm")) a("Nouvelle relance", "phone", () => { goView("crm"); crmDialog({ _new:true, client:o.name, clientId:o.id, phone:telDe(o), status:"todo", nextDate:today(), note:"" }); }); }
    if(d.k==="cmd"){ a("Créer une tâche", "task", () => taskDialog(null, { title:"Suivre "+(o.num||"la commande"), linkOrder:o.num||"", assignee:session.userId })); a("Me le rappeler", "clock", () => RP.fenetre({ text:"Faire le point sur "+(o.num||"la commande") })); if(cli) appeler(telDe(cli)); }
    if(d.k==="tache" && o.status!=="done"){ a("Terminer", "check", async () => { await wsUpdate("ws_tasks", d.id, { status:"done", doneAt:nowISO(), doneBy:session.userId }); toast("Tâche terminée ✓"); }); A[A.length-1].reste = true; a("Me le rappeler", "clock", () => RP.fenetre({ text:o.title, ref:{ k:"tache", id:d.id } })); }
    if(d.k==="prj") a("Conversation", "chat", () => MG.aller("chan:obj:prj:"+d.id));
    if(d.k==="msg"){ if(o.from!==session.userId && !d.avec) a("Lui écrire", "reply", () => openDM(o.from)); a("En faire une tâche", "task", () => taskDialog(null, { title:d.t.slice(0, 140), assignee:session.userId })); }
    if(d.k==="mail" && !o.draft && o.from!==session.userId) a("Répondre", "reply", () => { d.ouvrir(); composeEmail({ mode:"reply", srcId:d.id }); });
    if(d.k==="pers" && o.id!==session.userId) a("Confier une tâche", "task", () => taskDialog(null, { assignee:o.id }));
    if(d.k==="valid" && o.status==="pending" && o.requester!==session.userId && (isAdmin() || o.approver===session.userId)){ a("Approuver", "check", () => decideApproval(d.id, "approved")); A[A.length-1].reste = true; a("Refuser", "x", () => decideApproval(d.id, "rejected")); }
    if(d.k==="relance") appeler(d.tel);
    return A;
  }
  /* Après l'ouverture d'une liste : amener la ligne cherchée sous les yeux */
  function viser(titre){
    const t = String(titre||"").trim(), c = el("content"); if(!c || !t) return; const n = [...c.querySelectorAll("b,h3,td")].find(x => x.textContent.trim()===t), z = n && (n.closest("tr") || n.closest(".panel"));
    if(z){ z.scrollIntoView({ block:"center" }); z.classList.add("ru-vise"); setTimeout(() => z.classList.remove("ru-vise"), 2200); }
  }

  /* ---------- aperçu ---------- */
  const dl = L => { L = L.filter(x => x[1]!==null && x[1]!==undefined && x[1]!==""); return L.length ? `<dl>${L.map(([a, b, c]) => `<div><dt>${a}</dt><dd${c ? ` class="${c}"` : ""}>${b}</dd></div>`).join("")}</dl>` : ""; };
  const lies = (titre, L) => L.length ? `<h4>${titre}</h4>${L.map(d => `<button class="ru-lie" data-ru-lie="${esc(d.k+":"+d.id)}"><span>${esc(d.t)}</span><i>${esc(d.s)}</i></button>`).join("")}` : "";
  const texte = (t, n) => { t = String(t||"").trim(); return t ? `<p class="ru-tx">${esc(t.length>n ? t.slice(0, n)+"…" : t)}</p>` : ""; };
  const quand = x => { if(!x) return ""; const j = dateCourte(jourIso(x)); return esc(j+(String(x).length>10 ? " à "+clockHM(x) : "")); };
  function apercu(d){
    const X = index(), o = d.o, tete = `<div class="ru-g">${icon(d.ic||GENRES[d.k][2], 14)} ${GENRES[d.k][1]}</div><h3>${esc(d.k==="msg" ? userName(o.from) : d.k==="cmd" ? o.num||"Commande" : d.t)}</h3>`; let h = "";
    if(d.k==="cli"){ const enc = d.L.filter(c => !["livree","retournee"].includes(MG.resume(c, null).st));
      h = dl([["Téléphone", esc(d.tel)], ["Adresse", esc([o.address, o.zone].filter(Boolean).join(", "))], ["Commandes", d.L.length], ["À livrer", enc.length||null], ["Reste dû", d.du ? F(d.du) : null, "late"], ["Dernière commande", quand(d.d)]])
        + lies("Commandes récentes", d.L.slice().sort((a, b) => a.date<b.date ? 1 : -1).slice(0, 4).map(c => X.cle.get("cmd:"+c.id)).filter(Boolean).map(c => ({ k:c.k, id:c.id, t:c.o.num||"Commande", s:c.s }))) + lies("Tâches ouvertes", X.D.filter(t => t.k==="tache" && t.o.status!=="done" && sansAccent(t.t+" "+t.x).includes(sansAccent(d.t))).slice(0, 3)); }
    else if(d.k==="cmd"){ const c = X.cle.get("cli:"+o.clientId), P = [...new Set((o.lines||[]).map(l => l.name).filter(Boolean))];
      h = dl([["Client", c ? `<button class="lien" data-ru-lie="${esc("cli:"+c.id)}">${esc(c.t)}</button>` : ""], ["État", esc(d.r.nom)], ["Articles livrés", d.r.livre+" sur "+d.r.total], ["Livreur", esc((o.dlv||{}).driver||"")], ["Livraison prévue", d.e.includes("cours") ? quand((o.dlv||{}).planned) : ""], ["Montant", d.r.montant!==null ? F(d.r.montant) : null], ["Reste dû", d.r.du>0 ? F(d.r.du) : null, "late"], ["Date", quand(o.date)]]) + (P.length ? `<h4>Produits</h4><p class="ru-tx">${esc(P.slice(0, 6).join(", "))}${P.length>6 ? " et "+(P.length-6)+" autres" : ""}</p>` : "") + lies("Tâches liées", X.D.filter(t => t.k==="tache" && t.o.linkOrder && String(t.o.linkOrder).toUpperCase()===String(o.num).toUpperCase()).slice(0, 3)); }
    else if(d.k==="tache"){ const s = o.subtasks||[], p = o.projet && PJ.parId(o.projet), c = (o.comments||[]).slice(-1)[0]; h = dl([["Pour", esc(userName(o.assignee))], ["État", { todo:"À faire", doing:"En cours", done:"Terminée" }[o.status||"todo"]], ["Échéance", quand(o.due), d.e.includes("retard") ? "late" : ""], ["Étapes", s.length ? s.filter(x => x.done).length+" sur "+s.length : null], ["Commande", esc(o.linkOrder||"")], ["Projet", p ? esc(p.title) : ""]]) + texte(o.desc, 400) + (c ? `<h4>Dernier commentaire</h4>${texte(userName(c.by)+" : "+c.text, 200)}` : ""); }
    else if(d.k==="prj"){ const b = PJ.bilan(o); h = dl([["Responsable", esc(userName(o.lead))], ["Avancement", b.n ? b.pct+" %, "+b.fait+" sur "+pl(b.n, "tâche") : "Aucune tâche"], ["En retard", b.tard||null, "late"], ["Fin", esc(PJ.fin(o))]]) + texte(o.desc, 300); }
    else if(d.k==="msg") h = `<p class="muted">${esc(d.ou)}, ${quand(o.created).toLowerCase()}</p>${texte(d.t, 700)}${(o.attachment||{}).name ? `<p class="muted">Fichier joint : ${esc(o.attachment.name)}</p>` : ""}`;
    else if(d.k==="mail") h = dl([["De", esc(userName(o.from))], ["À", esc((o.to||[]).map(userName).join(", "))], ["Date", quand(o.created)]]) + texte(o.body, 500);
    else if(d.k==="portail") h = (o.messages||[]).slice(-3).map(m => `<p class="ru-tx"><b>${m.from==="DISTRIVIA" ? esc(m.by||"DISTRIVIA") : esc(d.t)}</b> <span class="muted">${quand(m.date).toLowerCase()}</span><br>${esc(String(m.text||"").slice(0, 220))}</p>`).join("");
    else if(d.k==="pers") h = dl([["Rôle", esc(d.s)], ["Présence", isOnline(o.id) ? STATUS[statusOf(o.id)] : "Hors ligne"], ["Tâches en cours", X.D.filter(t => t.k==="tache" && t.o.assignee===o.id && t.o.status!=="done").length]]) + lies("Ses tâches", X.D.filter(t => t.k==="tache" && t.o.assignee===o.id && t.o.status!=="done").sort((a, b) => a.tri<b.tri ? -1 : 1).slice(0, 4));
    else if(d.k==="pro") h = dl([["Stock", +o.stock||0], ["Seuil d'alerte", +o.alert||null], ["Commandes à livrer", X.D.filter(c => c.k==="cmd" && c.e.includes("cours") && (c.o.lines||[]).some(l => String(l.productId)===String(o.id))).length]]);
    else if(d.k==="ecran" || d.k==="faire") h = `<p class="muted">${d.k==="ecran" ? "Ouvrir cet écran." : "Entrée pour lancer."}</p>`;
    else h = `<p class="muted">${esc(d.s)}${d.d ? ", "+quand(d.d).toLowerCase() : ""}</p>${d.k==="valid" ? (concerne(o.requester, o.approver) ? texte(o.note, 400) : "") : d.k==="conge" ? texte(o.reason, 300) : d.k==="relance" ? texte(o.note, 400) : texte(o.body, 600)}`;
    return `${tete}${h}<div class="ru-act">${boutons(d)}</div>`;
  }
  const boutons = d => actions(d).map((a, i) => a.u ? `<a class="btn ghost sm" href="${esc(a.u)}" ${/^https/.test(a.u) ? 'target="_blank" rel="noopener"' : ""} data-ru-lien>${icon(a.ic, 14)} ${a.n}</a>` : `<button class="btn ${i ? "ghost" : ""} sm" data-ru-a="${i}">${icon(a.ic, 14)} ${a.n}</button>`).join("");

  /* ---------- fenêtre ---------- */
  let E = null;                                                          // { q, sauf, genre, L lignes affichées, i choisie, plie }
  const surligne = (t, vus) => { let out = "", i = 0; for(const x of String(t||"").matchAll(RX_MOT)){ out += esc(t.slice(i, x.index)); i = x.index+x[0].length; out += vus && vus.has(norme(x[0])) && x[0].length>1 ? `<mark>${esc(x[0])}</mark>` : esc(x[0]); } return out+esc(String(t||"").slice(i)); };
  /* Un long texte commence au mot trouvé, pas à son début */
  function extrait(d, vus){ if(d.k!=="msg") return d.t; const t = d.t; if(t.length<90) return t; const x = [...t.matchAll(RX_MOT)].find(m => vus && vus.has(norme(m[0])) && m[0].length>2); return x && x.index>50 ? "…"+t.slice(x.index-25) : t; }
  /* Le mot est dans le texte, pas dans le titre : montrer où */
  function passage(d, vus){
    if(!vus || !d.x || ["ecran","faire","msg","cli"].includes(d.k)) return ""; const a = t => [...String(t).matchAll(RX_MOT)].find(m => m[0].length>2 && vus.has(norme(m[0]))); if(a(d.t) || a(d.s)) return "";
    const x = String(d.x).replace(/\s+/g, " "), m = a(x); return m ? (m.index>30 ? "…" : "")+x.slice(Math.max(0, m.index-30), m.index+60) : "";
  }
  const visuel = d => d.k==="pers" ? `<span class="avatar sm ${teinte(d.t)}">${initials(d.t)}</span>` : d.k==="msg" ? `<span class="avatar sm ${teinte(userName(d.o.from))}">${initials(userName(d.o.from))}</span>` : `<span class="ci">${icon(d.ic||GENRES[d.k][2], 17)}</span>`;
  function ligne(d, vus){
    const i = E.L.push(d)-1, p = passage(d, vus), date = ["msg","mail","portail","cmd","annonce"].includes(d.k) && d.d ? dateCourte(jourIso(d.d)) : "";
    return `<div class="cmdk-l"><div class="cmdk-item" role="option" id="ru-o${i}" data-ru="${i}" aria-selected="false">${visuel(d)}<span class="ct"><b>${surligne(extrait(d, vus), vus)}</b>${p || d.s ? `<i>${p ? surligne(p, vus) : surligne(d.s, vus)}</i>` : ""}</span>${date ? `<span class="cm">${esc(date)}</span>` : ""}</div>${d.k==="ecran" || d.k==="faire" || d.prop ? "" : `<button class="ru-plus" data-ru-plus="${i}" aria-label="Actions pour ${esc(d.t.slice(0, 60))}" aria-expanded="false">${icon("chevron", 16)}</button>`}</div>`;
  }
  const deProp = p => ({ k:"faire", id:"prop", t:p.t, s:p.s, ic:p.ic, prop:true, ouvrir:p.f });
  const cleRec = () => "distrivia-ws-recents:"+session.userId;
  const recents = () => { try{ return (JSON.parse(localStorage.getItem(cleRec()))||[]).map(c => index().cle.get(c)).filter(Boolean); }catch(e){ return []; } };
  function retenir(d){ if(d.k==="faire" || d.k==="ecran") return; try{ const c = d.k+":"+d.id, L = JSON.parse(localStorage.getItem(cleRec())||"[]").filter(x => x!==c); localStorage.setItem(cleRec(), JSON.stringify([c].concat(L).slice(0, 12))); }catch(e){} }

  function ouvrir(q){
    if(!session) return;
    E = { q:"", sauf:new Set(), genre:"", L:[], i:0, avant:document.activeElement };
    el("modal").innerHTML = `<div class="cmdk-bg" id="cmdk-bg"><div class="cmdk ru" role="dialog" aria-modal="true" aria-label="Tout retrouver">
      <div class="cmdk-in">${icon("search", 19)}<input id="cmdk-input" type="text" role="combobox" aria-expanded="true" aria-controls="cmdk-res" aria-autocomplete="list" aria-label="Rechercher" placeholder="${isMobile() ? "Client, commande, message…" : "Un client, une commande, un message, une tâche…"}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><button class="ru-x" id="ru-x" aria-label="Fermer">${isMobile() ? "Fermer" : "<kbd>Échap</kbd>"}</button></div>
      <div class="ru-f" id="ru-f" hidden></div><div class="ru-c"><div class="cmdk-res" id="cmdk-res" role="listbox" aria-label="Résultats"></div><aside class="ru-ap" id="ru-ap" aria-live="off"></aside></div>
      <div class="ru-pied"><span><kbd>↑</kbd><kbd>↓</kbd> choisir</span><span><kbd>Entrée</kbd> ouvrir</span><span><kbd>Tab</kbd> autres actions</span><span class="ru-n" id="ru-n" role="status"></span></div></div></div>`;
    const inp = el("cmdk-input"); el("cmdk-bg").onclick = e => { if(e.target.id==="cmdk-bg") fermer(); }; el("ru-x").onclick = fermer;
    inp.oninput = () => { E.q = inp.value; E.genre = ""; if(!E.q.trim()) E.sauf.clear(); rendre(); }; inp.onkeydown = touche;
    if(q){ inp.value = E.q = q; } inp.focus(); rendre();
  }
  function fermer(){ const a = E && E.avant; E = null; closeModal(); if(a && a.isConnected && a.focus) a.focus(); }
  function rendre(garder){
    const z = el("cmdk-res"); if(!z || !E) return; const q = E.q.trim(), f = el("ru-f"), avant = garder ? E.i : 0; E.L = []; let h = "";
    if(!q){
      f.hidden = true; const n = NV.nombre(), R = recents().slice(0, 5), X = index(); el("ru-n").textContent = "";
      if(n) h += `<div class="cmdk-sec">À voir</div>`+ligne({ k:"faire", id:"manque", t:"Ce que j'ai manqué", s:pl(n, "nouveauté")+" depuis "+NV.depuis(), ic:"recall", ouvrir:() => NV.fenetre() });
      if(R.length) h += `<div class="cmdk-sec">Ouverts récemment</div>`+R.map(d => ligne(d)).join("");
      h += `<div class="cmdk-sec">Essayez</div><div class="ru-ex">${exemples().map(x => `<button data-ru-ex="${esc(x)}">${esc(x)}</button>`).join("")}</div><div class="cmdk-sec">Accès rapide</div>`+X.D.filter(d => d.k==="ecran").map(d => ligne(d)).join("");
    } else {
      const r = chercher(q, E.sauf), G = new Map(); r.L.forEach(d => { if(!G.has(d.k)) G.set(d.k, []); G.get(d.k).push(d); }); if(E.genre && !G.has(E.genre)) E.genre = "";
      const P = propositions(q).map(p => Object.assign(deProp(p), { fort:p.fort })), fortes = P.filter(p => p.fort && !E.genre), T = r.L.length, faibles = P.filter(p => !p.fort && !E.genre && !r.P.chips.length);
      f.hidden = !r.P.chips.length && G.size<2;
      f.innerHTML = r.P.chips.map(c => `<button class="ru-chip" data-ru-sauf="${c.c}" title="Chercher ces mots tels quels" aria-label="${esc(c.n)}, retirer ce filtre">${esc(c.n)} ${icon("x", 12)}</button>`).join("")+(G.size>1 ? `<span class="ru-gs"><button data-ru-g="" aria-pressed="${!E.genre}">Tout <i>${T}</i></button>${[...G].map(([k, L]) => `<button data-ru-g="${k}" aria-pressed="${E.genre===k}">${GENRES[k][0]} <i>${L.length}</i></button>`).join("")}</span>` : "");
      if(!r.exact) h += `<p class="ru-info">Rien d'exact pour « ${esc(q)} ». Voici ce qui s'en approche.</p>`;
      if(!T && !fortes.length) h += `<p class="ru-info">${r.P.chips.length ? "Rien avec ces filtres. Retirez-en un avec sa croix pour élargir." : `Rien pour « ${esc(q)} ». Vérifiez un mot, ou servez-vous de votre phrase ci-dessous.`}</p>`;
      if(fortes.length) h += `<div class="cmdk-sec">Faire</div>`+fortes.map(d => ligne(d)).join("");
      if(E.genre) h += G.get(E.genre).slice(0, 100).map(d => ligne(d, r.vus)).join("");
      else [...G].forEach(([k, L]) => { h += `<div class="cmdk-sec">${GENRES[k][0]}${L.length>PAR_GENRE ? `<button class="lien" data-ru-g="${k}">Voir les ${L.length}</button>` : ""}</div>`+L.slice(0, G.size===1 ? 30 : PAR_GENRE).map(d => ligne(d, r.vus)).join(""); });
      if(faibles.length) h += `<div class="cmdk-sec">Avec ces mots</div>`+faibles.map(d => ligne(d)).join("");
      el("ru-n").textContent = T ? pl(T, "résultat") : "Aucun résultat";
    }
    z.innerHTML = h; if(!garder) z.scrollTop = 0; brancher(); choisir(Math.min(avant, E.L.length-1), garder);
  }
  /* Exemples tirés des vraies données de l'employé : ils mènent toujours quelque part */
  function exemples(){
    const X = index(), L = [], c = X.D.find(d => d.k==="cli" && d.L.length)||X.D.find(d => d.k==="cli"), u = users.find(u => u.active!==false && u.id!==session.userId && X.D.some(d => d.k==="tache" && d.o.assignee===u.id && d.o.status!=="done"));
    if(c) L.push(c.t); if(X.D.some(d => d.k==="tache" && d.e.includes("retard"))) L.push("tâches en retard"); if(u) { const p = u.name.split(" ")[0]; L.push("tâches "+(/^[aeiouyh]/.test(norme(p)) ? "d'" : "de ")+p); }; if(X.D.some(d => d.k==="cmd" && d.e.includes("a_preparer"))) L.push("commandes à préparer"); L.push("messages d'hier"); return L.slice(0, 5);
  }
  function choisir(i, voir){
    if(!E) return; const z = el("cmdk-res"), v = z.querySelector(".cmdk-item.sel"); if(v){ v.classList.remove("sel"); v.setAttribute("aria-selected", "false"); }
    E.i = Math.max(0, i); const n = el("ru-o"+E.i), d = E.L[E.i], a = el("ru-ap"), inp = el("cmdk-input"); if(!n || !d){ a.innerHTML = ""; inp.removeAttribute("aria-activedescendant"); return; }
    n.classList.add("sel"); n.setAttribute("aria-selected", "true"); inp.setAttribute("aria-activedescendant", n.id); if(voir!==false && E.i) n.scrollIntoView({ block:"nearest" });
    if(isMobile()) return; a.innerHTML = d.prop || d.k==="faire" ? `<div class="ru-g">${icon(d.ic, 14)} Action</div><h3>${esc(d.t)}</h3>${d.s ? `<p class="muted">${esc(d.s)}</p>` : ""}${d.prop ? `<p class="muted">Vous pourrez tout vérifier avant d'enregistrer.</p>` : ""}` : apercu(d); a.scrollTop = 0; brancherActions(a, d);
  }
  function lancer(d){ retenir(d); E = null; closeModal(); d.ouvrir(); }
  function brancherActions(z, d){
    z.querySelectorAll("[data-ru-a]").forEach(b => b.onclick = async () => { const a = actions(d)[+b.dataset.ruA]; if(!a) return; if(!a.reste){ retenir(d); E = null; closeModal(); a.f(); return; } b.disabled = true; try{ await a.f(); }catch(e){ toast("Action non enregistrée. Vérifiez la connexion."); } setTimeout(() => { if(E && el("cmdk-res")) rendre(true); }, 250); });
    z.querySelectorAll("[data-ru-lie]").forEach(b => b.onclick = () => { const x = index().cle.get(b.dataset.ruLie); if(x) lancer(x); }); z.querySelectorAll("[data-ru-lien]").forEach(b => b.addEventListener("click", () => retenir(d)));
  }
  function brancher(){
    const z = el("cmdk-res"), f = el("ru-f"), inp = el("cmdk-input");
    z.querySelectorAll("[data-ru]").forEach(n => { const i = +n.dataset.ru; n.onclick = () => lancer(E.L[i]); n.onpointermove = ev => { if(ev.pointerType==="mouse" && E && E.i!==i) choisir(i, false); }; });
    z.querySelectorAll("[data-ru-plus]").forEach(b => b.onclick = () => { const l = b.parentElement, d = E.L[+b.dataset.ruPlus], o = l.nextElementSibling; if(o && o.classList.contains("ru-act")){ o.remove(); b.setAttribute("aria-expanded", "false"); return; } z.querySelectorAll(".ru-act").forEach(x => { x.previousElementSibling.querySelector(".ru-plus").setAttribute("aria-expanded", "false"); x.remove(); }); const n = document.createElement("div"); n.className = "ru-act"; n.innerHTML = boutons(d); l.after(n); b.setAttribute("aria-expanded", "true"); brancherActions(n, d); });
    z.querySelectorAll("[data-ru-ex]").forEach(b => b.onclick = () => { inp.value = E.q = b.dataset.ruEx; inp.focus(); rendre(); });
    [z, f].forEach(p => p.querySelectorAll("[data-ru-g]").forEach(b => b.onclick = () => { E.genre = b.dataset.ruG; if(!isMobile()) inp.focus(); rendre(); }));
    f.querySelectorAll("[data-ru-sauf]").forEach(b => b.onclick = () => { E.sauf.add(b.dataset.ruSauf); inp.focus(); rendre(); });
  }
  function touche(ev){
    if(!E || ev.isComposing) return; const n = E.L.length;
    if(ev.key==="ArrowDown" || ev.key==="ArrowUp"){ ev.preventDefault(); if(n) choisir((E.i+(ev.key==="ArrowDown" ? 1 : n-1))%n); }
    else if(ev.key==="Enter"){ ev.preventDefault(); if(E.L[E.i]) lancer(E.L[E.i]); }
    else if(ev.key==="Tab" && !ev.shiftKey && !isMobile()){ const b = el("ru-ap").querySelectorAll(".ru-act .btn"); if(b.length){ ev.preventDefault(); (b[1]||b[0]).focus(); } }
  }
  const oublier = () => { I = null; E = null; };
  return { ouvrir, chercher, lire, oublier, viser, index, son, proche };
})();
window.RU = RU;
