type Planned = { include_in_budget: boolean; planned_amount: number | null };

/** Planejado da categoria como /categorias mostra: soma das subcategorias no orçamento, senão o da categoria. */
export function plannedAmountForCategory(category: Planned, subs: Planned[]): number | null {
  const activeSubAmounts = subs
    .filter((sub) => sub.include_in_budget && sub.planned_amount !== null)
    .map((sub) => sub.planned_amount ?? 0);

  if (activeSubAmounts.length > 0) {
    return activeSubAmounts.reduce((sum, amount) => sum + amount, 0);
  }
  return category.include_in_budget ? category.planned_amount : null;
}
