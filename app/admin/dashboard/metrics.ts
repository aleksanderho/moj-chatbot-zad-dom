export const metrics = [
  { key: "users", title: "Nowi użytkownicy", source: "auth.users" },
  { key: "conversations", title: "Rozmowy", source: "conversations" },
  { key: "tokens", title: "Tokeny", source: "api_usage" },
  { key: "cost", title: "Koszt w USD (szacunek)", source: "api_usage" },
] as const;

const currency = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
export const valueLabel = (key: string, value: number | null) => {
  if (value === null) return "brak danych";
  return key === "cost" ? currency.format(value) : value.toLocaleString("pl-PL");
};
export const dateLabel = (date: string) => date.split("-").reverse().join(".");
