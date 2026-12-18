export function formatCurrency(value) {
  const num = Number(value ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatNumber(value, decimals = 0) {
  const num = Number(value ?? 0);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function formatPct(value, decimals = 1) {
  const num = Number(value ?? 0);
  return `${num.toFixed(decimals)}%`;
}
