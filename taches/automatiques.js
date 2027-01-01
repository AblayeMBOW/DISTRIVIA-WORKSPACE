/* ============================================================
   DISTRIVIA Workspace — Tâches automatiques
   Une situation à traiter (livraison ou paiement en retard, stock bas, client sans réponse, réclamation) crée sa tâche,
   et la tâche se ferme seule quand la situation est réglée.

   Sans serveur : c'est l'application ouverte de n'importe quel employé qui fait le travail. Pour ne jamais créer deux fois
   la même tâche, l'identifiant du document est calculé (règle + objet + jour) et l'écriture passe par une transaction : le premier
   appareil crée, les autres trouvent la tâche déjà là. La transaction vérifie aussi que la base de Gestion lue est la dernière.

   Droits : un appareil ne calcule que ce que son utilisateur a le droit de voir. Aucun montant n'est écrit dans une tâche
   (ws_tasks est lisible par toute l'équipe) ; une tâche de paiement n'est montrée qu'aux profils qui voient les créances et à son responsable.

   Stockage : ws_tasks, sans nouvelle collection ni changement des règles Firestore v2.4. Champ « auto » d'une tâche :
   { regle, cles:[situations couvertes], clos:[celles qui sont réglées], manuel, ignore }. Réglages : document « auto-reglages ».
   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   ============================================================ */
