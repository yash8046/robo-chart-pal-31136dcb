// A price alert is one level the user chose. It fires once.

export interface PriceAlert {
  id: string; user_id: string; kind: "stock" | "crypto"; symbol: string;
  condition: "above" | "below"; price: number | string; label: string;
}

export const alertReached = (a: Pick<PriceAlert, "condition" | "price">, last: number) =>
  last > 0 && (a.condition === "above" ? last >= Number(a.price) : last <= Number(a.price));

/** The direction follows from where the price is now: a level above it can only be reached by rising. */
export const alertCondition = (level: number, now: number): "above" | "below" => (level >= now ? "above" : "below");
