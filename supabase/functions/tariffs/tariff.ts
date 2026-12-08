// Ligne de la base → objet Tariff du contrat. Même forme pour /tariffs et le webhook newTariff.
export interface TariffRow {
  id: string;
  contract_id: string;
  supplier_id: string;
  article_id: string;
  packaging_id: string;
  unit_price_excl_tax: number | string;
  minimum_order_quantity: number | string | null;
  minimum_order_unit: string | null;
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
    minimumOrder: t.minimum_order_quantity === null
      ? null
      : { quantity: Number(t.minimum_order_quantity), unit: t.minimum_order_unit },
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
