/**
 * Plats d'exemple, chargés uniquement à la demande (tableau de bord ou paramètres).
 * Format : [nom, catégorie, personnes, repas par préparation, minutes, favori, ingrédients]
 * ingrédient : [nom, quantité, unité]
 */
(function (App) {
  'use strict';

  const SAMPLE_DISHES = [
    ['Pâtes carbonara', 'cat-pates', 5, 2, 20, true, [
      ['Pâtes', 500, 'g'], ['Lardons', 300, 'g'], ['Crème fraîche', 40, 'cl'], ['Œufs', 3, 'u'], ['Parmesan', 100, 'g']]],
    ['Poulet et riz', 'cat-viande', 5, 1, 35, false, [
      ['Blancs de poulet', 750, 'g'], ['Riz', 400, 'g'], ['Oignon', 1, 'u'], ['Crème fraîche', 20, 'cl']]],
    ['Soupe de légumes', 'cat-soupe', 5, 2, 40, false, [
      ['Carottes', 500, 'g'], ['Pommes de terre', 500, 'g'], ['Poireaux', 2, 'u'], ['Oignon', 1, 'u'], ['Bouillon cube', 2, 'u']]],
    ['Saumon et haricots verts', 'cat-poisson', 5, 1, 25, false, [
      ['Pavés de saumon', 5, 'u'], ['Haricots verts', 750, 'g'], ['Citron', 1, 'u']]],
    ['Hachis parmentier', 'cat-viande', 5, 2, 60, true, [
      ['Bœuf haché', 600, 'g'], ['Pommes de terre', 1.2, 'kg'], ['Lait', 20, 'cl'], ['Beurre', 50, 'g'], ['Oignon', 1, 'u'], ['Emmental râpé', 100, 'g']]],
    ['Omelette et salade', 'cat-oeufs', 5, 1, 15, false, [
      ['Œufs', 8, 'u'], ['Salade', 1, 'u'], ['Emmental râpé', 80, 'g']]],
    ['Lasagnes', 'cat-pates', 5, 2, 75, false, [
      ['Feuilles de lasagne', 500, 'g'], ['Bœuf haché', 500, 'g'], ['Coulis de tomate', 70, 'cl'], ['Oignon', 1, 'u'], ['Mozzarella', 250, 'g'], ['Lait', 50, 'cl'], ['Beurre', 50, 'g'], ['Farine', 50, 'g']]],
    ['Croque-monsieur', 'cat-rapide', 5, 1, 15, false, [
      ['Pain de mie', 20, 'u'], ['Jambon', 5, 'u'], ['Emmental râpé', 200, 'g'], ['Beurre', 50, 'g']]],
    ['Curry de lentilles', 'cat-legumes', 5, 2, 35, false, [
      ['Lentilles corail', 400, 'g'], ['Lait de coco', 40, 'cl'], ['Tomates concassées', 400, 'g'], ['Oignon', 1, 'u'], ['Riz', 400, 'g']]],
    ['Gratin de courgettes', 'cat-legumes', 5, 1, 45, false, [
      ['Courgettes', 1, 'kg'], ['Crème fraîche', 20, 'cl'], ['Œufs', 2, 'u'], ['Emmental râpé', 100, 'g']]]
  ];

  App.samples = { SAMPLE_DISHES };
})(window.App = window.App || {});
