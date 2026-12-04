/**
 * Catalogue : rayons, catégories de plats, ingrédients.
 * Le regroupement des courses se fait par identifiant d'ingrédient du catalogue,
 * jamais par libellé libre.
 */
(function (App) {
  'use strict';

  const { normalizeName } = App.format;

  const RAYON_AUTRES = 'r-autres';
  const CAT_AUTRE = 'cat-autre';

  const DEFAULT_RAYONS = [
    ['r-fruits-legumes', 'Fruits et légumes'],
    ['r-viandes', 'Viandes'],
    ['r-poissons', 'Poissons'],
    ['r-frais', 'Produits frais'],
    ['r-laitiers', 'Produits laitiers'],
    ['r-epicerie-salee', 'Épicerie salée'],
    ['r-epicerie-sucree', 'Épicerie sucrée'],
    ['r-feculents', 'Féculents'],
    ['r-surgeles', 'Surgelés'],
    ['r-boissons', 'Boissons'],
    ['r-hygiene', 'Hygiène et entretien'],
    [RAYON_AUTRES, 'Autres']
  ];

  const DEFAULT_DISH_CATEGORIES = [
    ['cat-viande', 'Viande'],
    ['cat-poisson', 'Poisson'],
    ['cat-pates', 'Pâtes'],
    ['cat-legumes', 'Légumes'],
    ['cat-feculents', 'Féculents'],
    ['cat-soupe', 'Soupe'],
    ['cat-oeufs', 'Œufs'],
    ['cat-rapide', 'Repas rapide'],
    [CAT_AUTRE, 'Autre']
  ];

  function defaultCategories(now) {
    const mk = (type) => ([id, name], order) => ({ id, type, name, order, builtIn: true, createdAt: now, updatedAt: now, deleted: false });
    return DEFAULT_RAYONS.map(mk('rayon')).concat(DEFAULT_DISH_CATEGORIES.map(mk('dish')));
  }

  /* Dictionnaire de rangement automatique : rayon → mots-clés.
     Le mot-clé le plus long qui correspond gagne ("coulis de tomate" bat "tomate"). */
  const KEYWORDS = {
    'r-fruits-legumes': 'tomate,oignon,ail,echalote,carotte,courgette,aubergine,poivron,pomme de terre,patate,salade,laitue,concombre,champignon,poireau,chou,chou fleur,brocoli,epinard,haricot vert,petit poi,citron,pomme,poire,banane,orange,clementine,mandarine,fraise,framboise,raisin,kiwi,avocat,persil,basilic,coriandre,ciboulette,menthe,thym,romarin,gingembre,potiron,courge,butternut,navet,radi,celeri,fenouil,betterave,mangue,ananas,melon,peche,abricot,prune,cerise,endive,artichaut,asperge,mache,roquette,legume,fruit,patate douce,citron vert,blette,cresson',
    'r-viandes': 'poulet,dinde,boeuf,veau,porc,agneau,canard,steak,viande,lardon,jambon,saucisse,chorizo,merguez,escalope,cote,filet mignon,roti,hache,bacon,chipolata,cuisse,blanc de poulet,magret,lapin,saucisson,knack,boulette,pintade,jambon cru',
    'r-poissons': 'saumon,thon,cabillaud,colin,merlu,crevette,moule,poisson,sardine,truite,lieu,dorade,bar,maquereau,calamar,surimi,fruit de mer,crabe,noix de saint jacque,saint jacque,haddock,anchoi',
    'r-frais': 'oeuf,pate feuilletee,pate brisee,pate sablee,pate a pizza,tofu,gnocchi,houmou,pate fraiche,quenelle,guacamole,tarama,blini',
    'r-laitiers': 'lait,creme,beurre,yaourt,yogourt,fromage,parmesan,emmental,gruyere,mozzarella,comte,cheddar,feta,chevre,ricotta,mascarpone,fromage blanc,raclette,reblochon,camembert,brie,roquefort,skyr,petit suisse,creme fraiche,lait de vache',
    'r-epicerie-salee': 'huile,vinaigre,sel,poivre,moutarde,mayonnaise,ketchup,sauce,bouillon,epice,curry,paprika,cumin,herbe de provence,tomate concassee,coulis de tomate,sauce tomate,concentre de tomate,pulpe de tomate,olive,cornichon,conserve,thon en boite,sardine en boite,mai,haricot rouge,pois chiche,chapelure,lait de coco,sauce soja,cube,fond de veau,bouquet garni,muscade,curcuma,piment,herbe,capre,pesto,chip,biscuit aperitif,cacahuete',
    'r-epicerie-sucree': 'sucre,farine,chocolat,confiture,miel,biscuit,gateau,cereale,levure,levure chimique,sucre vanille,vanille,cacao,compote,pate a tartiner,cannelle,amande,noisette,noix,raisin sec,sirop,maizena,fecule,poudre d amande,pepite de chocolat,brioche,madeleine',
    'r-feculents': 'pate,riz,semoule,couscou,quinoa,boulgour,lentille,pois casse,polenta,pain,tortilla,wrap,nouille,spaghetti,tagliatelle,penne,macaroni,coquillette,lasagne,puree,feuille de lasagne,pain de mie,baguette,fusilli,farfalle,vermicelle,ble',
    'r-surgeles': 'surgele,glace,frite,poisson pane,pizza surgelee,legume surgele,epinard surgele,petit poi surgele,cordon bleu,nugget,sorbet',
    'r-boissons': 'eau,jus,soda,biere,vin,cafe,the,limonade,cidre,jus d orange,eau gazeuse,tisane,lait d amande',
    'r-hygiene': 'papier toilette,essuie tout,lessive,liquide vaisselle,savon,shampoing,shampooing,dentifrice,eponge,sac poubelle,gel douche,couche,mouchoir,coton,deodorant,javel,pastille lave vaisselle,film alimentaire,papier aluminium'
  };

  let compiled = null;
  function compile() {
    compiled = [];
    for (const [rayonId, list] of Object.entries(KEYWORDS)) {
      for (const kw of list.split(',')) {
        const n = normalizeName(kw);
        if (n) compiled.push({ kw: n, rayonId });
      }
    }
    compiled.sort((a, b) => b.kw.length - a.kw.length);
  }

  /** Rayon deviné d'après le nom ; "Autres" si rien ne correspond. */
  function guessRayon(name) {
    if (!compiled) compile();
    const n = ` ${normalizeName(name)} `;
    if (n.trim() === '') return RAYON_AUTRES;
    for (const { kw, rayonId } of compiled) {
      if (n.includes(` ${kw} `)) return rayonId;
    }
    return RAYON_AUTRES;
  }

  /** Cherche un ingrédient du catalogue par nom (ou alias), insensible aux accents et au pluriel. */
  function findIngredient(ingredients, name) {
    const n = normalizeName(name);
    if (!n) return null;
    for (const ing of ingredients) {
      if (ing.deleted) continue;
      if (ing.normName === n) return ing;
      if ((ing.aliases || []).some((a) => normalizeName(a) === n)) return ing;
    }
    return null;
  }

  function makeIngredient(name, unit, now) {
    const clean = App.format.cleanText(name, 80);
    return {
      id: App.ids.uid(),
      name: clean.charAt(0).toUpperCase() + clean.slice(1),
      normName: normalizeName(clean),
      aliases: [],
      categoryId: guessRayon(clean),
      defaultUnit: App.units.isUnit(unit) ? unit : 'g',
      createdAt: now,
      updatedAt: now,
      deleted: false
    };
  }

  /* Mots (forme normalisée) qui signalent un plat complet ou un accompagnement déjà prévu. */
  const COMPLETE_WORDS = ['et', 'avec', 'gratin', 'hachi', 'parmentier', 'lasagne', 'tartiflette', 'couscou', 'chili', 'curry',
    'quiche', 'pizza', 'soupe', 'veloute', 'potee', 'blanquette', 'bourguignon', 'risotto', 'paella', 'tajine', 'cassoulet',
    'choucroute', 'raclette', 'burger', 'kebab', 'taco', 'wrap', 'croque', 'gratine', 'moussaka', 'lasagna', 'bolognaise', 'carbonara'];
  const SIDE_WORDS = ['riz', 'pate', 'pomme de terre', 'patate', 'frite', 'puree', 'semoule', 'lentille', 'haricot', 'quinoa',
    'boulgour', 'ble', 'polenta', 'gnocchi', 'nouille', 'tagliatelle', 'spaghetti', 'coquillette', 'legume', 'salade',
    'courgette', 'carotte', 'brocoli', 'epinard', 'poireau', 'poivron', 'aubergine', 'petit poi', 'chou'];
  const hasWord = (text, words) => { const t = ` ${App.format.normalizeName(text)} `; return words.some((w) => t.includes(` ${w} `)); };

  /**
   * Type de plat proposé (modifiable plat par plat) :
   *  'side' : accompagnement (légume, féculent), ajouté aux plats à accompagner ;
   *  'main' : à accompagner (viande, poisson, œufs) ;
   *  'full' : plat complet, servi seul.
   * La catégorie donne la base ; le nom et les ingrédients corrigent les cas évidents :
   * « Poulet et riz », « Hachis parmentier » (pommes de terre) ou « Curry de lentilles » sont des plats complets.
   * dish (facultatif) : { name, ingredients[] } ; ingredientName(id) → nom de l'ingrédient.
   */
  function inferKind(categoryId, dish, ingredientName) {
    let base = 'full';
    if (categoryId === 'cat-legumes' || categoryId === 'cat-feculents') base = 'side';
    if (categoryId === 'cat-viande' || categoryId === 'cat-poisson' || categoryId === 'cat-oeufs') base = 'main';
    if (base === 'full' || !dish) return base;
    if (hasWord(dish.name, COMPLETE_WORDS)) return 'full';
    if (base === 'main') {
      if (hasWord(dish.name, SIDE_WORDS)) return 'full';
      const names = ingredientName ? (dish.ingredients || []).map((l) => ingredientName(l.ingredientId) || '') : [];
      if (names.some((n) => hasWord(n, SIDE_WORDS))) return 'full';
    }
    return base;
  }

  App.catalog = {
    RAYON_AUTRES, CAT_AUTRE, DEFAULT_RAYONS, DEFAULT_DISH_CATEGORIES,
    defaultCategories, guessRayon, findIngredient, makeIngredient, inferKind
  };
})(window.App = window.App || {});
