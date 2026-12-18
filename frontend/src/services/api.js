const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
const BASE_URL = `${API_ORIGIN}/api/v1`;

export class ApiClientError extends Error {
  constructor(message, code, status, details = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error || {};
    throw new ApiClientError(
      err.message || `Request failed with status ${res.status}`,
      err.code || "HTTP_ERROR",
      res.status,
      err.details || {}
    );
  }
  return data;
}

export const api = {
  getHealth: () => request("/health"),
  seedDemo: (body = {}) => request("/system/seed-demo", { method: "POST", body: JSON.stringify(body) }),
  clearDemo: () => request("/system/clear-demo", { method: "POST" }),

  getDashboardSummary: () => request("/dashboard/summary"),

  getCategories: () => request("/products/categories"),
  getProducts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/products${qs ? `?${qs}` : ""}`);
  },
  createProduct: (body) => request("/products", { method: "POST", body: JSON.stringify(body) }),
  updateProduct: (id, body) => request(`/products/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteProduct: (id) => request(`/products/${id}`, { method: "DELETE" }),
  importProductsCsv: (csvText, replaceDemo = false) =>
    request("/products/import", {
      method: "POST",
      body: JSON.stringify({ csv: csvText, replace_demo: replaceDemo }),
    }),

  getSales: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/sales${qs ? `?${qs}` : ""}`);
  },
  createSale: (body) => request("/sales", { method: "POST", body: JSON.stringify(body) }),
  importSalesCsv: (csvText, replaceDemo = false) =>
    request("/sales/import", {
      method: "POST",
      body: JSON.stringify({ csv: csvText, replace_demo: replaceDemo }),
    }),
  getDailySalesSummary: (days = 30) => request(`/sales/daily-summary?days=${days}`),

  trainForecasts: (horizonDays = 14) =>
    request("/forecasts/train", {
      method: "POST",
      body: JSON.stringify({ horizon_days: horizonDays }),
    }),
  getLatestForecastRun: () => request("/forecasts/latest"),
  getProductForecast: (productId) => request(`/forecasts/products/${productId}`),

  getRecommendations: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/inventory/recommendations${qs ? `?${qs}` : ""}`);
  },
  actOnRecommendation: (id, action) =>
    request(`/inventory/recommendations/${id}/action`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  adjustInventory: (body) =>
    request("/inventory/adjust", { method: "POST", body: JSON.stringify(body) }),

  getGlobalExplainability: () => request("/explain/global"),
  getProductExplainability: (productId) => request(`/explain/products/${productId}`),

  runSimulation: (body) =>
    request("/simulate", { method: "POST", body: JSON.stringify(body) }),
};