const TA = (function(){
  "use strict";
  const REGLAGES = "auto-reglages", LOT = 5, JOUR = 86400000;
  const REGLES = {
    livraison:{ nom:"Livraison en retard", ic:"box",   jours:3, unite:"jours après la commande", aide:"Ou dès que la date prévue est dépassée, ou qu'une livraison a échoué.", fin:"Se ferme seule quand la commande est livrée, reportée ou annulée.", rappel:3 },
    paiement: { nom:"Paiement en retard",  ic:"money", jours:1, unite:"jours après l'échéance", aide:"Sans échéance : 30 jours après la livraison. Un client déjà suivi dans les relances n'est pas repris.", fin:"Se ferme seule quand le client n'a plus de retard.", rappel:7, droit:"creances" },
    stock:    { nom:"Stock bas",           ic:"store", aide:"Produit sous son seuil d'alerte, ou en quantité insuffisante pour les commandes à livrer.", fin:"Chaque produit se coche seul quand son stock est revenu.", rappel:7 },
    message:  { nom:"Client sans réponse", ic:"chat",  jours:4, unite:"heures après son message", aide:"Messages envoyés depuis le Portail.", fin:"Se ferme seule quand quelqu'un a répondu.", rappel:1 },
    litige:   { nom:"Réclamation",         ic:"megaphone", aide:"Le message du client parle de casse, d'erreur, de manque, de remboursement… La tâche est créée tout de suite.", fin:"À fermer vous-même, une fois le problème réglé avec le client.", rappel:1, manuel:true }
  };
  /* Mots d'une réclamation, sans accents. Volontairement larges : une tâche de trop vaut mieux qu'un client oublié. */
  const RX_LITIGE = /\b(reclam\w*|litiges?|plaintes?|plaindre|casses?|cassees?|abimee?s?|endommagee?s?|defectueu\w+|perimee?s?|manqu(e|ent|ait|ant|ants|antes?)|incomplete?s?|erreurs?|trompee?s?|mauvaise?s?|rembours\w*|pas (encore )?(recue?s?|livree?s?|conformes?)|jamais (recue?s?|livree?s?)|non conformes?|problemes?|arnaque\w*|scandaleu\w+|inadmissible|decue?s?|mecontente?s?|complain\w*|claim|broken|damaged|missing|wrong|refund\w*|defective|expired|not (yet )?received)\b|投诉|损坏|破损|缺少|错误|退款|没收到/;   // le Portail est en français, anglais et chinois

  let brut = [], connues = null, enCours = false, minuteur = null, pause = 0, perimes = 0;
  const recu = {};                                                     // premières lectures arrivées : tâches, annonces, congés, messages clients
  const idDe = t => t._id || t.id;
  const estAuto = t => !!(t && t.auto && t.auto.regle && REGLES[t.auto.regle]);
  const sansAccent = s => String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const jours = d => Math.floor((Date.parse(today()) - Date.parse(String(d).slice(0,10)))/JOUR);
  const dansJours = n => new Date(Date.now()+n*JOUR).toISOString().slice(0,10);
  const pl = (n, s, p) => n+" "+(n>1 ? (p||s+"s") : s);
  const commandes = () => ((gestionState||{}).orders||[]).filter(Boolean);
  const nomClient = id => (gClients().find(c => String(c.id)===String(id))||{}).name || "Client";

  /* ---------- réglages (administrateur) ---------- */
  function reglage(r){
    const doc = brut.find(t => idDe(t)===REGLAGES), x = ((doc && doc.auto && doc.auto.reglages) || {})[r] || {};
    return { on:x.on!==false, qui:x.qui!=null ? x.qui : null, jours:x.jours!=null ? +x.jours : REGLES[r].jours };
  }
  const actifs = () => users.filter(u => u.active!==false);
  const peutRecevoir = (u, r) => !REGLES[r].droit || u.role==="admin" || WS_DROITS[REGLES[r].droit][0].some(k => (u.perms||{})[k]===true);
  const enConge = id => wsLeave.some(l => l.user===id && l.status==="approved" && l.from<=today() && l.to>=today());
  /* Le responsable choisi, sinon (parti, absent, droit retiré) l'administrateur */
  function responsable(r){
    const u = actifs().find(u => u.id===reglage(r).qui);
    if(u && peutRecevoir(u, r) && !enConge(u.id)) return u.id;
    const a = actifs().filter(u => u.role==="admin").sort((x,y) => x.id-y.id);
    return (a.find(x => !enConge(x.id)) || a[0] || {}).id || null;
  }

  /* ---------- ce qui est montré ---------- */
  function visible(t){
    if(idDe(t)===REGLAGES) return false;
    if(!estAuto(t)) return true;
    if(t.auto.ignore) return false;
    const d = REGLES[t.auto.regle].droit;
    return !d || !session || wsPeut(d) || t.assignee===session.userId;
  }
  function recevoir(rows){
    brut = rows; const L = rows.filter(visible);
    const miennes = !session ? [] : L.filter(t => estAuto(t) && t.status!=="done" && t.assignee===session.userId), neuves = connues ? miennes.filter(t => !connues.has(idDe(t))) : [];
    connues = new Set(rows.map(idDe));
    if(neuves.length){ notifySound(); pushNotif(neuves.length>1 ? neuves.length+" nouvelles tâches pour vous" : "Nouvelle tâche pour vous", neuves.map(t => t.title).slice(0,3).join(" · ")); }
    signaler("taches"); return L;
  }
  function refiltrer(){ if(brut.length) wsTasks = brut.filter(visible); }
  function oublier(){ brut = []; connues = null; clearTimeout(minuteur); minuteur = null; pause = 0; perimes = 0; gestionRev = null; Object.keys(recu).forEach(k => delete recu[k]); }

  /* ---------- lecture des situations ---------- */
  const prevue = o => (o.dlv && o.dlv.planned) || "";
  const enAttente = o => !!o && o.status!=="cancelled" && !o.delivered;
  function retardLivraison(o, delai){
    if(!enAttente(o)) return null;
    const p = prevue(o), st = DistriviaCalcul.deliveryState(o);
    if(st==="echouee") return { urgent:true, txt:"Dernière livraison échouée" };
    if(p && p>today()) return null;                                    // reportée : on attend la nouvelle date
    if(p) return p<today() ? { urgent:jours(p)>3, txt:"Prévue le "+frDate(p)+", "+pl(jours(p),"jour")+" de retard" } : null;
    const n = o.date ? jours(o.date) : 0;
    return n>delai ? { urgent:n>7, txt:"Commandée il y a "+pl(n,"jour")+(st==="partielle" ? ", livrée en partie" : ", pas encore livrée") } : null;
  }
  function retardPaiement(o, delai){
    if(o.status==="cancelled" || !(DistriviaCalcul.orderDue(o)>0)) return 0;
    if(o.dueDate) return jours(o.dueDate)>=Math.max(1, delai) ? jours(o.dueDate) : 0;
    return o.delivered && o.deliveredDate && jours(o.deliveredDate)>30 ? jours(o.deliveredDate)-30 : 0;
  }
  function etatPaiement(cid, delai){
    const L = commandes().filter(o => String(o.clientId)===String(cid)).map(o => ({ o, n:retardPaiement(o, delai) })).filter(x => x.n>0); if(!L.length) return null;
    const n = Math.max(...L.map(x => x.n));
    return { urgent:n>30, txt:pl(L.length,"commande")+" en retard de paiement, la plus ancienne depuis "+pl(n,"jour"), nums:L.map(x => x.o.num) };
  }
  /* Quantités par produit : à livrer (toutes commandes en cours) et vendues sur 30 jours */
  function besoins(){
    const aLivrer = {}, vendu = {};
    commandes().forEach(o => {
      if(o.status==="cancelled") return;
      if(!o.delivered){ const r = DistriviaCalcul.remainingQty(o); Object.keys(r).forEach(k => { aLivrer[k] = (aLivrer[k]||0)+r[k]; }); }
      else if(o.date && jours(o.date)<=30) (o.lines||[]).forEach(l => { vendu[l.productId] = (vendu[l.productId]||0)+(+l.qty||0); });
    });
    return { aLivrer, vendu };
  }
  function etatStock(p, B){
    if(!p) return null;
    const s = +p.stock||0, seuil = +(p.alert??p.min)||0, du = B.aLivrer[p.id]||0;
    if(du>s) return { urgent:true, txt:s+" en stock pour "+du+" à livrer" };
    if(s<=0 && (seuil>0 || B.vendu[p.id]>0)) return { urgent:true, txt:"en rupture" };
    if(seuil>0 && s<=seuil) return { urgent:false, txt:s+" en stock, seuil "+seuil };
    return null;
  }
  /* Messages du client restés sans réponse depuis la dernière réponse de l'équipe */
  function attenteClient(t){
    if(!t || t.kind==="supplier" || String(t._id||"").startsWith("s_")) return null;
    const M = t.messages||[]; let i = M.length; while(i>0 && M[i-1].from!=="DISTRIVIA") i--;
    const L = M.slice(i); if(!L.length) return null;
    const plainte = L.find(m => RX_LITIGE.test(sansAccent(m.text)));
    return { depuis:L[0].date, plainte, dernier:L[L.length-1] };
  }

  /* Toutes les situations à traiter que cet appareil peut voir : { cle, regle, urgent, titre, desc, … }.
     « vivant » : la raison, recalculée à l'écran, n'est pas recopiée dans la description, où elle vieillirait. */
  function situations(){
    const L = [], on = r => reglage(r).on;
    if(gestionState && gestionState.orders){
      if(on("livraison")) commandes().forEach(o => {
        const e = retardLivraison(o, reglage("livraison").jours); if(!e) return;
        const c = nomClient(o.clientId), retrait = o.deliveryMode==="pickup";
        L.push({ cle:"liv:"+o.id, regle:"livraison", urgent:e.urgent, titre:(retrait ? "Relancer le retrait de " : "Livrer ")+(o.num||"la commande")+" ("+c+")", ligne:(o.num||"Commande")+" · "+c, desc:e.txt+".", vivant:true, num:o.num||"" });
      });
      if(on("paiement") && wsPeut("creances")){
        const suivis = new Set(crmList().filter(c => c.status!=="won" && c.status!=="lost").map(c => { const g = gClientFor(c); return g ? String(g.id) : ""; }));
        [...new Set(commandes().map(o => o.clientId))].forEach(cid => {
          if(cid==null || suivis.has(String(cid))) return;
          const e = etatPaiement(cid, reglage("paiement").jours); if(!e) return;
          L.push({ cle:"pay:"+cid, regle:"paiement", urgent:e.urgent, titre:"Relancer "+nomClient(cid)+" pour son paiement", ligne:nomClient(cid), desc:"Commandes concernées : "+e.nums.join(", ")+"." });
        });
      }
      if(on("stock")){
        const B = besoins();
        (gestionState.products||[]).forEach(p => { const e = etatStock(p, B); if(e) L.push({ cle:"sto:"+p.id, regle:"stock", urgent:e.urgent, titre:"Réapprovisionner "+p.name, ligne:p.name, desc:p.name+" : "+e.txt+"." }); });
      }
    }
    webThreads.forEach(t => {
      const a = attenteClient(t); if(!a) return; const id = t._id, n = threadName(t);
      if(a.plainte){ if(on("litige")) L.push({ cle:"lit:"+id, regle:"litige", urgent:true, depuis:a.plainte.date, titre:"Traiter la réclamation de "+n, ligne:n, desc:"« "+String(a.plainte.text||"").slice(0,300)+" »", fil:id }); }
      else if(on("message") && Date.now()-Date.parse(a.depuis)>=reglage("message").jours*3600000) L.push({ cle:"msg:"+id, regle:"message", urgent:false, depuis:a.depuis, titre:"Répondre à "+n, ligne:n, desc:"« "+String(a.dernier.text||"").slice(0,300)+" »", fil:id });
    });
    return L;
  }
  /* La situation existe-t-elle encore ? null : cet appareil ne peut pas le dire. Le délai choisi n'entre pas en compte : le changer ne ferme rien. */
  function dure(cle, B){
    const k = cle.slice(0,3), id = cle.slice(4);
    if(k==="lit") return null;
    if(k==="msg"){ if(!recu.fils) return null; const a = attenteClient(webThreads.find(t => t._id===id)); return !!a && !a.plainte; }
    if(!gestionState || !gestionState.orders) return null;
    if(k==="liv"){ const o = commandes().find(o => String(o.id)===id); return enAttente(o) && !(prevue(o) && prevue(o)>=today() && DistriviaCalcul.deliveryState(o)!=="echouee"); }
    if(k==="pay") return wsPeut("creances") ? !!etatPaiement(id, 1) : null;
    if(k==="sto") return !!etatStock((gestionState.products||[]).find(p => String(p.id)===id), B || besoins());
    return null;
  }
  /* Cette tâche s'occupe-t-elle déjà de cette situation ? */
  function couvre(t, s){
    const a = t.auto; if(!a || !(a.cles||[]).includes(s.cle) || (a.clos||[]).includes(s.cle)) return false;
    if(t.status!=="done") return true;
    const fait = Date.parse(t.doneAt)||0;
    if(s.depuis && Date.parse(s.depuis)>fait) return false;            // nouveau message après la clôture
    return !!a.ignore || Date.now()-fait < REGLES[a.regle].rappel*JOUR;  // faite mais toujours pas réglée : elle revient plus tard
  }

  /* ---------- écriture ---------- */
  const PERIME = { perime:true };
  async function aJour(tx){                                            // la base de Gestion a-t-elle bougé depuis notre lecture ?
    const m = await tx.get(fdb.collection("erp").doc("meta"));
    if(!m.exists || m.data().rev!==gestionRev) throw PERIME;
  }
  const sousTache = s => ({ text:s.regle==="stock" ? s.desc.replace(/\.$/,"") : s.ligne+" : "+s.desc.replace(/\.$/,""), done:false, cle:s.cle });
  const TITRE_LOT = { livraison:n => "Livrer "+pl(n,"commande")+" en retard", paiement:n => "Relancer "+pl(n,"client")+" en retard de paiement", stock:n => "Réapprovisionner "+pl(n,"produit") };
  function nouvelle(id, regle, S, lot){
    const urgent = S.some(s => s.urgent), s = S[0];
    const t = { id, title:lot ? TITRE_LOT[regle](S.length) : s.titre, desc:lot || s.vivant ? "" : s.desc, assignee:responsable(regle), priority:urgent ? "high" : "med", due:urgent ? today() : dansJours(1), linkOrder:(!lot && s.num) || "",
      status:"todo", subtasks:lot ? S.map(sousTache) : [], comments:[], creator:null, created:nowISO(), auto:{ regle, cles:S.map(s => s.cle), clos:[], manuel:!!REGLES[regle].manuel, lot:!!lot } };
    if(!lot && s.fil) t.auto.fil = s.fil;
    return t;
  }
  /* Crée la tâche, ou complète celle du jour quand il s'agit d'une liste. Identifiant calculé : deux appareils visent le même document. */
  function creer(regle, S, lot){
    const base = "auto-"+(lot ? regle : S[0].cle.replace(/[^\w-]/g, "-"))+"-"+today();
    return fdb.runTransaction(async tx => {
      if(regle!=="message" && regle!=="litige") await aJour(tx);
      let reste = S;
      for(let n=1; n<=9; n++){
        const ref = fdb.collection("ws_tasks").doc(base+(n>1 ? "-"+n : "")), d = await tx.get(ref);
        if(!d.exists){ tx.set(ref, nouvelle(ref.id, regle, reste, lot)); return true; }
        const t = d.data(); reste = reste.filter(s => !couvre(t, s)); if(!reste.length) return false;
        if(lot && t.status!=="done"){
          const cles = t.auto.cles.concat(reste.map(s => s.cle).filter(c => !t.auto.cles.includes(c))), clos = (t.auto.clos||[]).filter(c => !reste.some(s => s.cle===c));
          const subs = (t.subtasks||[]).filter(x => !reste.some(s => s.cle===x.cle)).concat(reste.map(sousTache));
          const p = { subtasks:subs, auto:Object.assign({}, t.auto, { cles, clos }) };
          if(t.title===TITRE_LOT[regle](t.auto.cles.length)) p.title = TITRE_LOT[regle](cles.length);       // titre laissé tel quel s'il a été changé à la main
          if(reste.some(s => s.urgent)) p.priority = "high";
          tx.update(ref, p); return true;
        }
      }
      return false;
    });
  }
  function fermer(id, regle, reglees){
    return fdb.runTransaction(async tx => {
      if(regle!=="message") await aJour(tx);
      const ref = fdb.collection("ws_tasks").doc(id), d = await tx.get(ref); if(!d.exists) return false;
      const t = d.data(), a = t.auto||{}, neuf = reglees.filter(c => (a.cles||[]).includes(c) && !(a.clos||[]).includes(c)); if(!neuf.length) return false;
      const clos = (a.clos||[]).concat(neuf), p = { auto:Object.assign({}, a, { clos }) };
      if(t.status!=="done"){
        if(a.lot) p.subtasks = (t.subtasks||[]).map(x => neuf.includes(x.cle) ? Object.assign({}, x, { done:true }) : x);
        if(a.cles.every(c => clos.includes(c))){ p.status = "done"; p.doneAt = nowISO(); p.doneBy = null; p.auto.seule = true; }
      }
      tx.update(ref, p); return true;
    });
  }

  /* ---------- le passage ---------- */
  const pret = () => !!session && FB_OK && typeof gestionRev!=="undefined" && gestionRev!=null && recu.taches && recu.annonces && recu.conges && recu.fils;
  function aCreer(T){
    const S = situations().filter(s => !T.some(t => couvre(t, s))), out = [];
    Object.keys(REGLES).forEach(r => {
      const L = S.filter(s => s.regle===r); if(!L.length) return;
      // une liste pour le stock, et pour toute vague de plus de cinq retards ; un message client garde toujours sa propre tâche
      if(r==="stock" || ((r==="livraison" || r==="paiement") && L.length>LOT)) out.push([r, L, true]); else L.forEach(s => out.push([r, [s], false]));
    });
    return out;
  }
  function aFermer(T){
    let B = null; const out = [];
    T.filter(estAuto).forEach(t => {
      const L = t.auto.cles.filter(c => !(t.auto.clos||[]).includes(c)); if(!L.length || t.auto.manuel) return;
      const x = L.filter(c => { if(c.startsWith("sto:") && !B) B = besoins(); return dure(c, B)===false; });
      if(x.length) out.push([idDe(t), t.auto.regle, x]);
    });
    return out;
  }
  async function passer(){
    if(!pret() || enCours || Date.now()<pause) return 0;
    enCours = true; let n = 0; const moi = session.userId;
    try{
      let C = aCreer(brut), T = brut;
      if(C.length){                                                    // liste relue au serveur : un appareil qui se réveille ne juge pas sur une vieille liste
        const d = await fdb.collection("ws_tasks").get({ source:"server" }); T = d.docs.map(x => ({ _id:x.id, ...x.data() })); if(!session || session.userId!==moi) return 0; C = aCreer(T);
      }
      for(const x of aFermer(T)){ if(await fermer(...x)) n++; }
      for(const x of C){ if(!session || session.userId!==moi) break; if(await creer(...x)) n++; }
      perimes = 0;
    }catch(e){
      if(e && e.perime){                                               // Gestion vient de changer : on relit, puis on reprend
        const att = Math.min(5000*Math.pow(3, perimes++), 15*60000);   // 5 s, 15 s, 45 s… : une base illisible ne doit pas être relue sans fin
        pause = Date.now()+att-1000; loadGestion().catch(() => {}).then(() => { if(session) planifier(att); });
      }
      else { pause = Date.now()+60000; console.warn("tâches automatiques :", e && (e.code || e.message)); }
    }finally{ enCours = false; }
    return n;
  }
  function planifier(ms){ if(minuteur) return; minuteur = setTimeout(() => { minuteur = null; passer(); }, ms!=null ? ms : 1500+Math.random()*2500); }   // décalage : tous les appareils n'écrivent pas au même instant
  function signaler(quoi){ if(quoi) recu[quoi] = true; if(session) planifier(); }
  setInterval(() => { if(session) planifier(); }, 5*60000);           // le temps qui passe crée aussi des retards

  /* ---------- écran ---------- */
  const depuis = iso => { const m = Math.max(1, Math.floor((Date.now()-Date.parse(iso))/60000)); return m<60 ? pl(m,"minute") : m<1440 ? pl(Math.floor(m/60),"heure") : pl(Math.floor(m/1440),"jour"); };
  const ouverte = t => t.status!=="done";
  /* Où en est la situation, maintenant */
  function raison(t){
    const a = t.auto; if(!a) return "";
    if(a.seule && !ouverte(t)) return "Réglée, fermée automatiquement";
    if(a.lot){ const L = (t.subtasks||[]).filter(x => x.cle), n = L.filter(x => x.done).length; return REGLES[a.regle].nom+" · "+(n ? n+" sur "+L.length+" réglés" : L.length+" à traiter"); }
    const c = a.cles[0]||"", id = c.slice(4); let e = null;
    if(c.startsWith("liv:")){ const o = commandes().find(o => String(o.id)===id); e = o && (retardLivraison(o, 0) || (o.delivered ? { txt:"Livrée" } : null)); }
    else if(c.startsWith("pay:")) e = wsPeut("creances") ? (etatPaiement(id, 1) || { txt:"Plus de retard" }) : null;
    else if(c.startsWith("msg:") || c.startsWith("lit:")){ const x = attenteClient(webThreads.find(t => t._id===id)); e = { txt:x ? "Sans réponse depuis "+depuis(x.depuis) : "Une réponse a été envoyée" }; }
    return e ? e.txt : REGLES[a.regle].nom;
  }
  const marque = t => estAuto(t) ? `<div class="ta-r">${icon(REGLES[t.auto.regle].ic,13)}<span>${esc(raison(t))}</span></div>` : "";
  function lien(t){
    const a = t.auto; if(a.lot) return ""; const c = a.cles[0]||"", id = c.slice(4);
    if(c.startsWith("liv:")) return `<button class="btn ghost sm" data-ta-aller="chan:obj:cmd:${esc(id)}">${icon("chat",13)} Ouvrir le dossier</button>`;
    if(c.startsWith("pay:")) return `<button class="btn ghost sm" data-ta-aller="chan:obj:cli:${esc(id)}">${icon("chat",13)} Ouvrir le dossier</button>`;
    return `<button class="btn ghost sm" data-ta-fil="${esc(id)}">${icon("chat",13)} Lire et répondre</button>`;
  }
  function bandeau(t){
    if(!estAuto(t)) return "";
    return `<div class="ta-b"><div class="ta-b-i">${icon(REGLES[t.auto.regle].ic,18)}</div><div><b>${esc(raison(t))}</b><p>Tâche créée automatiquement. ${esc(REGLES[t.auto.regle].fin)}</p>${lien(t)}</div></div>`;
  }
  function brancherFiche(t){
    document.querySelectorAll("[data-ta-aller]").forEach(b => b.onclick = () => { closeModal(); MG.aller(b.dataset.taAller); });
    document.querySelectorAll("[data-ta-fil]").forEach(b => b.onclick = () => { closeModal(); activeClientThread = b.dataset.taFil; goView("clients"); });
  }
  const peutIgnorer = t => isAdmin() || t.assignee===session.userId;
  /* Effacer le document ferait renaître la tâche : on garde sa trace, masquée */
  function ignorer(t){
    confirmDialog("Ignorer cette tâche ? Elle ne reviendra pas pour cette situation.", async () => {
      const r = brut.find(x => idDe(x)===idDe(t)) || t;
      await wsUpdate("ws_tasks", idDe(t), { status:"done", doneAt:nowISO(), doneBy:session.userId, auto:Object.assign({}, r.auto, { ignore:true }) }); closeModal(); toast("Tâche ignorée");
    }, { ok:"Ignorer" });
  }

  function fenetreReglages(){
    if(!isAdmin()) return;
    const ligne = r => { const R = REGLES[r], x = reglage(r), gens = actifs().filter(u => peutRecevoir(u, r)), adm = userName(responsableParDefaut());
      return `<div class="ta-l" data-ta-regle="${r}"><label class="ta-on"><input type="checkbox" data-c="on" ${x.on?"checked":""}><span><b>${esc(R.nom)}</b><i>${esc(R.aide)}</i></span></label>
        <div class="ta-c"><label>Responsable<select data-c="qui"><option value="">${esc(adm)} (par défaut)</option>${gens.map(u => `<option value="${u.id}" ${x.qui===u.id?"selected":""}>${esc(u.name)}</option>`).join("")}</select></label>
        ${R.jours!=null ? `<label>Délai<span class="ta-d"><input type="number" min="${r==="paiement"?1:0}" max="90" inputmode="numeric" data-c="jours" value="${x.jours}"> ${esc(R.unite)}</span></label>` : ""}</div></div>`; };
    openModal(`<div class="row" style="justify-content:space-between"><h3>Tâches automatiques</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>
      <p class="muted ta-intro">Le Workspace crée ces tâches dès qu'un membre de l'équipe a l'application ouverte. Si le responsable est en congé, la tâche va à l'administrateur.</p>
      ${Object.keys(REGLES).map(ligne).join("")}
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost" onclick="closeModal()">Annuler</button><button class="btn" id="ta-ok">Enregistrer</button></div>`);
    el("ta-ok").onclick = async () => {
      const R = {}; document.querySelectorAll("[data-ta-regle]").forEach(l => { const c = n => l.querySelector(`[data-c=${n}]`), j = c("jours"), v = j ? Math.round(+j.value) : NaN;
        R[l.dataset.taRegle] = { on:c("on").checked, qui:c("qui").value ? +c("qui").value : null, ...(j ? { jours:j.value!=="" && v>=+j.min && v<=90 ? v : REGLES[l.dataset.taRegle].jours } : {}) }; });
      // statut « done » : sans effet sur les compteurs d'un onglet resté sur l'ancienne version
      try{ await wsAdd("ws_tasks", { id:REGLAGES, title:"Réglages des tâches automatiques", status:"done", assignee:null, creator:session.userId, created:nowISO(), auto:{ reglages:R } }); closeModal(); toast("Réglages enregistrés ✓"); }
      catch(e){ toast("Enregistrement refusé"); }
    };
  }
  const responsableParDefaut = () => (actifs().filter(u => u.role==="admin").sort((x,y) => x.id-y.id)[0]||{}).id;

  /* L'état seul, sans le titre : une tâche masquée compte dans les promesses du point d'équipe sans être montrée */
  const etat = id => { const t = brut.find(x => idDe(x)===id); return t ? t.status : null; };
  return { recevoir, etat, refiltrer, oublier, signaler, passer, situations, estAuto, raison, marque, bandeau, brancherFiche, ignorer, peutIgnorer, fenetreReglages, reglage, estLitige:t => RX_LITIGE.test(sansAccent(t)) };
})();
window.TA = TA;
