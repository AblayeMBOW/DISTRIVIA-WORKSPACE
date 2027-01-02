/* ============================================================
   DISTRIVIA Workspace — Messagerie
   Une messagerie qui connaît l'entreprise, sans IA ni serveur :
   · dossiers : chaque commande, client ou produit a sa conversation, avec sa fiche en direct et les faits de Gestion tissés dans le fil ;
   · histoire : remonter le temps d'une conversation ; la fiche de la commande reprend l'état qu'elle avait à ce moment-là ;
   · phrase → tâche : « Awa, prépare CMD-0042 pour demain 10h » devient une tâche suivie dans le message ;
   · « À moi de jouer » : ce qui attend une réponse de moi, et ce que j'attends des autres ;
   · envoi sans perte hors connexion, vu par, écrit en ce moment, envoi programmé, notes vocales avec onde.

   Chargé AVANT le script principal : rien n'est lu dans l'application au chargement, seulement à l'appel.
   Stockage : ws_messages et ws_tasks, sans nouvelle collection ni changement des règles Firestore v2.4. Un collègue ne modifie sur
   le message d'autrui que « reactions », « poll » et « readBy » ; l'épingle est donc rangée dans reactions.pin.
   Les dossiers sont des canaux (type « chan », channel « obj:cmd:12 ») : visibles par toute l'équipe, comme les autres canaux.
   ============================================================ */
