// Ligne de la base → objet Tariff du contrat. Même forme pour /tariffs et le webhook newTariff.
export interface TariffRow {
  id: string;
  contract_id: string;
  supplier_id: string;
  article_id: string;
  packaging_id: string;
  unit_price_excl_tax: number | string;
  tiers: { minQuantity: number; unitPriceExclTax: number }[] | null;
  delivery_lead_time_days: number | null;
  effective_date: string;
  end_date: string | null;
  updated_at: string;
}

export function toTariff(t: TariffRow) {
  return {
    id: t.id,
    supplierId: t.supplier_id,
    articleId: t.article_id,
    packagingId: t.packaging_id,
    unitPriceExclTax: Number(t.unit_price_excl_tax),
    tiers: [...(t.tiers ?? [])]
      .map((x) => ({ minQuantity: Number(x.minQuantity), unitPriceExclTax: Number(x.unitPriceExclTax) }))
      .sort((a, b) => a.minQuantity - b.minQuantity),
    deliveryLeadTimeDays: t.delivery_lead_time_days,
    effectiveDate: t.effective_date,
    endDate: t.end_date,
    contractId: t.contract_id,
    updatedAt: t.updated_at,
  };
}
