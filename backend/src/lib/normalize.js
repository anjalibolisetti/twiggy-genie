export const ALLERGENS = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'];

const ALLERGEN_MAP = {
  peanut: ['peanut'], peanuts: ['peanut'], groundnut: ['peanut'], groundnuts: ['peanut'],
  tree_nut: ['tree_nut'], tree_nuts: ['tree_nut'], treenut: ['tree_nut'], treenuts: ['tree_nut'],
  nut: ['peanut', 'tree_nut'], nuts: ['peanut', 'tree_nut'],
  dairy: ['dairy'], milk: ['dairy'], lactose: ['dairy'],
  egg: ['egg'], eggs: ['egg'],
  gluten: ['gluten'], wheat: ['gluten'],
  soy: ['soy'], soya: ['soy'], soybean: ['soy'], soybeans: ['soy'],
  shellfish: ['shellfish'], shrimp: ['shellfish'], prawn: ['shellfish'],
  prawns: ['shellfish'], crab: ['shellfish'],
};

const DIET_MAP = {
  veg: 'veg', vegetarian: 'veg',
  nonveg: 'nonveg', non_veg: 'nonveg', nonvegetarian: 'nonveg', non_vegetarian: 'nonveg',
  jain: 'jain',
  egg: 'eggetarian', eggetarian: 'eggetarian', eggitarian: 'eggetarian',
};

const keyOf = (s) => String(s).trim().toLowerCase().replace(/[\s-]+/g, '_');

// ["Peanuts", "milk"] -> { allergens: ["peanut", "dairy"], unknown: [] }
export function normalizeAllergens(list = []) {
  const found = new Set();
  const unknown = [];
  for (const raw of list) {
    const hit = ALLERGEN_MAP[keyOf(raw)];
    if (hit) hit.forEach((a) => found.add(a));
    else if (String(raw).trim()) unknown.push(raw);
  }
  return { allergens: [...found], unknown };
}

// "Vegetarian" -> "veg", returns null if not recognised
export function normalizeDiet(raw) {
  return DIET_MAP[keyOf(raw)] ?? null;
}

// Diet rule used for every dish check
export function dishMatchesDiet(diet, dish) {
  switch (diet) {
    case 'veg': return dish.veg_type === 'veg';
    case 'eggetarian': return dish.veg_type !== 'nonveg';
    case 'jain': return dish.veg_type === 'veg' && Boolean(dish.jain_friendly);
    default: return true; // nonveg: everything
  }
}