const MG = (function(){
  "use strict";
  const MOI = "@moi", PAGE = 80, JOUR = 86400000;
  const E = {};                                   // état de l'écran, remis à zéro à chaque changement de compte
  function etat(){
    if(E.uid === session.userId) return E;
    clearInterval(E.lecture);
    Object.assign(E, { uid:session.userId, ecran:"liste", cleVue:"chan:general", ouvert:null, T:null, lecture:null, limite:PAGE, cherche:"", moi:"moi",
      pieces:[], tacheOn:false, edition:null, bas:true, neufs:0, ficheOuverte:false, version:0, lusEnvoyes:new Set(), brouillons:lire("brouillons", {}), file:lire("file", {}), refsSaisie:[] });
    return E;
  }
  const lire = (n, d) => { try{ return JSON.parse(localStorage.getItem("distrivia-ws-"+n+":"+session.userId)) || d; }catch(e){ return d; } };
  const ecrire = (n, v) => { try{ localStorage.setItem("distrivia-ws-"+n+":"+session.userId, JSON.stringify(v)); return true; }catch(e){ return false; } };

  /* ---------- petits outils ---------- */
  const ICONES = {
    cherche:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', plus3:'<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
    jouer:'<path d="M7 4l13 8-13 8z" fill="currentColor"/>', pause:'<path d="M7 4v16M17 4v16" stroke-width="4"/>', double:'<path d="M2 12.5l4.5 4.5L16 7M11 16l1 1L22 7"/>',
    histoire:'<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3.5 2"/>', bas:'<path d="M12 5v14M6 13l6 6 6-6"/>', fichier:'<path d="M14 3H6v18h12V7zM14 3v4h4"/>',
    image:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.3"/>', copier:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
    retour:'<path d="M15 5l-7 7 7 7"/>', attente:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5h4"/>', moi:'<path d="M12 3l2.2 5.3 5.8.4-4.4 3.7 1.4 5.6-5-3.1-5 3.1 1.4-5.6L4 8.7l5.8-.4z"/>'
  };
  const ic = (n, s) => ICONES[n] ? `<svg viewBox="0 0 24 24" width="${s||16}" height="${s||16}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n]}</svg>` : icon(n, s||16);
  const sansAccent = s => Array.from(String(s||"")).map(c => c.normalize("NFD")[0]).join("").toLowerCase().replace(/’/g, "'");   // même longueur que l'original
  const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ms = iso => new Date(iso).getTime() || 0;
  const pl = (n, s, p) => n+" "+(n>1 ? (p||s+"s") : s);
  const F = n => Math.round(n).toLocaleString("fr-FR").replace(/[\s\u202f\u00a0]/g, " ")+" F";
  const jourLocal = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  const JOURS = ["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"], MOIS = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];
  function ecartJours(t){ const a=new Date(t), b=new Date(); a.setHours(0,0,0,0); b.setHours(0,0,0,0); return Math.round((b-a)/JOUR); }
  function nomJour(t){
    const n=ecartJours(t), d=new Date(t);
    if(n===0) return "Aujourd'hui"; if(n===1) return "Hier"; if(n===-1) return "Demain";
    const s=JOURS[d.getDay()]+" "+d.getDate()+" "+MOIS[d.getMonth()]+(d.getFullYear()!==new Date().getFullYear() ? " "+d.getFullYear() : "");
    return s[0].toUpperCase()+s.slice(1);
  }
  function quand(t){ const n=ecartJours(t); if(n===0) return clockHM(t); if(n===1) return "hier"; const d=new Date(t); return n>0 && n<7 ? JOURS[d.getDay()].slice(0,3)+"." : String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0"); }
  function echeance(due, heure){ if(!due) return ""; const n=-ecartJours(due+"T12:00:00"); const j= n===0 ? "aujourd'hui" : n===1 ? "demain" : n===-1 ? "hier" : (n>1 && n<7) ? JOURS[new Date(due+"T12:00:00").getDay()] : "le "+frDate(due).slice(0,5); return j+(heure ? " à "+heure.replace(":"," h ").replace(" h 00"," h") : ""); }
  const prenom = id => { const n=userName(id); return n==="—" ? n : n.split(" ")[0]; };
  const equipe = () => users.filter(u => u.active!==false);

  /* ---------- conversations ---------- */
  const estPrive = m => m.type==="dm" || (m.type==="poll" && m.to!=null);          // « poll » : anciens sondages privés, qui n'étaient affichés nulle part
  const estMessage = m => m.type==="chan" || estPrive(m);
  const cleDm = (a, b) => "dm:"+[a, b].sort().join("-");
  const cleDe = m => estPrive(m) ? cleDm(m.from, m.to) : "chan:"+m.channel;
  const cleCourante = () => dmWith ? cleDm(session.userId, dmWith) : "chan:"+currentChannel;
  const surMoi = () => !dmWith && currentChannel===MOI;
  const autreDe = cle => { const p=cle.slice(3).split("-").map(Number); return p[0]===session.userId ? p[1] : p[0]; };
  const refDe = cle => { const p=/^chan:obj:(\w+):(.+)$/.exec(cle||""); return p ? { k:p[1], id:p[2] } : null; };

  let _idx=null, _idxSrc=null, _idxV=-1;
  function index(){                                                                  // clé de conversation → messages triés
    const e=etat(); if(_idx && _idxSrc===wsMessages && _idxV===e.version) return _idx;
    const connus=new Set(wsMessages.map(m => m._id)), M=new Map();
    wsMessages.concat(Object.values(e.file).filter(m => !connus.has(m.id))).forEach(m => {
      if(!estMessage(m) || m.annule) return;
      const k=cleDe(m); if(!M.has(k)) M.set(k, []); M.get(k).push(m);
    });
    M.forEach(l => l.sort((a,b) => a.created<b.created ? -1 : a.created>b.created ? 1 : 0));
    _idx=M; _idxSrc=wsMessages; _idxV=e.version; return M;
  }
  const fil = cle => index().get(cle) || [];
  const idDe = m => m.id || m._id;
  const parId = id => { for(const l of index().values()){ const m=l.find(x => x.id===id || x._id===id); if(m) return m; } return null; };
  const programme = m => !!m.prevu && ms(m.created)>Date.now();
  const luPar = (m, u) => Array.isArray(m.readBy) && m.readBy.includes(u);

  /* Lecture : gardée dans ce navigateur ET sur le message (readBy), donc commune au téléphone et à l'ordinateur. */
  function dernierLu(cle){
    let ancien=0; const loc=lire("lu", {});
    if(loc[cle]===undefined) try{ ancien=(JSON.parse(localStorage.getItem("distrivia-ws-read")||"{}"))[cle]||0; }catch(e){}
    let t=loc[cle]||ancien;
    fil(cle).forEach(m => { if((luPar(m, session.userId) || (m.from===session.userId && !m.prevu)) && ms(m.created)>t) t=ms(m.created); });
    return t;
  }
  function suivi(cle){                                                               // un dossier ne compte que si je m'y suis exprimé, si l'on m'y cite, ou si j'y ai une tâche
    if(!refDe(cle)) return true;
    return fil(cle).some(m => m.from===session.userId || citeMoi(m)) || wsTasks.some(t => (t.msgCle===cle || (t.projet && cle==="chan:obj:prj:"+t.projet)) && t.assignee===session.userId);
  }
  const citeMoi = m => m.from!==session.userId && (m.mentions||[]).includes(session.userId);
  function nonLus(cle){ if(!suivi(cle)) return []; const t=dernierLu(cle); return fil(cle).filter(m => m.from!==session.userId && !m.recalled && ms(m.created)>t); }
  function totalNonLus(){ if(!session) return 0; let n=0; index().forEach((l, cle) => { n+=nonLus(cle).length; }); return n; }
  function marquerLu(cle){
    const e=etat(); if(document.hidden || e.T!==null) return;
    const l=fil(cle).filter(m => m.from!==session.userId && !programme(m)), d=l[l.length-1];
    const loc=lire("lu", {}); loc[cle]=Math.max(loc[cle]||0, d ? ms(d.created) : 0, Date.now()); ecrire("lu", loc);
    if(d && d._id && !luPar(d, session.userId) && !e.lusEnvoyes.has(d._id)){ e.lusEnvoyes.add(d._id); maj1(d, { readBy:union(session.userId) }).catch(() => e.lusEnvoyes.delete(d._id)); }
  }
  const union = v => firebase.firestore.FieldValue.arrayUnion(v), retrait = v => firebase.firestore.FieldValue.arrayRemove(v);
  const maj1 = (m, patch) => wsUpdate("ws_messages", m._id||m.id, patch);

  /* ---------- objets de Gestion : commandes, clients, produits ---------- */
  let _g=null, _go=null;
  function G(){
    if(_go===gestionState && _g) return _g;
    const s=gestionState||{}, parI=(l => new Map((l||[]).map(x => [String(x.id), x])));
    _g={ cmd:parI(s.orders), cli:parI(s.clients), pro:parI(s.products), num:new Map() };
    (s.orders||[]).forEach(o => { if(o.num) _g.num.set(String(o.num).toUpperCase(), o); });
    _go=gestionState; return _g;
  }
  const projet = id => { const p=PJ.parId(id); return p ? { id:p._id, name:p.title, p } : null; };                   // les projets vivent dans le Workspace, pas dans Gestion
  const objet = r => r && (r.k==="prj" ? projet(r.id) : (G()[r.k]||new Map()).get(String(r.id))) || null;
  const nomObjet = r => { const o=objet(r); return o ? (r.k==="cmd" ? o.num : o.name) : (r.n || "Dossier"); };
  const ICO = { cmd:"box", cli:"store", pro:"receipt", prj:"target" }, GENRE = { cmd:"Commande", cli:"Client", pro:"Produit", prj:"Projet" };
  const voitMontants = () => wsPeut("creances") || wsPeut("finance");
  const clientDe = o => { const c=G().cli.get(String(o.clientId)); return c ? c.name : "Client"; };
  const somme = q => Object.values(q).reduce((a,b) => a+b, 0);
  const ETAT_CMD = { a_preparer:["À préparer","attente"], preparee:["Préparée","cours"], expediee:["En livraison","cours"], partielle:["Livrée en partie","attente"], echouee:["Livraison échouée","mal"], reportee:["Reportée","attente"], livree:["Livrée","bien"], retournee:["Retournée","neutre"], annulee:["Annulée","neutre"] };

  /* Gestion date ses faits « AAAA-MM-JJ HH:MM » en temps universel ; certains n'ont que le jour. */
  const instant = (ts, date) => { const s=String(ts||""); if(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(s)) return { t:ms(s.slice(0,16).replace(" ","T")+":00Z"), jour:false }; const d=String(date||s).slice(0,10); return { t:ms(d+"T00:00:00"), jour:true }; };
  function faits(o){                                                                  // ce qui est arrivé à la commande, daté
    const L=[], add=(x, ico, txt, ton) => { if(x.t) L.push({ fait:true, t:x.t, jour:x.jour, ico, txt, ton, id:o.id+"|"+L.length+"|"+x.t }); };
    add(instant("", o.date), "receipt", `Commande <b>${esc(o.num)}</b> enregistrée`+(o.createdBy ? " par "+esc(o.createdBy) : ""));
    const envois=Array.isArray(o.shipments) ? o.shipments : [], total=somme(DistriviaCalcul.orderedQty(o));
    ((o.dlv||{}).history||[]).forEach(h => {
      if((h.state==="livree" || h.state==="partielle") && envois.length) return;       // déjà raconté par l'envoi lui-même
      const x=instant(h.ts), qui=h.by ? " · "+esc(h.by) : "";
      if(h.state==="preparee") add(x, "check", "Commande préparée"+qui);
      else if(h.state==="expediee") add(x, "send", "Partie en livraison"+(h.driver ? " avec <b>"+esc(h.driver)+"</b>" : "")+qui);
      else if(h.state==="echouee") add(x, "x", "Livraison échouée"+(h.motif ? " : "+esc(h.motif) : "")+qui, "mal");
      else if(h.state==="reportee") add(x, "clock", "Livraison reportée"+(h.planned ? " au "+frDate(h.planned) : "")+(h.motif ? " : "+esc(h.motif) : "")+qui, "attente");
    });
    if(o.status==="cancelled" && o.cancelledAt) add(instant(o.cancelledAt), "x", "Commande annulée"+(o.cancelledBy ? " par "+esc(o.cancelledBy) : "")+(o.cancelReason ? " : "+esc(o.cancelReason) : ""), "mal");
    let livre=0;
    envois.forEach(s => { const n=(s.lines||[]).reduce((a,l) => a+(+l.qty||0), 0); livre+=n; add(instant(s.ts, s.date), "box", (livre>=total ? "Livraison terminée" : "Livraison partielle")+` : <b>${livre}/${total}</b> articles remis`+(s.driver ? " · "+esc(s.driver) : ""), livre>=total ? "bien" : ""); });
    if(!envois.length && o.delivered && o.deliveredDate) add(instant("", o.deliveredDate), "box", "Commande livrée", "bien");
    if(voitMontants()){
      DistriviaCalcul.payEvents(o).forEach(p => add(instant(p.ts, p.date), "money", (+p.amount<0 ? "Encaissement annulé : <b>" : "Encaissé : <b>")+F(Math.abs(+p.amount||0))+"</b>"+(p.method ? " · "+esc(p.method) : ""), +p.amount<0 ? "mal" : "bien"));
      (o.returns||[]).forEach(r => add(instant(r.ts, r.date), "recall", "Retour de marchandise : <b>"+F(+r.amount||0)+"</b>", "attente"));
    }
    return L.sort((a,b) => a.t-b.t);
  }
  /* La commande telle qu'elle était à l'instant T (null : maintenant). Les calculs restent ceux de Gestion. */
  function commandeA(o, T){
    if(T===null || T===undefined) return o;
    const av=(ts, d) => instant(ts, d).t<=T, h=((o.dlv||{}).history||[]).filter(x => av(x.ts)), envois=(o.shipments||[]).filter(s => av(s.ts, s.date)), dernier=k => (h.filter(x => x[k]).slice(-1)[0]||{})[k]||"";
    const c=Object.assign({}, o, { status:o.status==="cancelled" && !(o.cancelledAt && av(o.cancelledAt)) ? "pending" : o.status, shipments:envois, returns:(o.returns||[]).filter(r => av(r.ts, r.date)), payments:(o.payments||[]).filter(p => av(p.ts, p.date)),
      dlv:Object.assign({}, o.dlv, { history:h, state:h.length ? h[h.length-1].state : "a_preparer", driver:dernier("driver"), planned:dernier("planned") }) });
    const dh=h[h.length-1], de=envois[envois.length-1];                                    // un envoi plus récent que la dernière étape l'emporte sur elle
    if(de && (!dh || instant(de.ts, de.date).t>=instant(dh.ts).t)) c.dlv.state="a_preparer";
    c.delivered = (o.shipments||[]).length ? (envois.length>0 && !somme(DistriviaCalcul.remainingQty(Object.assign({}, c, { delivered:false })))) : !!(o.delivered && av("", o.deliveredDate||o.date));
    return c;
  }
  function resume(o, T){
    const c=commandeA(o, T), st=DistriviaCalcul.deliveryState(c), N=DistriviaCalcul.deliveryCount(c), e=ETAT_CMD[st]||[st,"neutre"];
    return { st, nom:e[0], ton:e[1], total:N.total, livre:N.done, part:String(N.done+"/"+N.total).replace(/\./g, ","), du:voitMontants() && c.status!=="cancelled" ? DistriviaCalcul.orderDue(c) : null, montant:voitMontants() ? DistriviaCalcul.orderTotal(c) : null, c };
  }
  const puce = (nom, ton) => `<span class="mg-puce ${ton}">${esc(nom)}</span>`;
  function ouvertesDe(cid){ return ((gestionState||{}).orders||[]).filter(o => String(o.clientId)===String(cid) && o.status!=="cancelled" && (!o.delivered || (voitMontants() && DistriviaCalcul.orderDue(o)>0))); }

  /* Fiche courte dans un message. À côté de l'état d'aujourd'hui, celui du moment où le message est parti. */
  function carte(r, m, T){
    const o=objet(r); if(!o) return "";
    let l1="", l2="";
    if(r.k==="cmd"){
      const a=resume(o, T), avant=resume(o, ms(m.created));
      l1=puce(a.nom, a.ton); l2=`${a.part} livrés`+(a.du!==null ? (a.du>0 ? " · reste "+F(a.du) : " · payée") : "");
      if(T===null && avant.st!==a.st) l2+=`<span class="mg-avant">${esc(avant.nom)} quand ce message a été écrit</span>`;
      return `<button class="mg-carte" data-a="aller" data-cle="chan:obj:cmd:${esc(o.id)}"><span class="mg-carte-ic">${ic("box",17)}</span><span class="mg-carte-t"><b>${esc(o.num)}</b> ${esc(clientDe(o))}<i>${l2}</i></span>${l1}</button>`;
    }
    if(r.k==="cli"){ const n=ouvertesDe(o.id), du=voitMontants() ? n.reduce((a,x) => a+DistriviaCalcul.orderDue(x), 0) : null; l1=n.length ? pl(n.length,"commande")+" en cours" : "Aucune commande en cours"; if(du) l1+=" · doit "+F(du); }
    else if(r.k==="prj"){ const b=PJ.bilan(o.p); l1=b.n ? b.fait+" sur "+pl(b.n,"tâche") : "Aucune tâche"; l2=puce(PJ.ETATS[o.p.status], o.p.status==="termine" ? "bien" : "cours"); }
    else { const s=+o.stock||0, bas=s<=(+o.alert||0); l1=s+" en stock"; l2=puce(s<=0 ? "Épuisé" : bas ? "Stock bas" : "Disponible", s<=0 ? "mal" : bas ? "attente" : "bien"); }
    return `<button class="mg-carte" data-a="aller" data-cle="chan:obj:${r.k}:${esc(o.id)}"><span class="mg-carte-ic">${ic(ICO[r.k],17)}</span><span class="mg-carte-t"><b>${esc(o.name)}</b><i>${l1}</i></span>${l2}</button>`;
  }

  /* ---------- texte : personnes, objets, liens, gras ---------- */
  function nomsCites(){                                                               // du plus long au plus court : « @Moussa Ndiaye » avant « @Moussa »
    const L=[["tous", equipe().map(u => u.id)]];
    users.forEach(u => { [u.name, (u.name||"").split(" ")[0], u.login].forEach(n => { if(n && !L.some(x => sansAccent(x[0])===sansAccent(n))) L.push([n, [u.id]]); }); });
    return L.sort((a,b) => b[0].length-a[0].length);
  }
  function mentionsDe(txt){
    const ids=new Set(); let t=sansAccent(txt);
    nomsCites().forEach(([n, l]) => { const r=new RegExp("@"+rx(sansAccent(n))+"(?![\\w-])", "g"); if(r.test(t)){ l.forEach(i => ids.add(i)); t=t.replace(r, " "); } });
    ids.delete(session.userId); return [...ids];
  }
  const RX_NUM = /[A-Z]{2,5}-\d{2,}/gi;
  function refsDe(m){                                                                 // objets cités : choisis avec « # » ou reconnus au numéro
    const L=(m.refs||[]).slice();
    (String(m.text||"").match(RX_NUM)||[]).forEach(n => { const o=G().num.get(n.toUpperCase()); if(o && !L.some(r => r.k==="cmd" && String(r.id)===String(o.id))) L.push({ k:"cmd", id:o.id, n:o.num }); });
    return L;
  }
  function html(m){
    const txt=String(m.text||""), refs=refsDe(m), noms=nomsCites(), cites=refs.filter(r => r.k!=="cmd" && r.n);
    const r=new RegExp("(https?:\\/\\/[^\\s<]+[^\\s<.,;:!?)\\]])|(@(?:"+noms.map(x => rx(x[0])).join("|")+")(?![\\wÀ-ÿ-]))|("+(cites.length ? cites.map(x => rx("#"+x.n)).join("|")+"|" : "")+"[A-Z]{2,5}-\\d{2,})|\\*([^*\\n]+)\\*|(?<![\\wÀ-ÿ])_([^_\\n]+)_(?![\\wÀ-ÿ])", "gi");
    let out="", i=0, x;
    while((x=r.exec(txt))){
      out+=esc(txt.slice(i, x.index)); i=x.index+x[0].length;
      if(x[1]) out+=`<a href="${esc(x[1])}" target="_blank" rel="noopener">${esc(x[1])}</a>`;
      else if(x[2]) out+=`<span class="mention">${esc(x[2])}</span>`;
      else if(x[3]){ const f=x[3][0]==="#" ? cites.find(c => sansAccent("#"+c.n)===sansAccent(x[3])) : refs.find(c => c.k==="cmd" && String(c.n).toUpperCase()===x[3].toUpperCase()); out+=f ? `<button class="mg-ref" data-a="aller" data-cle="chan:obj:${f.k}:${esc(f.id)}">${esc(x[3].replace(/^#/, ""))}</button>` : esc(x[3]); }
      else if(x[4]) out+="<b>"+esc(x[4])+"</b>"; else out+="<i>"+esc(x[5])+"</i>";
    }
    return out+esc(txt.slice(i));
  }
  const extrait = (m, n) => { let t= m.recalled ? "Message rappelé" : m.poll ? "Sondage : "+m.poll.question : (m.text || (m.attachment ? ({ image:"Photo", audio:"Note vocale" }[m.attachment.type] || m.attachment.name || "Fichier") : "")); t=t.replace(/\s+/g," "); return t.length>n ? t.slice(0,n-1)+"…" : t; };

  /* ---------- phrase → tâche (règles écrites ici, aucune IA) ---------- */
  const VERBES = "prepare|livre|appelle|rappelle|envoie|verifie|fais|contacte|relance|recupere|depose|imprime|range|compte|confirme|finis|termine|apporte|encaisse|paie|charge|passe|organise|regle|cherche|mets|corrige|reserve|commande|nettoie|expedie|scanne|classe|note|demande|prends|refais|emballe|facture|va|occupe-toi";
  const RX_DEMANDE = new RegExp("\\b(peux[- ]tu|pourrais[- ]tu|pouvez[- ]vous|tu peux|vous pouvez|merci de|il faut|faut|tu dois|vous devez|pense[sz]? a|n'oublie[sz]? pas|occupez-vous|(?:"+VERBES+")(?:z|r|nt)?)\\b");
  const RX_JE = new RegExp("\\b(je m'en occupe|je m'occupe|je m'en charge|je vais|je (?:le |la |les |l'|te |vous |lui |leur |t'|vous l')*(?:"+VERBES+"))\\b");
  const NB = { un:1, une:1, deux:2, trois:3, quatre:4, cinq:5 };
  function lireDate(t){                                                               // t : texte sans accent → { due, heure }
    const d=new Date(); d.setHours(0,0,0,0); const plus=n => { const x=new Date(d); x.setDate(x.getDate()+n); return jourLocal(x); };
    let due="", heure="", x;
    if((x=/\bdans (\d+|une?|deux|trois|quatre|cinq) ?(minutes?|min|heures?|h)\b/.exec(t))){ const n=NB[x[1]]||+x[1], z=new Date(Date.now()+n*(x[2][0]==="m" ? 60000 : 3600000)); return { due:jourLocal(z), heure:clockHM(z) }; }
    if((x=/\b(\d{1,2}) ?h ?([0-5]\d)?\b/.exec(t)) && +x[1]<24) heure=x[1].padStart(2,"0")+":"+(x[2]||"00"); else if((x=/\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(t))) heure=x[1].padStart(2,"0")+":"+x[2]; else if(/\b(a|avant|vers) midi\b/.test(t)) heure="12:00";
    if(/\bapres[- ]demain\b/.test(t)) due=plus(2);
    else if(/\bdemain\b/.test(t)) due=plus(1);
    else if(/\b(aujourd'hui|ce soir|ce matin|cet? apres[- ]midi|tout de suite|immediatement)\b/.test(t)) due=plus(0);
    else if((x=/\bdans (\d+|une?|deux|trois|quatre|cinq) (jours?|semaines?)\b/.exec(t))) due=plus((NB[x[1]]||+x[1])*(x[2][0]==="s" ? 7 : 1));
    else if((x=/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/.exec(t)) || (x=new RegExp("\\b(\\d{1,2}|1er) ("+MOIS.map(sansAccent).join("|")+")\\b").exec(t))){
      const j=parseInt(x[1],10), mo=isNaN(+x[2]) ? MOIS.map(sansAccent).indexOf(x[2]) : +x[2]-1; let z=new Date(+x[3]||d.getFullYear(), mo, j);
      if(z.getMonth()===mo && z.getDate()===j){ if(!x[3] && z<d) z=new Date(d.getFullYear()+1, mo, j); due=jourLocal(z); }
    }
    else if((x=/\ble (\d{1,2}|1er)\b(?! ?h)/.exec(t)) && parseInt(x[1],10)>=1 && parseInt(x[1],10)<=31){ const j=parseInt(x[1],10); let z=new Date(d.getFullYear(), d.getMonth(), j); if(z<d) z=new Date(d.getFullYear(), d.getMonth()+1, j); if(z.getDate()===j) due=jourLocal(z); }
    else if(/\bfin (de la|de|du) semaine\b|\bcette semaine\b/.test(t)) due=plus((5-d.getDay()+7)%7);
    else if(/\bfin (du|de) mois\b/.test(t)) due=jourLocal(new Date(d.getFullYear(), d.getMonth()+1, 0));
    else if((x=new RegExp("\\b("+JOURS.join("|")+")\\b").exec(t))) due=plus((JOURS.indexOf(x[1])-d.getDay()+7)%7 || 7);
    if(heure && !due) due=heure>clockHM(new Date()) ? plus(0) : plus(1);
    return { due, heure };
  }
  const RX_QUAND = new RegExp("\\s*,?\\s*\\b(?:(?:pour|avant|d'ici|vers|des|a|le) )*(?:apres[- ]demain|demain(?: matin| soir| midi)?|aujourd'hui|ce soir|ce matin|cet? apres[- ]midi|tout de suite|immediatement|midi|dans (?:\\d+|une?|deux|trois|quatre|cinq) ?(?:minutes?|min|heures?|h|jours?|semaines?)|\\d{1,2} ?h ?(?:[0-5]\\d)?|(?:[01]?\\d|2[0-3]):[0-5]\\d|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{4})?|(?:\\d{1,2}|1er) (?:"+MOIS.map(sansAccent).join("|")+")|(?:la )?fin (?:de la|de|du) (?:semaine|mois)|cette semaine|(?:"+JOURS.join("|")+")(?: prochain)?(?: (?:matin|soir))?)(?![\\w])", "g");
  function sansDate(t){ const n=sansAccent(t); let out="", i=0, x; RX_QUAND.lastIndex=0; while((x=RX_QUAND.exec(n))){ out+=t.slice(i, x.index); i=x.index+x[0].length; } return (out+t.slice(i)).replace(/\s+([.,;])/g,"$1").trim(); }
  function lireDemande(txt, dm){
    const t=sansAccent(txt).trim(); if(t.length<8) return null;
    const dt=lireDate(t), je=RX_JE.test(t), dem=RX_DEMANDE.test(t); let qui=null;
    if(je) qui=session.userId;
    else {
      const c=mentionsDe(txt); if(c.length===1) qui=c[0];
      if(!qui){ const u=equipe().find(u => u.id!==session.userId && new RegExp("^(?:bonjour |salut )?"+rx(sansAccent(u.name.split(" ")[0]))+"\\s*[,:]").test(t)); if(u) qui=u.id; }
      if(!qui && dm && dem) qui=dm;
    }
    if(!qui || !(je ? (dt.due || /m'en (occupe|charge)/.test(t)) : dem)) return null;
    if(/\?\s*$/.test(t) && !je && !/\b(peux|pourrais|pouvez|peux-tu)\b/.test(t)) return null;           // « tu livres demain ? » demande une réponse, pas un travail
    let titre=txt.replace(/\s+/g," ").trim().replace(/^(bonjour|salut)[\s,!]+/i,"");
    nomsCites().forEach(([n]) => { titre=titre.replace(new RegExp("^@?"+rx(n)+"\\s*[,:]?\\s+", "i"), "").replace(new RegExp("@("+rx(n)+")(?![\\wÀ-ÿ-])", "gi"), "$1"); });
    titre=titre.replace(/^(est-ce que )?(peux[- ]tu|pourrais[- ]tu|tu peux|pouvez[- ]vous|merci de|il faut|tu dois)\s+/i,"").replace(/[\s,]*(s'il (te|vous) pla[iî]t|stp|svp|merci)\s*[.!?]*$/i,"").replace(/\s*[?.!]+$/,"");
    if(dt.due) titre=sansDate(titre)||titre;
    if(!titre) return null;
    return { qui, due:dt.due, heure:dt.heure, titre:(titre[0].toUpperCase()+titre.slice(1)).slice(0,140) };
  }
  function creerTache(d, m){
    const r=refsDe(m).find(r => r.k==="cmd"), ref=refDe(cleDe(m)), o=ref && ref.k==="cmd" ? objet(ref) : null;
    const t={ id:d.id||uid(), title:d.titre, desc:"", assignee:d.qui, priority:"low", due:d.due||"", dueTime:d.heure||"", linkOrder:r ? r.n : o ? o.num : "", status:"todo", subtasks:[], comments:[], creator:session.userId, created:nowISO(), msgId:idDe(m), msgCle:cleDe(m) };
    if(estPrive(m)){ t.msgCle="prive"; }                                                // une tâche est lisible par toute l'équipe : elle ne dit pas entre qui se passe un échange privé
    return wsAdd("ws_tasks", t).then(() => t);
  }
  const tacheDe = m => wsTasks.find(t => t.msgId && t.msgId===idDe(m));
  const peutFinir = t => t.assignee===session.userId || t.creator===session.userId || isAdmin();
  function ligneTache(t){
    const fait=t.status==="done", tard=!fait && t.due && t.due<jourLocal(new Date());
    return `<div class="mg-tache ${fait?"faite":""} ${tard?"tard":""}"><button class="mg-coche" data-a="tache-fin" data-id="${esc(t._id||t.id)}" ${peutFinir(t)?"":"disabled"} role="checkbox" aria-checked="${fait}" aria-label="${fait?"Rouvrir la tâche":"Marquer la tâche comme faite"}">${fait?ic("check",13):""}</button><span class="mg-tache-t">${esc(t.title)}<i>${esc(prenom(t.assignee))}${fait ? " · fait" : t.status==="doing" ? " · en cours" : ""}${t.due && !fait ? " · "+(tard?"en retard, prévu ":"")+esc(echeance(t.due, t.dueTime)) : ""}</i></span></div>`;
  }

  /* ---------- « À moi de jouer » et « J'attends » ---------- */
  function aFaire(){
    const L=[], recent=Date.now()-21*JOUR, moi=session.userId;
    index().forEach((l, cle) => {
      l.forEach((m, i) => {
        if(m.from===moi || m.recalled || ms(m.created)<recent) return;
        const apres=l.slice(i+1).some(x => x.from===moi && (!x.replyToId || x.replyToId===idDe(m) || estPrive(m))) , reagi=Object.entries(m.reactions||{}).some(([k,v]) => k!=="pin" && (v||[]).includes(moi));
        if(m.poll){ if(!m.poll.options.some(o => (o.votes||[]).includes(moi))) L.push({ t:ms(m.created), m, cle, quoi:"Votre vote est attendu", act:"voir" }); return; }
        if(tacheDe(m) || apres || reagi) return;
        if(citeMoi(m)) L.push({ t:ms(m.created), m, cle, quoi:"Vous cite", act:"rep" });
        else if(estPrive(m) && /\?\s*$/.test(m.text||"")) L.push({ t:ms(m.created), m, cle, quoi:"Vous pose une question", act:"rep" });
      });
    });
    const auj=jourLocal(new Date());
    wsTasks.filter(t => t.assignee===moi && t.status!=="done" && t.due && t.due<=auj).forEach(t => L.push({ t:ms(t.due+"T00:00:00"), tache:t }));
    return L.sort((a,b) => b.t-a.t);
  }
  function jattends(){
    const L=[], moi=session.userId, recent=Date.now()-21*JOUR;
    index().forEach((l, cle) => l.forEach((m, i) => {
      if(m.from!==moi || m.recalled || programme(m) || tacheDe(m) || ms(m.created)<recent) return;
      const cibles=estPrive(m) ? (/\?\s*$/.test(m.text||"") ? [m.to] : []) : (m.mentions||[]);
      const manque=cibles.filter(u => !l.slice(i+1).some(x => x.from===u) && !Object.entries(m.reactions||{}).some(([k,v]) => k!=="pin" && (v||[]).includes(u)));
      if(manque.length) L.push({ t:ms(m.created), m, cle, manque });
    }));
    wsTasks.filter(t => t.creator===moi && t.assignee!==moi && t.status!=="done" && t.msgId).forEach(t => L.push({ t:ms(t.created), tache:t }));
    return L.sort((a,b) => b.t-a.t);
  }
  const nomFil = cle => { const r=refDe(cle); if(r) return nomObjet(r); if(cle.startsWith("dm:")) return userName(autreDe(cle)); const c=CHANNELS.find(c => "chan:"+c.id===cle); return c ? "# "+c.name : cle.slice(5); };
  function vueMoi(){
    const e=etat(), A=aFaire(), J=jattends(), L=e.moi==="moi" ? A : J;
    const ligne=x => {
      if(x.tache){ return `<div class="mg-aligne">${ligneTache(x.tache)}${x.tache.msgId && parId(x.tache.msgId) ? `<button class="btn ghost sm" data-a="voir-msg" data-id="${esc(x.tache.msgId)}">Voir le message</button>` : ""}</div>`; }
      const m=x.m, id=esc(idDe(m));
      return `<div class="mg-aligne"><span class="avatar sm ${teinte(userName(m.from))}">${initials(userName(m.from))}</span><div class="mg-aligne-t"><div class="mg-aligne-h"><b>${e.moi==="moi" ? esc(userName(m.from))+"</b> "+x.quoi.toLowerCase() : "Vous</b> attendez "+esc(x.manque.map(prenom).join(", "))} · ${esc(cleTitre(x.cle))} · ${esc(timeAgo(m.created))}</div><button class="mg-aligne-x" data-a="voir-msg" data-id="${id}">${esc(extrait(m, 160))}</button></div>
        <div class="mg-aligne-b">${e.moi==="moi" ? (x.act==="rep" ? `<button class="btn sm" data-a="repondre-a" data-id="${id}">Répondre</button><button class="btn ghost sm" data-a="vu-fait" data-id="${id}">C'est fait</button>` : `<button class="btn sm" data-a="voir-msg" data-id="${id}">Voter</button>`) : `<button class="btn ghost sm" data-a="relancer" data-id="${id}">Relancer</button>`}</div></div>`;
    };
    return `<div class="mg-moi"><div class="mg-onglets" role="tablist"><button role="tab" aria-selected="${e.moi==="moi"}" data-a="onglet" data-v="moi">À moi de jouer <b>${A.length}</b></button><button role="tab" aria-selected="${e.moi!=="moi"}" data-a="onglet" data-v="eux">J'attends les autres <b>${J.length}</b></button></div>
      ${L.length ? L.map(ligne).join("") : `<div class="mg-vide">${ic("check",26)}<b>${e.moi==="moi" ? "Rien ne vous attend." : "Vous n'attendez personne."}</b><span>${e.moi==="moi" ? "Les messages qui vous citent, les questions privées, les votes et vos tâches du jour arrivent ici." : "Les questions que vous posez et les tâches que vous confiez restent ici jusqu'à une réponse."}</span></div>`}</div>`;
  }
  const cleTitre = cle => cle.startsWith("dm:") ? "message privé" : nomFil(cle);

  /* ---------- liste de gauche ---------- */
  function rangee(cle, visuel, nom, sous, date, n, plus){
    return `<button class="mg-conv ${cle===cleCourante()?"actif":""} ${n?"nonlu":""}" data-a="aller" data-cle="${esc(cle)}">${visuel}<span class="mg-conv-t"><span class="mg-conv-h"><b>${esc(nom)}</b>${plus||""}<time>${date?esc(quand(date)):""}</time></span><span class="mg-conv-s"><span>${sous}</span>${n?`<em>${n>99?"99+":n}</em>`:""}</span></span></button>`;
  }
  function rangeeConv(cle){
    const e=etat(), l=fil(cle).filter(m => !programme(m)), d=l[l.length-1], n=nonLus(cle).length, r=refDe(cle), br=e.brouillons[cle], autre=cle.startsWith("dm:") ? autreDe(cle) : null, ecr=quiEcrit(cle);
    let vis, plus="";
    if(autre!=null) vis=`<span class="avatar sm ${teinte(userName(autre))}">${initials(userName(autre))}<i class="dot ${statusDotClass(autre)}"></i></span>`;
    else if(r){ const o=objet(r); vis=`<span class="mg-vis obj">${ic(ICO[r.k]||"box",15)}</span>`; if(o && r.k==="cmd"){ const s=resume(o, null); plus=puce(s.nom, s.ton); } }
    else vis=`<span class="mg-vis">#</span>`;
    const sous= ecr ? `<span class="mg-ecrit">${esc(ecr)}</span>` : br && br.txt && cle!==cleCourante() ? `<span class="mg-br">Brouillon :</span> ${esc(br.txt.slice(0,60))}` : d ? (d.from===session.userId ? "Vous : " : autre!=null ? "" : esc(prenom(d.from))+" : ")+esc(extrait(d, 60)) : r ? esc(GENRE[r.k]) : autre!=null ? (isOnline(autre) ? STATUS[statusOf(autre)] : "Hors ligne") : "Aucun message";
    return rangee(cle, vis, autre!=null ? userName(autre) : r ? nomObjet(r) : nomFil(cle).replace(/^# /,""), sous, d && d.created, n, plus);
  }
  function dossiersRecents(){ return [...index().keys()].filter(k => refDe(k) && fil(k).length).sort((a,b) => fil(b).slice(-1)[0].created<fil(a).slice(-1)[0].created ? -1 : 1); }
  function chercher(q){
    const s=sansAccent(q), g=gestionState||{}, a=(t) => sansAccent(t).includes(s), R=[];
    const conv=[].concat(CHANNELS.filter(c => a(c.name)).map(c => "chan:"+c.id), equipe().filter(u => u.id!==session.userId && a(u.name)).map(u => cleDm(session.userId, u.id)));
    if(conv.length) R.push(["Conversations", conv.slice(0,6).map(rangeeConv)]);
    const ob=suggereObjets(q, 6); if(ob.length) R.push(["Dossiers", ob.map(r => rangeeConv("chan:obj:"+r.k+":"+r.id))]);
    const ms_=[]; index().forEach((l, cle) => l.forEach(m => { if(!m.recalled && !programme(m) && a(m.text||"")) ms_.push([m, cle]); }));
    ms_.sort((x,y) => x[0].created<y[0].created ? 1 : -1);
    if(ms_.length) R.push([pl(ms_.length,"message"), ms_.slice(0,30).map(([m, cle]) => `<button class="mg-conv" data-a="voir-msg" data-id="${esc(idDe(m))}"><span class="avatar sm ${teinte(userName(m.from))}">${initials(userName(m.from))}</span><span class="mg-conv-t"><span class="mg-conv-h"><b>${esc(prenom(m.from))}</b><time>${esc(quand(m.created))}</time></span><span class="mg-conv-s"><span>${surligne(extraitAutour(m.text, s), s)}</span></span><span class="mg-ou">${esc(cleTitre(cle))}</span></span></button>`)]);
    return R.length ? R.map(([t, l]) => `<div class="mg-sec">${esc(t)}</div>${l.join("")}`).join("") : `<div class="mg-rien">Rien pour « ${esc(q)} ».</div>`;
  }
  const extraitAutour = (t, s) => { t=String(t).replace(/\s+/g," "); const i=sansAccent(t).indexOf(s); return i>28 ? "…"+t.slice(i-20, i+60) : t.slice(0,80); };
  const surligne = (t, s) => { const i=sansAccent(t).indexOf(s); return i<0 ? esc(t) : esc(t.slice(0,i))+"<mark>"+esc(t.slice(i,i+s.length))+"</mark>"+esc(t.slice(i+s.length)); };
  function liste(){
    const e=etat(); if(e.cherche.trim()) return chercher(e.cherche.trim());
    const n=aFaire().length, dos=dossiersRecents(), r=refDe(cleCourante()); if(r && !surMoi() && !dos.includes(cleCourante())) dos.unshift(cleCourante());
    return rangee("chan:"+MOI, `<span class="mg-vis moi">${ic("moi",16)}</span>`, "À moi de jouer", n ? pl(n,"point")+" en attente de vous" : "Rien ne vous attend", null, n)
      +`<div class="mg-sec">Canaux</div>`+CHANNELS.map(c => rangeeConv("chan:"+c.id)).join("")
      +`<div class="mg-sec">Dossiers</div>`+(dos.slice(0,12).map(rangeeConv).join("") || `<div class="mg-rien">Cherchez une commande, un client ou un produit ci-dessus : chacun a sa conversation.</div>`)
      +`<div class="mg-sec">Messages privés</div>`+(equipe().filter(u => u.id!==session.userId).map(u => cleDm(session.userId, u.id)).sort((a,b) => { const x=fil(a).slice(-1)[0], y=fil(b).slice(-1)[0]; return (y?ms(y.created):0)-(x?ms(x.created):0); }).map(rangeeConv).join("") || `<div class="mg-rien">Aucun autre membre.</div>`);
  }

  /* ---------- fil : messages, et faits de Gestion dans un dossier ---------- */
  function faitsDuFil(cle){
    const r=refDe(cle), o=objet(r); if(!o) return [];
    if(r.k==="cmd") return faits(o);
    if(r.k==="cli") return ((gestionState||{}).orders||[]).filter(x => String(x.clientId)===String(o.id)).flatMap(x => faits(x).map(f => Object.assign({}, f, { txt:f.txt.includes(esc(x.num)) ? f.txt : `<b>${esc(x.num)}</b> · `+f.txt }))).sort((a,b) => a.t-b.t).slice(-60);
    return [];
  }
  function elements(cle){                                                             // toute l'histoire, dans l'ordre
    const M=fil(cle).filter(m => !programme(m)).map(m => ({ t:ms(m.created), m }));
    return M.concat(faitsDuFil(cle)).sort((a,b) => a.t-b.t || (a.fait?-1:1));
  }
  const instantT = () => { const e=etat(); if(e.T===null) return null; const L=elements(cleCourante()), x=L[Math.min(e.T, L.length-1)]; return x ? (x.jour ? x.t+JOUR/2 : x.t) : null; };

  function piece(m){
    const a=m.attachment; if(!a) return "";
    if(a.type==="image") return `<button class="mg-photo" data-a="photo" data-id="${esc(idDe(m))}" aria-label="Agrandir la photo"><img src="${esc(a.data)}" alt="${esc(a.name||"photo")}"></button>`;
    if(a.type==="audio") return onde(a, idDe(m));
    return `<a class="file-chip" href="${esc(a.data)}" download="${esc(a.name||"fichier")}"><span class="file-ic">${ic("fichier",16)}<i>${esc(fileExtLabel(a.name, a.mime))}</i></span><span class="file-meta"><b>${esc(a.name||"fichier")}</b><span>${a.size?humanSize(a.size):""}</span></span></a>`;
  }
  function sondage(m){
    const p=m.poll, tot=new Set(p.options.flatMap(o => o.votes||[])).size;
    return `<div class="poll mg-poll"><h5>${esc(p.question)}</h5>${p.options.map((o,i) => { const v=(o.votes||[]).length, oui=(o.votes||[]).includes(session.userId); return `<button class="mg-choix ${oui?"oui":""}" data-a="vote" data-id="${esc(idDe(m))}" data-i="${i}" aria-pressed="${oui}" title="${esc((o.votes||[]).map(prenom).join(", "))}"><i style="width:${tot?Math.round(v/tot*100):0}%"></i><span>${oui?ic("check",13):""}${esc(o.text)}</span><b>${v}</b></button>`; }).join("")}<small>${pl(tot,"votant")}${p.multi?" · plusieurs choix possibles":""}</small></div>`;
  }
  function etatEnvoi(m, vus){
    const e=etat(), f=e.file[idDe(m)];
    if(f && f.echec) return `<button class="mg-echec" data-a="renvoyer" data-id="${esc(idDe(m))}">Non envoyé, réessayer</button>`;
    if(f) return `<span title="En attente du réseau">${ic("attente",12)}</span>`;
    return vus ? `<span class="vu" title="Vu">${ic("double",14)}</span>` : `<span title="Envoyé">${ic("check",12)}</span>`;
  }
  function bulle(m, suite, vus, avatars, T){
    const moi=m.from===session.userId, id=esc(idDe(m)), f=programme(m);
    if(m.recalled) return `<div class="mg-m ${moi?"moi":""} ${suite?"suite":""}" data-id="${id}">${moi?"":suite?`<span class="mg-av"></span>`:`<span class="avatar sm mg-av ${teinte(userName(m.from))}">${initials(userName(m.from))}</span>`}<div class="mg-b rappele">Message rappelé</div></div>`;
    const t=tacheDe(m), refs=refsDe(m).filter(r => objet(r) && "chan:obj:"+r.k+":"+r.id!==cleDe(m)), re=Object.entries(m.reactions||{}).filter(([k,v]) => k!=="pin" && (v||[]).length), pin=((m.reactions||{}).pin||[]).length;
    const cit=m.replyToId ? `<button class="mg-cit" data-a="voir-msg" data-id="${esc(m.replyToId)}"><b>${esc(m.replyToName||"")}</b>${esc((m.replyToText||"Pièce jointe").slice(0,110))}</button>` : "";
    return `<div class="mg-m ${moi?"moi":""} ${suite?"suite":""} ${f?"prevu":""} ${citeMoi(m)?"cite":""}" data-id="${id}">
      ${moi?"":suite?`<span class="mg-av"></span>`:`<span class="avatar sm mg-av ${teinte(userName(m.from))}">${initials(userName(m.from))}</span>`}
      <div class="mg-c">${moi||suite?"":`<div class="mg-qui">${esc(userName(m.from))}</div>`}
        <div class="mg-b" data-tape>${cit}${m.poll?sondage(m):m.text?`<div class="mg-txt">${html(m)}</div>`:""}${piece(m)}${refs.slice(0,3).map(r => carte(r, m, T)).join("")}${t && T===null?ligneTache(t):""}
          <div class="mg-pied">${pin?`<span title="Épinglé">${ic("pin",11)}</span>`:""}${m.edited?"modifié · ":""}<time title="${esc(nomJour(m.created))}">${clockHM(m.created)}</time>${moi && !f?etatEnvoi(m, vus):""}</div></div>
        ${f?`<div class="mg-prevu">${ic("clock",13)} Partira ${esc(nomJour(m.created).toLowerCase())} à ${clockHM(m.created)} <button data-a="prevu-la" data-id="${id}">Envoyer maintenant</button><button data-a="prevu-non" data-id="${id}">Annuler</button></div>`:""}
        ${re.length?`<div class="mg-reac">${re.map(([k,v]) => `<button class="${v.includes(session.userId)?"mien":""}" data-a="reagir" data-k="${esc(k)}" data-id="${id}" title="${esc(v.map(userName).join(", "))}">${reactGlyph(k)} ${v.length}</button>`).join("")}</div>`:""}
        ${avatars.length && T===null?`<div class="mg-vus" title="Vu par ${esc(avatars.map(userName).join(", "))}">${avatars.slice(0,6).map(u => `<span>${initials(userName(u))}</span>`).join("")}</div>`:""}
      </div>
      ${f || T!==null?"":`<div class="mg-outils"><button data-a="reac-menu" data-id="${id}" title="Réagir" aria-label="Réagir">${ic("like",15)}</button><button data-a="repondre" data-id="${id}" title="Répondre" aria-label="Répondre">${ic("reply",15)}</button><button data-a="en-tache" data-id="${id}" title="Faire une tâche" aria-label="Faire une tâche">${ic("task",15)}</button><button data-a="menu" data-id="${id}" title="Autres actions" aria-label="Autres actions">${ic("plus3",15)}</button></div>`}
    </div>`;
  }
  function rendreCorps(force){
    const b=el("chat-body"); if(!b || surMoi()) return;
    const e=etat(), cle=cleCourante(), tout=elements(cle), passe=e.T!==null, vis=passe ? tout.slice(0, e.T+1) : tout, deb=Math.max(0, vis.length-e.limite), L=vis.slice(deb), T=instantT();
    const vusA={}; if(!cle.startsWith("chan:"+MOI)) equipe().forEach(u => { if(u.id===session.userId) return; for(let i=tout.length-1; i>=0; i--){ const m=tout[i].m; if(m && (luPar(m, u.id) || m.from===u.id)){ vusA[u.id]={ i, m }; break; } } });
    const maxVu=Math.max(-1, ...Object.values(vusA).map(v => v.i));
    const out=[]; let jour="", prec=null, ligneNeuf=false;
    if(deb>0) out.push(["plus", `<button class="mg-plus" data-a="plus-anciens">Afficher les messages précédents</button>`]);
    L.forEach((x, k) => {
      const i=deb+k, d=jourLocal(new Date(x.t));
      if(d!==jour){ out.push(["j"+d, `<div class="mg-jour"><span>${esc(nomJour(x.t))}</span></div>`]); jour=d; prec=null; }
      if(!passe && !ligneNeuf && e.ouvert && e.ouvert.cle===cle && e.ouvert.ids.length && x.m && idDe(x.m)===e.ouvert.ids[0]){ out.push(["neuf", `<div class="mg-neuf"><span>Nouveaux messages</span></div>`]); ligneNeuf=true; prec=null; }
      if(x.fait){ out.push(["f"+x.id, `<div class="mg-fait ${x.ton||""}">${ic(x.ico,13)}<span>${x.txt}</span>${x.jour?"":`<time>${clockHM(x.t)}</time>`}</div>`]); prec=null; return; }
      const suite=!!(prec && prec.from===x.m.from && x.t-ms(prec.created)<5*60000 && !x.m.replyToId);
      const av=Object.entries(vusA).filter(([u,v]) => v.i===i && x.m.from!==+u).map(([u]) => +u);
      out.push(["m"+idDe(x.m), bulle(x.m, suite, maxVu>=i && Object.entries(vusA).some(([u,v]) => v.i>=i && +u!==session.userId), av, T)]); prec=x.m;
    });
    if(!passe) fil(cle).filter(m => programme(m) && m.from===session.userId).forEach(m => out.push(["m"+idDe(m), bulle(m, false, false, [], null)]));
    if(!out.length) out.push(["vide", vide(cle)]);
    const colle=force || e.bas || passe; synchro(b, out);
    if(colle) b.scrollTop=b.scrollHeight;
    if(!passe && !document.hidden && e.bas){ marquerLu(cle); updateBadges(); }
    const f=el("mg-descendre"); if(f){ f.hidden=e.bas || passe; f.querySelector("span").textContent=e.neufs ? pl(e.neufs,"nouveau","nouveaux") : ""; }
  }
  function vide(cle){
    const r=refDe(cle);
    return `<div class="mg-vide">${ic(r?ICO[r.k]:"chat",26)}<b>${r ? "Aucun message sur "+esc(nomObjet(r)) : cle.startsWith("dm:") ? "Écrivez à "+esc(prenom(autreDe(cle))) : "Ce canal est vide"}</b><span>${r ? "Écrivez ici tout ce qui la concerne : l'équipe retrouvera l'échange avec la fiche." : "Tapez @ pour citer une personne, # pour citer une commande, un client ou un produit."}</span></div>`;
  }
  /* Ne remplace que les lignes qui ont changé : la lecture, la sélection et le défilement ne sautent pas. */
  function synchro(h, items){
    const anciens=new Map([...h.children].map(c => [c._k, c])), premier=!h._pret; let ref=null;
    for(let i=items.length-1; i>=0; i--){
      const [k, htm]=items[i]; let n=anciens.get(k); anciens.delete(k);
      if(!n || n._h!==htm){ const t=document.createElement("template"); t.innerHTML=htm.trim(); const nv=t.content.firstElementChild; nv._k=k; nv._h=htm; if(n){ if(n===ref) ref=nv; n.replaceWith(nv); } else if(!premier && i===items.length-1) nv.classList.add("entre"); n=nv; }
      if(n.nextSibling!==ref || n.parentNode!==h) h.insertBefore(n, ref);
      ref=n;
    }
    anciens.forEach(n => n.remove()); h._pret=true;
  }

  /* ---------- histoire : la frise et le voyage dans le temps ---------- */
  function rendreFrise(){
    const f=el("mg-frise"); if(!f) return; const e=etat(), L=elements(cleCourante());
    if(L.length<6 || surMoi()){ f.hidden=true; e.T=null; return; }
    f.hidden=false;
    const n=Math.min(L.length, isMobile()?48:110), pas=L.length/n, cur=e.T===null ? L.length-1 : e.T;
    const barres=Array.from({ length:n }, (_, i) => { const g=L.slice(Math.floor(i*pas), Math.max(Math.floor(i*pas)+1, Math.floor((i+1)*pas))), cite=g.some(x => x.m && citeMoi(x.m)), fait=g.some(x => x.fait), h=fait && !g.some(x => x.m) ? 30 : Math.min(100, 28+Math.max(...g.map(x => x.m ? String(x.m.text||"").length*.55+(x.m.attachment||x.m.poll?30:0) : 0)));
      return `<i class="${cite?"c":fait?"f":""} ${Math.floor(i*pas)<=cur?"p":""}" style="height:${Math.round(h)}%"></i>`; }).join("");
    const x=L[cur], pct=L.length>1 ? cur/(L.length-1)*100 : 100;
    f.innerHTML=`<button class="mg-rejouer" data-a="rejouer" title="${e.lecture?"Arrêter":"Rejouer l'histoire"}" aria-label="${e.lecture?"Arrêter":"Rejouer l'histoire"}">${ic(e.lecture?"pause":"jouer",13)}</button>
      <div class="mg-barres" id="mg-barres" role="slider" tabindex="0" aria-label="Remonter le temps de la conversation" aria-valuemin="1" aria-valuemax="${L.length}" aria-valuenow="${cur+1}" aria-valuetext="${esc(nomJour(x.t))}">${barres}<b style="left:${pct}%"></b></div>
      <span class="mg-date">${e.T===null ? "Maintenant" : esc(quandLong(x))}</span>`;
    const r=el("mg-passe"); if(r){ r.hidden=e.T===null; if(e.T!==null) r.innerHTML=`${ic("histoire",15)}<span>Vous voyez la conversation telle qu'elle était <b>${esc(quandLong(x))}</b>.</span><button data-a="present">Revenir au présent</button>`; }
    const p=el("mg-pied"); if(p) p.hidden=e.T!==null;
  }
  const quandLong = x => nomJour(x.t).replace(/^./, c => c.toLowerCase()).replace(/^(\D+ \d)/, "$1")+(x.jour ? "" : " à "+clockHM(x.t));
  function voyager(i){ const e=etat(), n=elements(cleCourante()).length; i=Math.max(0, Math.min(n-1, i)); e.T= i>=n-1 && !e.lecture ? null : i; e.bas=true; rendreFrise(); rendreCorps(true); rendreFiche(); rendreTete(); }
  function present(){ const e=etat(); clearInterval(e.lecture); e.lecture=null; if(e.T===null) return; e.T=null; e.bas=true; rendreFrise(); rendreCorps(true); rendreFiche(); rendreTete(); }
  function rejouer(){
    const e=etat(); if(e.lecture){ clearInterval(e.lecture); e.lecture=null; rendreFrise(); return; }
    const n=elements(cleCourante()).length; let i=e.T===null ? 0 : e.T;
    e.lecture=setInterval(() => { if(!el("mg-frise") || i>=n-1){ present(); return; } voyager(++i); }, Math.max(110, Math.min(750, 14000/n)));
    voyager(i);
  }

  /* ---------- tête, fiche, bandeaux ---------- */
  function rendreTete(){
    const h=el("chat-head"); if(!h) return;
    const cle=cleCourante(), r=refDe(cle), mob=isMobile(); let g="", s="";
    if(surMoi()){ g=`<b>À moi de jouer</b>`; s="Ce qui attend une réponse, dans toutes les conversations"; }
    else if(dmWith){ g=`<span class="avatar sm ${teinte(userName(dmWith))}">${initials(userName(dmWith))}<i class="dot ${statusDotClass(dmWith)}"></i></span><b>${esc(userName(dmWith))}</b>`; s=isOnline(dmWith) ? STATUS[statusOf(dmWith)] : presOf(dmWith).at ? "vu "+timeAgo(new Date(presOf(dmWith).at).toISOString()).replace(/^à l'instant$/,"à l'instant") : "hors ligne"; }
    else if(r){ const o=objet(r); g=`<span class="mg-vis obj">${ic(ICO[r.k]||"box",16)}</span><b>${esc(nomObjet(r))}</b>`; if(o && r.k==="cmd"){ const x=resume(o, instantT()); g+=puce(x.nom, x.ton); s=esc(clientDe(o)); } else s=GENRE[r.k]||""; }
    else { const n=equipe().filter(u => u.id===session.userId || isOnline(u.id)).length; g=`<span class="mg-vis">#</span><b>${esc((CHANNELS.find(c => c.id===currentChannel)||{ name:currentChannel }).name)}</b>`; s="Toute l'équipe · "+pl(n,"en ligne","en ligne"); }
    const ecr=quiEcrit(cle), pins=surMoi() ? [] : fil(cle).filter(m => !m.recalled && ((m.reactions||{}).pin||[]).length);
    h.innerHTML=`<div class="mg-tete-t">${g}<span class="mg-sous">${ecr ? `<span class="mg-ecrit">${esc(ecr)}</span>` : s}</span></div><div class="mg-tete-b">${pins.length?`<button data-a="epingles" title="Messages épinglés">${ic("pin",15)} ${pins.length}</button>`:""}${r && objet(r)?`<button class="mg-b-fiche" data-a="fiche" aria-expanded="${etat().ficheOuverte}">${ic("receipt",15)} Fiche</button>`:""}</div>`;
    if(mob){ const t=document.querySelector(".m-ttl b"); if(t) t.textContent=titreMobile(); }
  }
  const titreMobile = () => etat().ecran==="fil" ? (surMoi() ? "À moi de jouer" : nomFil(cleCourante())) : "Messagerie";
  function rendreFiche(){
    const f=el("mg-fiche"); if(!f) return; const cle=cleCourante(), r=refDe(cle), o=objet(r), e=etat();
    f.classList.toggle("ouverte", e.ficheOuverte); f.hidden=!o; if(!o){ f.innerHTML=""; return; }
    const T=instantT(), ligne=(a, b) => `<div class="mg-l"><span>${a}</span><b>${b}</b></div>`; let h="";
    if(r.k==="cmd"){
      const x=resume(o, T), c=x.c, reste=DistriviaCalcul.remainingQty(c), rang={ a_preparer:0, preparee:1, reportee:1, echouee:2, expediee:2, partielle:2, livree:3, retournee:3 }[x.st];
      h=`<div class="mg-f-h"><b>${esc(o.num)}</b>${puce(x.nom, x.ton)}</div><button class="mg-lien" data-a="aller" data-cle="chan:obj:cli:${esc(o.clientId)}">${esc(clientDe(o))}</button>
        ${rang===undefined?"":`<div class="mg-etapes" aria-label="Étape : ${esc(x.nom)}">${["À préparer","Préparée","En livraison","Livrée"].map((n,i) => `<span class="${i<=rang?"passee":""}">${n}</span>`).join("")}</div>`}
        ${ligne("Articles livrés", x.part.replace("/", " / "))}${x.montant!==null?ligne("Montant", F(x.montant))+ligne("Reste à payer", x.du>0?F(x.du):"Payée"):""}${(c.dlv||{}).driver?ligne("Livreur", esc(c.dlv.driver)):""}${(c.dlv||{}).planned && !c.delivered?ligne("Prévue le", frDate(c.dlv.planned)):""}
        <div class="mg-f-s">Articles</div>${(o.lines||[]).map(l => { const p=G().pro.get(String(l.productId)), n=reste[l.productId]||0, court=T===null && p && n>0 && (+p.stock||0)<n; return `<div class="mg-l ${court?"court":""}"><span>${esc(l.name||(p&&p.name)||"Article")}${court?`<i>${+p.stock||0} en stock pour ${n} à livrer</i>`:""}</span><b>× ${+l.qty||0}</b></div>`; }).join("")}`;
    } else if(r.k==="cli"){
      const L=ouvertesDe(o.id), du=voitMontants() ? L.reduce((a,x) => a+DistriviaCalcul.orderDue(x), 0) : null;
      h=`<div class="mg-f-h"><b>${esc(o.name)}</b></div>${o.zone?ligne("Zone", esc(o.zone)):""}${o.local?ligne("Téléphone", `<a href="tel:${esc((o.dial||"")+o.local)}">${esc((o.dial||"")+" "+o.local)}</a>`):""}${du!==null?ligne("Reste à payer", F(du)):""}
        <div class="mg-f-s">Commandes en cours</div>${L.slice(-8).reverse().map(x => { const y=resume(x, null); return `<button class="mg-l" data-a="aller" data-cle="chan:obj:cmd:${esc(x.id)}"><span>${esc(x.num)}</span>${puce(y.nom, y.ton)}</button>`; }).join("") || `<p class="mg-rien">Aucune.</p>`}`;
    } else if(r.k==="prj"){
      const b=PJ.bilan(o.p);
      h=`<div class="mg-f-h"><b>${esc(o.name)}</b>${puce(PJ.ETATS[o.p.status], o.p.status==="termine" ? "bien" : "cours")}</div>${ligne("Responsable", esc(userName(o.p.lead)))}${ligne("Avancement", b.pct+" %")}${ligne("Tâches faites", b.fait+" / "+b.n)}${b.tard?ligne("En retard", b.tard):""}${o.p.due?ligne("Fin prévue", frDate(o.p.due)):""}<button class="mg-lien" data-a="projet" data-id="${esc(o.id)}">Ouvrir le projet</button>`;
    } else {
      const L=((gestionState||{}).orders||[]).filter(x => x.status!=="cancelled" && !x.delivered && (DistriviaCalcul.remainingQty(x)[o.id]||0)>0), dem=L.reduce((a,x) => a+DistriviaCalcul.remainingQty(x)[o.id], 0);
      h=`<div class="mg-f-h"><b>${esc(o.name)}</b></div>${ligne("En stock", +o.stock||0)}${ligne("À livrer", dem)}${ligne("Libre", (+o.stock||0)-dem)}${o.family?ligne("Famille", esc(o.family)):""}
        <div class="mg-f-s">Commandes qui l'attendent</div>${L.slice(0,8).map(x => `<button class="mg-l" data-a="aller" data-cle="chan:obj:cmd:${esc(x.id)}"><span>${esc(x.num)} · ${esc(clientDe(x))}</span><b>× ${DistriviaCalcul.remainingQty(x)[o.id]}</b></button>`).join("") || `<p class="mg-rien">Aucune.</p>`}`;
    }
    const ta=wsTasks.filter(t => t.msgCle===cle || (r.k==="prj" && t.projet===r.id) || (r.k==="cmd" && t.linkOrder && t.linkOrder===o.num)), pj=fil(cle).filter(m => m.attachment && !m.recalled);
    if(ta.length && T===null) h+=`<div class="mg-f-s">Tâches</div>${ta.map(ligneTache).join("")}`;
    if(pj.length && T===null) h+=`<div class="mg-f-s">Fichiers</div><div class="mg-pjs">${pj.slice(-6).reverse().map(m => m.attachment.type==="image" ? `<button data-a="photo" data-id="${esc(idDe(m))}" aria-label="Agrandir la photo"><img src="${esc(m.attachment.data)}" alt=""></button>` : `<button data-a="voir-msg" data-id="${esc(idDe(m))}" title="${esc(m.attachment.name||"")}">${ic(m.attachment.type==="audio"?"mic":"fichier",16)}</button>`).join("")}</div>`;
    f.innerHTML=(T!==null?`<div class="mg-f-passe">${ic("histoire",13)} État à cette date</div>`:"")+h;
  }
  /* Au retour : l'essentiel de ce qui s'est passé, chaque point mène au message. */
  function rendreRattrapage(){
    const z=el("mg-rattrape"); if(!z) return; const o=etat().ouvert; if(!o || o.ferme || o.cle!==cleCourante() || o.ids.length<5 || etat().T!==null){ z.hidden=true; return; }
    const M=o.ids.map(parId).filter(Boolean), g=[["vous concerne","vous concernent", M.filter(citeMoi)],["question","questions", M.filter(m => /\?\s*$/.test(m.text||"") && !citeMoi(m))],["sondage","sondages", M.filter(m => m.poll)],["tâche créée","tâches créées", M.filter(tacheDe)],["fichier","fichiers", M.filter(m => m.attachment)]].filter(x => x[2].length);
    z.hidden=false; z.innerHTML=`<span><b>${pl(M.length,"nouveau message","nouveaux messages")}</b>${o.depuis?" depuis "+esc(timeAgo(new Date(o.depuis).toISOString()).replace(/^à l'instant$/,"un instant")):""}, de ${esc([...new Set(M.map(m => prenom(m.from)))].join(", "))}</span>${g.map(([s,p,l]) => `<button data-a="voir-msg" data-id="${esc(idDe(l[0]))}">${l.length} ${l.length>1?p:s}</button>`).join("")}<button class="mg-x" data-a="rattrape-non" aria-label="Fermer">${ic("x",14)}</button>`;
  }
  function rendreReseau(){ const z=el("mg-reseau"); if(!z) return; const n=Object.values(etat().file).length; z.hidden=navigator.onLine!==false; z.textContent="Hors connexion."+(n ? " "+pl(n,"message partira","messages partiront")+" au retour du réseau." : " Vous pouvez écrire : vos messages partiront au retour du réseau."); }
  function quiEcrit(cle){ const L=users.filter(u => u.id!==session.userId && wsPresence[u.id] && wsPresence[u.id].saisie && wsPresence[u.id].saisie.c===cle && Date.now()-ms(wsPresence[u.id].saisie.t)<7000).map(u => u.name.split(" ")[0]); return !L.length ? "" : cle.startsWith("dm:") ? "écrit…" : L.length===1 ? L[0]+" écrit…" : L.join(" et ")+" écrivent…"; }
  let _saisieT=0;
  function jecris(on){ if(!FB_OK || (on && Date.now()-_saisieT<4000) || (!on && !_saisieT)) return; _saisieT=on?Date.now():0; fdb.collection("ws_presence").doc(String(session.userId)).set({ saisie:on?{ c:cleCourante(), t:nowISO() }:null }, { merge:true }).catch(() => {}); }

  /* ---------- écran ---------- */
  function vue(){
    const e=etat(), cle=cleCourante(), mob=isMobile();
    if(cle!==e.cleVue){ e.cleVue=cle; e.ecran="fil"; }                                  // ouverte depuis l'annuaire, la recherche ou une notification
    return `<div class="mg ${mob?"mob":""}" data-ecran="${e.ecran}">
      <aside class="mg-liste"><label class="mg-cherche">${ic("cherche",15)}<input id="mg-q" type="search" placeholder="Message, commande, client…" value="${esc(e.cherche)}" autocomplete="off" aria-label="Rechercher"></label><div class="mg-convs" id="mg-convs"></div></aside>
      <section class="mg-fil"><header class="mg-tete" id="chat-head"></header><div class="mg-reseau" id="mg-reseau" hidden></div>
        ${surMoi() ? `<div class="mg-corps" id="mg-moi"></div>` : `<div class="mg-frise" id="mg-frise" hidden></div><div class="mg-passe" id="mg-passe" hidden></div><div class="mg-rattrape" id="mg-rattrape" hidden></div>
        <div class="mg-corps" id="chat-body" tabindex="-1"></div><button class="mg-descendre" id="mg-descendre" data-a="descendre" hidden aria-label="Aller aux derniers messages">${ic("bas",15)}<span></span></button>
        <footer class="mg-pied-saisie" id="mg-pied"><div id="reply-zone"></div><div id="attach-zone"></div><div id="mg-tache-zone"></div>
          <div class="mg-saisie"><button data-a="joindre" title="Joindre, sonder, programmer" aria-label="Joindre, sonder, programmer">${ic("plus",18)}</button><textarea id="msg-input" rows="1" placeholder="${mob?"Votre message":"Votre message, @personne ou #commande"}" aria-label="Votre message"></textarea><button id="msg-mic" data-a="micro" title="Note vocale" aria-label="Note vocale">${ic("mic",18)}</button><button id="msg-send" class="mg-envoi" data-a="envoyer" title="Envoyer" aria-label="Envoyer">${ic("send",17)}</button></div>
          <input type="file" id="msg-file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" hidden></footer>`}
      </section>${surMoi()?"":`<aside class="mg-fiche" id="mg-fiche" hidden></aside>`}</div>`;
  }
  function brancher(){
    const e=etat(), h=document.querySelector(".mg"), cle=cleCourante(); if(!h) return;
    const c=el("content"); if(c) c.classList.add("mg-hote"); const app=document.querySelector(".m-app"); if(app) app.classList.toggle("mg-plein", e.ecran==="fil");
    if(!e.ouvert || e.ouvert.cle!==cle){ e.ouvert={ cle, depuis:dernierLu(cle), ids:nonLus(cle).map(idDe) }; clearInterval(e.lecture); Object.assign(e, { T:null, lecture:null, limite:Math.max(PAGE, nonLus(cle).length+20), bas:true, neufs:0, pieces:[], tacheOn:false, edition:null, ficheOuverte:false }); replyTo=null; }
    h.addEventListener("click", clic); if(!isMobile()) h.addEventListener("dblclick", ev => { const m=ev.target.closest(".mg-m"); if(m && !ev.target.closest("button,a,.mg-txt")) repondre(m.dataset.id); });
    el("mg-q").oninput=ev => { e.cherche=ev.target.value; el("mg-convs").innerHTML=liste(); };
    const i=el("msg-input");
    if(i){
      const br=e.brouillons[cle]; i.value=br ? br.txt : ""; e.refsSaisie=br ? br.refs||[] : [];
      i.oninput=() => { ajuster(); garderBrouillon(); suggerer(); analyser(); if(i.value.trim()) jecris(true); }; i.onkeydown=touche; i.onblur=() => setTimeout(fermerSug, 180);
      i.onpaste=ev => { const f=[...(ev.clipboardData||{}).files||[]]; if(f.length){ ev.preventDefault(); ajouterFichiers(f); } };
      el("msg-file").onchange=ev => { const f=[...ev.target.files]; ev.target.value=""; ajouterFichiers(f); };
      const z=h.querySelector(".mg-fil"); z.ondragover=ev => { ev.preventDefault(); z.classList.add("depot"); }; z.ondragleave=ev => { if(!z.contains(ev.relatedTarget)) z.classList.remove("depot"); }; z.ondrop=ev => { ev.preventDefault(); z.classList.remove("depot"); ajouterFichiers([...ev.dataTransfer.files]); };
      const b=el("chat-body"); b.onscroll=() => { const bas=b.scrollHeight-b.scrollTop-b.clientHeight<70; if(bas!==e.bas){ e.bas=bas; if(bas){ e.neufs=0; marquerLu(cleCourante()); updateBadges(); } const f=el("mg-descendre"); if(f) f.hidden=bas||e.T!==null; } if(b.scrollTop<60 && b.querySelector(".mg-plus") && !b._charge){ b._charge=true; anciens(); setTimeout(() => { b._charge=false; }, 200); } };
      glisserFrise(); glisserRepondre(b); ajuster(); zones();
    }
    tout(true);
    if(i && !isMobile() && !el("modal").innerHTML) i.focus();
    if(!isMobile() || e.ecran==="fil") ; else e.ouvert=null;                            // liste seule au téléphone : rien n'est encore lu
    if(e.viser){ const v=e.viser; e.viser=null; montrer(v); }
  }
  function tout(force){
    if(!session || view!=="messages" || !document.querySelector(".mg")) return; const e=etat(), mobListe=isMobile() && e.ecran==="liste";
    const c=el("mg-convs"); if(c && document.activeElement!==c) c.innerHTML=liste();
    if(mobListe) return;
    rendreTete(); rendreReseau(); if(surMoi()){ el("mg-moi").innerHTML=vueMoi(); return; }
    rendreFrise(); rendreCorps(force); rendreFiche(); rendreRattrapage();
  }
  let _attente=null; const maj = () => { if(_attente) return; _attente=setTimeout(() => { _attente=null; if(session && view==="messages") tout(false); }, 30); };
  function aller(cle){
    const e=etat(); if(isMobile()) e.ecran="fil"; e.cleVue=cle;
    if(cle.startsWith("dm:")) dmWith=autreDe(cle); else { dmWith=null; currentChannel=cle.slice(5); }
    if(cle!==(e.ouvert||{}).cle) e.ouvert=null;
    if(view!=="messages" || isMobile()){ view="messages"; render(); } else renderMain();
  }
  function retour(){ const e=etat(); if(e.ecran!=="fil") return false; present(); e.ecran="liste"; e.ouvert=null; render(); return true; }
  function voirMessage(id){ const m=parId(id); if(!m){ toast("Ce message n'est plus disponible"); return; } const cle=cleDe(m); if(cle!==cleCourante() || view!=="messages" || (isMobile() && etat().ecran!=="fil")){ etat().viser=id; aller(cle); } else montrer(id); }
  function montrer(id){
    const e=etat(), L=elements(cleCourante()), i=L.findIndex(x => x.m && idDe(x.m)===id); if(i<0) return; present();
    e.limite=Math.max(e.limite, L.length-i+15); e.bas=false; rendreCorps(false);
    const n=[...document.querySelectorAll(".mg-m")].find(x => x.dataset.id===id); if(!n) return; n.scrollIntoView({ block:"center" }); n.classList.add("vise"); setTimeout(() => n.classList.remove("vise"), 1800);
  }
  function anciens(){ const b=el("chat-body"), h=b.scrollHeight, t=b.scrollTop; etat().limite+=PAGE; etat().bas=false; rendreCorps(false); b.scrollTop=b.scrollHeight-h+t; }
  function glisserFrise(){
    const f=el("mg-frise"); let on=false; const pos=ev => { const r=el("mg-barres").getBoundingClientRect(), n=elements(cleCourante()).length; return Math.round(Math.max(0, Math.min(1, (ev.clientX-r.left)/r.width))*(n-1)); };
    const stop=() => { const e=etat(); clearInterval(e.lecture); e.lecture=null; };
    f.onpointerdown=ev => { if(!ev.target.closest("#mg-barres")) return; on=true; stop(); try{ f.setPointerCapture(ev.pointerId); }catch(x){} voyager(pos(ev)); ev.preventDefault(); };
    f.onpointermove=ev => { if(on){ const i=pos(ev), e=etat(); if(i!==e.T) voyager(i); } }; f.onpointerup=f.onpointercancel=() => { on=false; };
    f.onkeydown=ev => { if(!ev.target.closest("#mg-barres")) return; const e=etat(), n=elements(cleCourante()).length, c=e.T===null?n-1:e.T, d={ ArrowLeft:-1, ArrowRight:1, PageUp:-10, PageDown:10, Home:-n, End:n }[ev.key]; if(d){ ev.preventDefault(); stop(); voyager(c+d); el("mg-barres").focus(); } };
  }
  function glisserRepondre(b){                                                        // téléphone : glisser un message vers la droite pour y répondre
    let x0=0, y0=0, n=null, dx=0;
    b.addEventListener("touchstart", ev => { n=ev.target.closest(".mg-m"); if(n && ev.target.closest(".mg-onde")) n=null; x0=ev.touches[0].clientX; y0=ev.touches[0].clientY; dx=0; }, { passive:true });
    b.addEventListener("touchmove", ev => { if(!n) return; dx=ev.touches[0].clientX-x0; if(Math.abs(ev.touches[0].clientY-y0)>24 && dx<24){ n.style.transform=""; n=null; return; } if(dx>10) n.style.transform=`translateX(${Math.min(70, dx-10)}px)`; }, { passive:true });
    b.addEventListener("touchend", () => { if(!n) return; n.style.transform=""; if(dx>64 && etat().T===null) repondre(n.dataset.id); n=null; });
  }

  /* ---------- saisie ---------- */
  function ajuster(){ const i=el("msg-input"); if(!i) return; i.style.height="auto"; i.style.height=Math.min(150, i.scrollHeight+2)+"px"; }
  function garderBrouillon(){ const e=etat(), i=el("msg-input"); if(!i || e.edition) return; if(i.value.trim()) e.brouillons[cleCourante()]={ txt:i.value, refs:e.refsSaisie }; else delete e.brouillons[cleCourante()]; ecrire("brouillons", e.brouillons); }
  let _dem=null;
  function analyser(){
    const e=etat(), i=el("msg-input"), z=el("mg-tache-zone"); if(!z) return; _dem=e.edition ? null : lireDemande(i.value, dmWith); if(!_dem){ e.tacheOn=false; z.innerHTML=""; return; }
    z.innerHTML=`<button class="mg-prop ${e.tacheOn?"on":""}" data-a="prop" aria-pressed="${e.tacheOn}"><span class="mg-coche">${e.tacheOn?ic("check",13):""}</span><span><b>${e.tacheOn?"Une tâche partira avec le message":"Suivre comme tâche"}</b> ${esc(_dem.qui===session.userId?"vous":prenom(_dem.qui))}${_dem.due?" · "+esc(echeance(_dem.due, _dem.heure)):" · sans date"}${dmWith?" · visible par l'équipe dans Tâches":""}</span></button>`;
  }
  function zones(){
    const e=etat(), r=el("reply-zone"), a=el("attach-zone"); if(!r) return;
    r.innerHTML=e.edition ? `<div class="mg-ctx">${ic("edit",14)}<span>Modification de votre message</span><button data-a="ctx-non" aria-label="Annuler">${ic("x",15)}</button></div>` : replyTo ? `<div class="mg-ctx">${ic("reply",14)}<span>Réponse à <b>${esc(userName(replyTo.from))}</b> : ${esc(extrait(replyTo, 90))}</span><button data-a="ctx-non" aria-label="Annuler">${ic("x",15)}</button></div>` : "";
    a.innerHTML=e.pieces.length ? `<div class="mg-pieces">${e.pieces.map((p,i) => `<div class="mg-piece">${p.type==="image"?`<img src="${esc(p.data)}" alt="">`:p.type==="audio"?onde(p, "saisie"+i):`${ic("fichier",16)}<span>${esc(p.name)}</span>`}<button data-a="piece-non" data-i="${i}" aria-label="Retirer">${ic("x",13)}</button></div>`).join("")}</div>` : "";
    analyser();
  }
  async function ajouterFichiers(L){
    const e=etat(), cle=cleCourante();
    for(const f of L){
      try{
        let p;
        if(/^image\//.test(f.type)){ let d=await compressImage(f, 1280, .74); if(d.length>850000) d=await compressImage(f, 900, .6); p={ type:"image", name:f.name, data:d }; }
        else { if(f.size>680*1024){ toast(`« ${f.name} » dépasse 680 Ko. Partagez plutôt un lien Drive ou WeTransfer.`); continue; } p={ type:"file", name:f.name, mime:f.type||"", size:f.size, data:await fileToDataURL(f) }; }
        if(cle===cleCourante()) e.pieces.push(p);
      }catch(x){ toast("Impossible de lire « "+f.name+" »"); }
    }
    zones();
  }
  const base = () => dmWith ? { id:uid(), type:"dm", from:session.userId, to:dmWith, created:nowISO() } : { id:uid(), type:"chan", channel:currentChannel, from:session.userId, created:nowISO() };
  function envoyer(quandISO){
    const e=etat(), i=el("msg-input"); if(!i || e.T!==null) return; const txt=i.value.trim();
    if(e.edition){ const m=e.edition; if(!txt) return toast("Un message modifié ne peut pas être vide"); e.edition=null; maj1(m, { text:txt, mentions:mentionsDe(txt), refs:refsUtiles(txt, (m.refs||[]).concat(e.refsSaisie)), edited:nowISO() }).catch(() => toast("Modification refusée")); viderSaisie(); return; }
    if(!txt && !e.pieces.length){ i.focus(); return; }
    const dem=e.tacheOn ? _dem : null, P=e.pieces.slice(), L=[];
    const m=Object.assign(base(), { text:txt, mentions:mentionsDe(txt) }), rf=refsUtiles(txt, e.refsSaisie); if(rf.length) m.refs=rf;
    if(replyTo){ m.replyToId=idDe(replyTo); m.replyToText=extrait(replyTo, 160); m.replyToName=userName(replyTo.from); }
    if(P.length) m.attachment=P.shift(); L.push(m);
    P.forEach((p, k) => L.push(Object.assign(base(), { text:"", mentions:[], attachment:p, created:new Date(Date.now()+k+1).toISOString() })));   // un message par fichier : 1 Mo au plus par document
    if(quandISO) L.forEach((x, k) => { x.prevu=true; x.created=new Date(ms(quandISO)+k).toISOString(); });
    replyTo=null; e.pieces=[]; e.tacheOn=false; delete e.brouillons[cleCourante()]; ecrire("brouillons", e.brouillons); e.bas=true; viderSaisie(); jecris(false);
    L.forEach(expedier); if(dem) creerTache(dem, m).then(() => toast("Tâche confiée à "+(dem.qui===session.userId?"vous-même":prenom(dem.qui)))).catch(() => toast("Le message est parti, mais la tâche n'a pas pu être créée"));
    rendreCorps(true);
  }
  function viderSaisie(){ const i=el("msg-input"); i.value=""; etat().refsSaisie=[]; ajuster(); zones(); if(!isMobile()) i.focus(); }
  const refsUtiles = (txt, L) => { const vu=new Set(), t=sansAccent(txt); return L.filter(r => r.k!=="cmd" && t.includes(sansAccent("#"+r.n)) && !vu.has(r.k+r.id) && vu.add(r.k+r.id)); };
  /* Le message est gardé sur l'appareil jusqu'à l'accusé du serveur : fermer l'application hors connexion ne le perd pas. */
  function expedier(m){
    const e=etat(), moi=e.uid; delete m.echec; e.file[m.id]=m; e.version++; if(!ecrire("file", e.file)) console.warn("messagerie : file d'attente trop lourde pour être gardée sur l'appareil");
    wsAdd("ws_messages", m).then(() => { if(etat().uid!==moi) return; delete e.file[m.id]; e.version++; ecrire("file", e.file); maj(); },
      err => { console.warn("envoi :", err && err.code); if(!session || etat().uid!==moi) return; if(e.file[m.id]) e.file[m.id]=Object.assign({}, m, { echec:true }); e.version++; ecrire("file", e.file); toast("Un message n'est pas parti. Touchez « réessayer »."); maj(); });
  }
  function renvoyer(id){ const m=etat().file[id]; if(m){ const x=Object.assign({}, m); delete x.echec; expedier(x); maj(); } }
  function reprendre(){ const e=etat(); Object.values(e.file).forEach(m => { if(wsMessages.some(x => x._id===m.id)){ delete e.file[m.id]; e.version++; } else renvoyer(m.id); }); ecrire("file", e.file); }

  /* ---------- @ et # ---------- */
  function suggereObjets(q, n){
    const s=sansAccent(q), g=gestionState||{}, L=[], note=(t) => { const x=sansAccent(t); return x.startsWith(s) ? 0 : x.split(/[\s-]+/).some(w => w.startsWith(s)) ? 1 : x.includes(s) ? 2 : 9; };
    (g.orders||[]).forEach(o => { const p=Math.min(note(o.num||""), note(clientDe(o))+1); if(p<9) L.push({ k:"cmd", id:o.id, n:o.num, d:clientDe(o)+" · "+resume(o, null).nom, p:p+(o.delivered||o.status==="cancelled"?1.5:0), t:ms(o.date) }); });
    (g.clients||[]).forEach(c => { const p=note(c.name||""); if(p<9) L.push({ k:"cli", id:c.id, n:c.name, d:"Client"+(c.zone?" · "+c.zone:""), p:p+.4, t:0 }); });
    (g.products||[]).forEach(c => { const p=note(c.name||""); if(p<9) L.push({ k:"pro", id:c.id, n:c.name, d:"Produit · "+(+c.stock||0)+" en stock", p:p+.6, t:0 }); });
    PJ.tous().forEach(c => { const p=note(c.title||""); if(p<9) L.push({ k:"prj", id:c._id, n:c.title, d:"Projet · "+PJ.ETATS[c.status].toLowerCase(), p:p+.5, t:0 }); });
    return L.sort((a,b) => a.p-b.p || b.t-a.t).slice(0, n);
  }
  let _sug=null;
  function suggerer(){
    const i=el("msg-input"), av=i.value.slice(0, i.selectionStart), x=/(^|[\s(])([@#])([^\s@#][^@#\n]{0,24}|)$/.exec(av); if(!x) return fermerSug();
    const q=x[3], L= x[2]==="@" ? [{ n:"tous", d:"Toute l'équipe", ins:"@tous" }].concat(equipe().filter(u => u.id!==session.userId).map(u => { const p=u.name.split(" ")[0], seul=equipe().filter(v => sansAccent(v.name.split(" ")[0])===sansAccent(p)).length===1; return { n:u.name, d:isOnline(u.id)?STATUS[statusOf(u.id)]:"Hors ligne", ins:"@"+(seul?p:u.name), av:initials(u.name) }; })).filter(u => sansAccent(u.n).split(" ").some(w => w.startsWith(sansAccent(q))) || sansAccent(u.n).startsWith(sansAccent(q))).slice(0,7)
      : suggereObjets(q, 7).map(r => ({ n:r.n, d:r.d, ins:r.k==="cmd"?r.n:"#"+r.n, ref:r, ico:ICO[r.k] }));
    if(!L.length || L.some(s => sansAccent(s.ins)===sansAccent(x[2]+q))) return fermerSug();   // nom déjà complet : Entrée envoie
    _sug={ L, i:0, deb:av.length-q.length-1 }; peindreSug();
  }
  function peindreSug(){
    let z=el("mg-sug"); if(!z){ z=document.createElement("div"); z.id="mg-sug"; z.className="mg-sug"; z.setAttribute("role","listbox"); el("mg-pied").appendChild(z); }
    z.innerHTML=_sug.L.map((s,k) => `<div role="option" aria-selected="${k===_sug.i}" data-k="${k}">${s.ico?`<span class="mg-vis obj">${ic(s.ico,14)}</span>`:`<span class="avatar sm">${s.av||"@"}</span>`}<b>${esc(s.n)}</b><span>${esc(s.d)}</span></div>`).join("");
    z.onpointerdown=ev => { const d=ev.target.closest("[data-k]"); if(d){ ev.preventDefault(); choisir(+d.dataset.k); } };
  }
  function fermerSug(){ _sug=null; const z=el("mg-sug"); if(z) z.remove(); }
  function choisir(k){ const i=el("msg-input"), s=_sug.L[k], fin=i.value.slice(i.selectionStart), av=i.value.slice(0, _sug.deb)+s.ins+" "; i.value=av+fin.replace(/^ /,""); i.selectionStart=i.selectionEnd=av.length; if(s.ref && s.ref.k!=="cmd") etat().refsSaisie.push({ k:s.ref.k, id:s.ref.id, n:s.ref.n }); fermerSug(); i.focus(); ajuster(); garderBrouillon(); analyser(); }
  function touche(ev){
    if(_sug){ if(ev.key==="ArrowDown" || ev.key==="ArrowUp"){ ev.preventDefault(); _sug.i=(_sug.i+(ev.key==="ArrowDown"?1:-1)+_sug.L.length)%_sug.L.length; peindreSug(); return; } if(ev.key==="Enter" || ev.key==="Tab"){ ev.preventDefault(); choisir(_sug.i); return; } if(ev.key==="Escape"){ ev.stopPropagation(); fermerSug(); return; } }
    if(ev.key==="Enter" && !ev.shiftKey && !ev.isComposing && !isMobile()){ ev.preventDefault(); envoyer(); return; }
    if(ev.key==="Escape" && (replyTo || etat().edition)) annulerContexte();
    if(ev.key==="ArrowUp" && !ev.target.value){ const m=fil(cleCourante()).filter(m => m.from===session.userId && !m.recalled && m.text && !m.poll).slice(-1)[0]; if(m){ ev.preventDefault(); modifier(m); } }
  }
  function annulerContexte(){ const e=etat(); if(e.edition){ e.edition=null; viderSaisie(); } replyTo=null; zones(); }
  function repondre(id){ const e=etat(); if(e.edition) annulerContexte(); replyTo=parId(id); zones(); const i=el("msg-input"); if(i) i.focus(); }
  function modifier(m){ const e=etat(); replyTo=null; e.edition=m; e.refsSaisie=(m.refs||[]).slice(); const i=el("msg-input"); i.value=m.text||""; zones(); ajuster(); i.focus(); }

  /* ---------- notes vocales ---------- */
  let _rec=null;
  async function micro(){
    if(_rec){ _rec.stop(); return; }
    if(!navigator.mediaDevices || !window.MediaRecorder) return toast("Ce navigateur ne sait pas enregistrer le son");
    let flux; try{ flux=await navigator.mediaDevices.getUserMedia({ audio:true }); }catch(e){ return toast("Micro non autorisé"); }
    const mime=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(x => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(x))||"", rec=new MediaRecorder(flux, Object.assign({ audioBitsPerSecond:24000 }, mime?{ mimeType:mime }:{})), bouts=[], niv=[], t0=Date.now(), cle=cleCourante(), b=el("msg-mic");
    const ctx=new (window.AudioContext||window.webkitAudioContext)(), an=ctx.createAnalyser(), buf=new Uint8Array(256); an.fftSize=256; ctx.createMediaStreamSource(flux).connect(an);
    _rec=rec; if(b) b.classList.add("recording");
    const z=el("mg-tache-zone"), tic=setInterval(() => { an.getByteTimeDomainData(buf); niv.push(Math.max(...buf.map(v => Math.abs(v-128)))/128); const s=Math.floor((Date.now()-t0)/1000); if(cle===cleCourante() && el("mg-tache-zone")) el("mg-tache-zone").innerHTML=`<div class="mg-enreg"><i></i><b>${s} s</b><div class="mg-onde-b">${niv.slice(-44).map(v => `<i style="height:${Math.max(10, Math.round(v*100))}%"></i>`).join("")}</div><span>Touchez le micro pour terminer</span></div>`; if(s>=90) rec.stop(); }, 100);
    rec.ondataavailable=ev => { if(ev.data.size) bouts.push(ev.data); };
    rec.onstop=async () => {
      clearInterval(tic); _rec=null; flux.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); if(el("msg-mic")) el("msg-mic").classList.remove("recording");
      const f=new Blob(bouts, { type:(rec.mimeType||"audio/webm").split(";")[0] }); if(f.size>680*1024){ zones(); return toast("Note vocale trop longue"); } if(cle!==cleCourante()) return;
      const n=40, pas=niv.length/n, pics=Array.from({ length:n }, (_, i) => Math.round(Math.max(0, ...niv.slice(Math.floor(i*pas), Math.max(Math.floor(i*pas)+1, Math.floor((i+1)*pas))))*100));
      etat().pieces.push({ type:"audio", name:"note-vocale", mime:f.type, size:f.size, dur:Math.max(1, Math.round((Date.now()-t0)/1000)), pics, data:await fileToDataURL(f) }); zones();
    };
    rec.start();
  }
  const son={ a:null, id:null, v:1 };
  function onde(a, id){ const p=Array.isArray(a.pics) && a.pics.length ? a.pics : Array.from({ length:40 }, (_, i) => 30+Math.round(25*Math.sin(i*1.7)+20*Math.sin(i*.6))), joue=son.id===id && son.a && !son.a.paused; return `<div class="mg-onde" data-onde="${esc(id)}"><button data-a="son" data-id="${esc(id)}" aria-label="${joue?"Pause":"Écouter la note vocale"}">${ic(joue?"pause":"jouer",14)}</button><div class="mg-onde-b" data-a="son-pos" data-id="${esc(id)}">${p.map(v => `<i style="height:${Math.max(10, Math.min(100, Math.abs(v)))}%"></i>`).join("")}</div><span>${a.dur?Math.floor(a.dur/60)+":"+String(a.dur%60).padStart(2,"0"):""}</span><button class="mg-vit" data-a="son-vit" aria-label="Vitesse de lecture">${String(son.v).replace(".",",")}×</button></div>`; }
  const audioDe = id => id.startsWith("saisie") ? etat().pieces[+id.slice(6)] : (parId(id)||{}).attachment;
  function peindreSon(){ document.querySelectorAll("[data-onde]").forEach(o => { const ici=o.dataset.onde===son.id, p=ici && son.a.duration>0 && isFinite(son.a.duration) ? son.a.currentTime/son.a.duration : ici ? son.a.currentTime/((audioDe(son.id)||{}).dur||1) : 0, B=o.querySelectorAll(".mg-onde-b i"); B.forEach((b,i) => b.classList.toggle("lu", i<p*B.length)); o.querySelector("button").innerHTML=ic(ici && !son.a.paused?"pause":"jouer",14); o.querySelector(".mg-vit").textContent=String(son.v).replace(".",",")+"×"; }); }
  function jouer(id, pos){
    if(son.id!==id || !son.a){ if(son.a) son.a.pause(); const x=audioDe(id); if(!x) return; son.a=new Audio(x.data); son.id=id; son.a.ontimeupdate=son.a.onpause=son.a.onplay=peindreSon; son.a.onended=() => { son.a.currentTime=0; peindreSon(); }; son.a.playbackRate=son.v; }
    if(pos!==undefined){ const d=isFinite(son.a.duration) && son.a.duration ? son.a.duration : (audioDe(id)||{}).dur||0; son.a.currentTime=d*pos; } else if(!son.a.paused){ son.a.pause(); return; }
    son.a.play().catch(() => toast("Lecture impossible sur cet appareil"));
  }

  /* ---------- menus et fenêtres ---------- */
  function menu(ancre, h, clicMenu){
    document.querySelectorAll(".mg-menu").forEach(x => x.remove()); const d=document.createElement("div"); d.className="mg-menu"; d.setAttribute("role","menu"); d.innerHTML=h; document.body.appendChild(d);
    const r=ancre.getBoundingClientRect(), w=d.offsetWidth, ht=d.offsetHeight; d.style.left=Math.max(8, Math.min(innerWidth-w-8, r.left+r.width/2-w/2))+"px"; d.style.top=(r.top-ht-6>8 ? r.top-ht-6 : Math.min(innerHeight-ht-8, r.bottom+6))+"px";
    const fin=() => { d.remove(); document.removeEventListener("pointerdown", hors, true); document.removeEventListener("keydown", esc_, true); }, hors=ev => { if(!d.contains(ev.target)) fin(); }, esc_=ev => { if(ev.key==="Escape"){ ev.stopPropagation(); fin(); } };
    setTimeout(() => { document.addEventListener("pointerdown", hors, true); document.addEventListener("keydown", esc_, true); }, 0);
    d.onclick=ev => { const b=ev.target.closest("button"); if(b){ fin(); clicMenu(b.dataset); } };
  }
  const reacs = id => REACTIONS.map(k => `<button data-v="r:${k}" aria-label="${{ like:"D'accord", heart:"Merci", check:"C'est fait", star:"Bravo" }[k]||k}" title="${{ like:"D'accord", heart:"Merci", check:"C'est fait", star:"Bravo" }[k]||k}">${reactGlyph(k)}</button>`).join("");
  function menuMessage(ancre, id){
    const m=parId(id); if(!m || m.recalled || programme(m)) return; const moi=m.from===session.userId, pin=((m.reactions||{}).pin||[]).length, L=(v, i, t) => `<button data-v="${v}" role="menuitem">${ic(i,15)} ${t}</button>`;
    menu(ancre, `<div class="mg-menu-r">${reacs(id)}</div>`+L("rep","reply","Répondre")+(tacheDe(m)?"":L("tache","task","Faire une tâche"))+L("pin","pin",pin?"Désépingler":"Épingler")+(m.text?L("copier","copier","Copier le texte"):"")+(isAdmin() && m.text?L("dec","scale","Inscrire au registre des décisions"):"")+(moi && m.text && !m.poll?L("mod","edit","Modifier"):"")+(moi?L("rappel","recall","Rappeler le message"):""), d => {
      const v=d.v; if(v.startsWith("r:")) reagir(id, v.slice(2)); else if(v==="rep") repondre(id); else if(v==="tache") fenetreTache(m); else if(v==="mod") modifier(m); else if(v==="dec") fenetreDecision(m);
      else if(v==="pin") maj1(m, { "reactions.pin":pin?[]:union(session.userId) }).catch(() => toast("Épinglage refusé")); else if(v==="copier") navigator.clipboard.writeText(m.text).then(() => toast("Texte copié"), () => toast("Copie impossible"));
      else confirmDialog("Le texte disparaîtra pour tout le monde et sera remplacé par « Message rappelé ».", () => maj1(m, { recalled:true, text:"", reactions:{}, attachment:null, poll:null, refs:[], recalledAt:nowISO() }).then(() => toast("Message rappelé"), () => toast("Rappel refusé")), { title:"Rappeler ce message ?", ok:"Rappeler", danger:true });
    });
  }
  function reagir(id, k){ const m=parId(id); if(!m || !m._id) return; const a=((m.reactions||{})[k]||[]).includes(session.userId); maj1(m, { ["reactions."+k]:a?retrait(session.userId):union(session.userId) }).catch(() => toast("Réaction non enregistrée")); }
  function voter(id, i){ const m=parId(id); if(!m || !m.poll) return; const p=JSON.parse(JSON.stringify(m.poll)), moi=session.userId; p.options.forEach((o,k) => { const v=o.votes||[], oui=v.includes(moi); o.votes= k===i ? (oui?v.filter(u => u!==moi):v.concat(moi)) : (oui && !p.multi?v.filter(u => u!==moi):v); }); maj1(m, { poll:p }).catch(() => toast("Vote non enregistré")); }
  const entete = t => `<div class="row" style="justify-content:space-between"><h3>${t}</h3><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>`;
  function fenetreTache(m){
    const d=lireDemande(m.text||"", estPrive(m)?(m.from===session.userId?m.to:session.userId):null)||{}, dt=lireDate(sansAccent(m.text||"")), qui=d.qui&&!(d.qui===session.userId && m.from!==session.userId && RX_JE.test(sansAccent(m.text||"")))?d.qui:(RX_JE.test(sansAccent(m.text||""))?m.from:(m.mentions||[])[0]||session.userId);
    openModal(entete("Faire une tâche de ce message")+`<label for="mgt-t">Ce qu'il faut faire</label><input id="mgt-t" maxlength="140" value="${esc(d.titre||extrait(m, 140))}"><label for="mgt-q">Pour</label><select id="mgt-q">${equipe().map(u => `<option value="${u.id}" ${u.id===qui?"selected":""}>${esc(u.name)}</option>`).join("")}</select><div class="grid g2"><div><label for="mgt-d">Échéance</label><input type="date" id="mgt-d" value="${esc(d.due||dt.due||"")}"></div><div><label for="mgt-h">Heure</label><input type="time" id="mgt-h" value="${esc(d.heure||dt.heure||"")}"></div></div>${estPrive(m)?`<p class="muted" style="font-size:12px;margin-top:8px">Le titre sera visible dans les tâches de toute l'équipe.</p>`:""}<div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn" id="mgt-ok">Créer la tâche</button></div>`);
    el("mgt-ok").onclick=() => { const titre=el("mgt-t").value.trim(); if(!titre) return toast("Décrivez la tâche"); creerTache({ titre, qui:+el("mgt-q").value, due:el("mgt-d").value, heure:el("mgt-h").value }, m).then(() => { closeModal(); toast("Tâche créée"); }, () => toast("Création impossible")); };
  }
  function fenetreDecision(m){
    openModal(entete("Inscrire une décision")+`<label for="mgd-t">Décision</label><input id="mgd-t" value="${esc(extrait(m, 160))}"><label for="mgd-d">Domaine</label><select id="mgd-d">${DEC_DOMAINS.map(d => `<option>${esc(d)}</option>`).join("")}</select><label for="mgd-b">Contexte</label><textarea id="mgd-b" rows="3">Décidé dans ${esc(cleDe(m).startsWith("dm:")?"un échange privé":nomFil(cleDe(m)))}, message de ${esc(userName(m.from))} du ${frDate(m.created)}.</textarea><p class="muted" style="font-size:12px;margin-top:8px">Le registre est lisible par toute l'équipe.</p><div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn" id="mgd-ok">Inscrire</button></div>`);
    el("mgd-ok").onclick=() => { const t=el("mgd-t").value.trim(); if(!t) return toast("Décrivez la décision"); wsAdd("ws_announcements", { id:uid(), type:"decision", title:t, body:el("mgd-b").value.trim(), domain:el("mgd-d").value, decidedOn:today(), owner:String(session.userId), status:"en vigueur", replaces:null, author:session.userId, created:nowISO() }).then(() => { closeModal(); toast("Décision inscrite au registre"); }, () => toast("Enregistrement impossible")); };
  }
  function fenetreSondage(){
    openModal(entete("Nouveau sondage")+`<label for="pl-q">Question</label><input id="pl-q" placeholder="Ex. On livre Touba lundi ou mardi ?"><label>Réponses possibles</label><div id="pl-opts"><input class="pl-o" placeholder="Réponse 1" style="margin-bottom:6px"><input class="pl-o" placeholder="Réponse 2" style="margin-bottom:6px"></div><button class="btn ghost sm" id="pl-add">Ajouter une réponse</button><label style="display:flex;align-items:center;gap:8px;margin-top:10px"><input type="checkbox" id="pl-multi" style="width:auto"> Autoriser plusieurs choix</label><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" id="pl-send">Publier</button></div>`);
    el("pl-add").onclick=() => { const i=document.createElement("input"); i.className="pl-o"; i.placeholder="Réponse "+(document.querySelectorAll(".pl-o").length+1); i.style.marginBottom="6px"; el("pl-opts").appendChild(i); i.focus(); };
    el("pl-send").onclick=() => { const q=el("pl-q").value.trim(), o=[...document.querySelectorAll(".pl-o")].map(i => i.value.trim()).filter(Boolean); if(!q) return toast("Écrivez la question"); if(o.length<2) return toast("Il faut au moins deux réponses"); const b=base(); b.poll={ question:q, multi:el("pl-multi").checked, options:o.map(t => ({ text:t, votes:[] })) }; b.text="[sondage] "+q; closeModal(); etat().bas=true; expedier(b); rendreCorps(true); };
  }
  function fenetrePlusTard(){
    const i=el("msg-input"); if(!i.value.trim() && !etat().pieces.length) return toast("Écrivez d'abord le message");
    const d=new Date(), A=(j, h) => { const x=new Date(d); x.setDate(x.getDate()+j); x.setHours(h,0,0,0); return x; }, L=[["Dans une heure", new Date(Date.now()+3600000)], ...(d.getHours()<17?[["Ce soir à 18 h", A(0,18)]]:[]), ["Demain à 8 h", A(1,8)], ["Lundi à 8 h", A(((1-d.getDay()+7)%7)||7, 8)]], iso=x => jourLocal(x)+"T"+clockHM(x);
    openModal(entete("Envoyer plus tard")+`<div class="mg-quand">${L.map(([n,x]) => `<button class="btn ghost" data-q="${x.toISOString()}">${n}</button>`).join("")}</div><label for="mgp-d">Ou à la date de votre choix</label><input type="datetime-local" id="mgp-d" min="${iso(d)}" value="${iso(A(1,9))}"><p class="muted" style="font-size:12px;margin-top:8px">Le message apparaîtra à l'heure dite, même si votre appareil est éteint. D'ici là, il n'est affiché qu'à vous et vous pouvez l'annuler.</p><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" id="mgp-ok">Programmer</button></div>`);
    const go=x => { if(!(x>Date.now()+30000)) return toast("Choisissez une heure à venir"); closeModal(); envoyer(new Date(x).toISOString()); toast("Message programmé"); };
    document.querySelectorAll("[data-q]").forEach(b => { b.onclick=() => go(ms(b.dataset.q)); }); el("mgp-ok").onclick=() => go(ms(el("mgp-d").value));
  }
  function photo(id){ const m=parId(id), a=m && m.attachment; if(!a) return; el("modal").innerHTML=`<div class="modalbg mg-grand" id="lb-bg"><img src="${esc(a.data)}" alt="${esc(a.name||"photo")}"><button class="x" onclick="closeModal()" aria-label="Fermer">×</button></div>`; el("lb-bg").onclick=ev => { if(ev.target.id==="lb-bg") closeModal(); }; }

  function clic(ev){
    const b=ev.target.closest("[data-a]"), e=etat();
    if(!b){ const m=ev.target.closest("[data-tape]"); if(m && isMobile() && e.T===null && !ev.target.closest("a")) menuMessage(m, m.closest(".mg-m").dataset.id); return; }
    const d=b.dataset, id=d.id, m=id ? parId(id) : null;
    const A={
      aller:() => aller(d.cle), envoyer:() => envoyer(), joindre:() => menu(b, `<button data-v="f">${ic("image",15)} Photo ou fichier</button><button data-v="s">${ic("chart",15)} Sondage</button><button data-v="p">${ic("clock",15)} Envoyer plus tard</button>`, x => x.v==="f" ? el("msg-file").click() : x.v==="s" ? pollDialog() : fenetrePlusTard()),
      micro, prop:() => { e.tacheOn=!e.tacheOn; analyser(); el("msg-input").focus(); }, "ctx-non":annulerContexte, "piece-non":() => { e.pieces.splice(+d.i,1); zones(); },
      repondre:() => repondre(id), "en-tache":() => m && (tacheDe(m) ? toast("Ce message a déjà sa tâche") : fenetreTache(m)), menu:() => menuMessage(b, id), "reac-menu":() => menu(b, `<div class="mg-menu-r">${reacs(id)}</div>`, x => reagir(id, x.v.slice(2))), reagir:() => reagir(id, d.k), vote:() => voter(id, +d.i),
      photo:() => photo(id), son:() => jouer(id), "son-pos":() => { const r=b.getBoundingClientRect(); jouer(id, Math.max(0, Math.min(.99, (ev.clientX-r.left)/r.width))); }, "son-vit":() => { son.v=son.v===1?1.5:son.v===1.5?2:1; if(son.a) son.a.playbackRate=son.v; peindreSon(); if(!son.a) b.textContent=String(son.v).replace(".",",")+"×"; },
      "voir-msg":() => voirMessage(id), "plus-anciens":anciens, descendre:() => { e.bas=true; e.neufs=0; rendreCorps(true); }, rejouer, present, fiche:() => { e.ficheOuverte=!e.ficheOuverte; rendreFiche(); rendreTete(); }, "rattrape-non":() => { e.ouvert.ferme=true; rendreRattrapage(); }, renvoyer:() => renvoyer(id),
      "projet":() => PJ.ouvrir(id),
      "tache-fin":() => { const t=wsTasks.find(t => (t._id||t.id)===id); if(!t || !peutFinir(t)) return; wsUpdate("ws_tasks", t._id||t.id, t.status==="done" ? { status:"todo", doneAt:null, doneBy:null } : { status:"done", doneAt:nowISO(), doneBy:session.userId }).catch(() => toast("Modification refusée")); },
      "prevu-la":() => maj1(m, { prevu:false, created:nowISO() }).catch(() => toast("Envoi refusé")), "prevu-non":() => maj1(m, { annule:true, recalled:true, text:"", attachment:null }).then(() => toast("Envoi annulé"), () => toast("Annulation refusée")),
      onglet:() => { e.moi=d.v; tout(); }, "vu-fait":() => reagir(id, "check"), "repondre-a":() => { voirMessage(id); setTimeout(() => repondre(id), 60); },
      relancer:() => { const c=estPrive(m)?"":(m.mentions||[]).map(u => "@"+prenom(u)).join(" ")+", "; voirMessage(id); setTimeout(() => { repondre(id); const i=el("msg-input"); if(i && !i.value){ i.value=c+"des nouvelles ?"; ajuster(); garderBrouillon(); } }, 60); },
      epingles:() => menu(b, fil(cleCourante()).filter(x => !x.recalled && ((x.reactions||{}).pin||[]).length).map(x => `<button data-v="${esc(idDe(x))}">${ic("pin",14)} <span><b>${esc(prenom(x.from))}</b> ${esc(extrait(x, 60))}</span></button>`).join(""), x => voirMessage(x.v))
    }[d.a];
    if(A){ ev.preventDefault(); A(); }
  }

  /* ---------- liaison avec l'application ---------- */
  /* Reçoit tout ce que lit l'application ; renvoie ce qui peut être montré (les messages programmés d'un collègue attendent leur heure). */
  let _brut=[], _connus=null, _connusUid=null;
  function recevoir(rows, premier){
    _brut=rows; const pret=rows.filter(m => !(programme(m) && m.from!==session.userId) && !(m.annule && m.from!==session.userId));
    if(_connusUid!==session.userId){ _connus=null; _connusUid=session.userId; }
    const neufs=_connus && !premier ? pret.filter(m => !_connus.has(m._id) && m.from!==session.userId) : [];
    _connus=new Set(pret.map(m => m._id)); wsMessages=pret;
    const ici=neufs.filter(m => estMessage(m) && !m.recalled && suivi(cleDe(m))), e=etat();
    if(view==="messages" && !e.bas) e.neufs+=neufs.filter(m => estMessage(m) && cleDe(m)===cleCourante()).length;
    const muet=myStatus==="dnd";                                                      // « Ne pas déranger » : le compteur monte, rien ne sonne
    if(ici.length && !muet){ const d=ici.find(citeMoi)||ici[ici.length-1]; if(!(view==="messages" && cleDe(d)===cleCourante() && !document.hidden)) notifySound(); pushNotif((citeMoi(d)?"Vous êtes cité · ":"")+userName(d.from)+(estPrive(d)?"":" · "+nomFil(cleDe(d))), extrait(d, 90)); }
    return { neufs, muet };
  }
  setInterval(() => {                                                                // messages programmés arrivés à l'heure, « écrit… » qui s'efface
    if(!session || typeof listenersAttached==="undefined" || !listenersAttached) return;
    if(_brut.some(m => m.prevu && !wsMessages.some(x => x._id===m._id) && !programme(m) && !m.annule)){ recevoir(_brut, false); updateBadges(); maj(); }
    else if(view==="messages" && (document.querySelector(".mg-ecrit") || document.querySelector(".mg-m.prevu"))) maj();
  }, 3000);
  document.addEventListener("visibilitychange", () => { if(!document.hidden && session && view==="messages") maj(); });
  ["online","offline"].forEach(n => window.addEventListener(n, () => { if(!session) return; if(n==="online") Object.values(etat().file).filter(m => m.echec).forEach(m => renvoyer(m.id)); if(view==="messages") rendreReseau(); }));
  document.addEventListener("keydown", ev => { if(ev.key==="Escape" && session && view==="messages" && E.T!=null && !el("modal").innerHTML) present(); });

  /* Pour la recherche et le résumé des nouveautés : seulement ce que cet employé peut lire (ni rappelé, ni programmé par un autre) */
  function tousMessages(){ const L=[]; index().forEach((l, cle) => { const ou=cle.startsWith("dm:") ? "message privé" : nomFil(cle), nl=new Set(nonLus(cle)); l.forEach(m => { if(!m.recalled && (!programme(m) || m.from===session.userId)) L.push({ m, cle, ou, nonlu:nl.has(m) }); }); }); return L; }
  function manques(de, a){ const R=[]; index().forEach((x, cle) => { const L=nonLus(cle).filter(m => { const t=ms(m.created); return t>de && t<=a && !programme(m); }); if(!L.length) return; const c=L.filter(citeMoi), prive=cle.startsWith("dm:"); R.push({ cle, L, prive, cite:c.length>0, nom:nomFil(cle), dernier:!prive && c.length ? c[c.length-1] : L[L.length-1] }); }); return R; }
  return { tousMessages, manques, extrait, vue, brancher, maj, recevoir, reprendre, aller, retour, voirMessage, totalNonLus, rendreCorps, fenetreSondage, titreMobile, cleDm, lireDemande, lireDate, sansDate, sansAccent, html, commandeA, resume, faits, aFaire, jattends, mentionsDe, plein:() => !!session && view==="messages" && isMobile() && etat().ecran==="fil" };
})();
window.MG = MG;
/* Noms attendus par le reste de l'application */
function vMessages(){ return MG.vue(); }
function bindMessages(){ MG.brancher(); }
function renderChatBody(){ MG.maj(); }
function unreadCount(){ return MG.totalNonLus(); }
function pollDialog(){ MG.fenetreSondage(); }
