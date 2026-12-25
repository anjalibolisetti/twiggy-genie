import { dishMatchesDiet } from './normalize.js';

const STRICTNESS = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

// If profile says "nonveg" but user asks for "veg", the stricter one wins.
export function strictestDiet(a, b) {
  return STRICTNESS[a] >= STRICTNESS[b] ? a : b;
}

// SQL fragment that keeps ONLY dishes that are safe. alias = the dishes table alias.
export function safeClause(diet, allergens, alias = 'd') {
  const parts = [];
  const params = [];
  if (diet === 'veg') parts.push(`${alias}.veg_type = 'veg'`);
  if (diet === 'eggetarian') parts.push(`${alias}.veg_type <> 'nonveg'`);
  if (diet === 'jain') parts.push(`${alias}.veg_type = 'veg' AND ${alias}.jain_friendly = 1`);
  if (allergens.length) {
    parts.push(
      `NOT EXISTS (SELECT 1 FROM dish_allergens da WHERE da.dish_id = ${alias}.id AND da.allergen IN (?))`,
    );
    params.push(allergens);
  }
  return { sql: parts.length ? `(${parts.join(' AND ')})` : '1=1', params };
}

// Same rules in JavaScript. dish = { veg_type, jain_friendly, allergens: [] }
export function dishProblems({ diet, allergens }, dish) {
  const problems = [];
  if (!dishMatchesDiet(diet, dish)) problems.push(`not suitable for a ${diet} diet`);
  for (const a of dish.allergens) {
    if (allergens.includes(a)) problems.push(`contains ${a}`);
  }
  return problems;
}