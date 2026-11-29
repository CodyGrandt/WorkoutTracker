// A cleared number input becomes NaN (not 0) so validation can flag it instead of sending a wrong value.
export const parseNumber = (raw: string): number => (raw.trim() === "" ? Number.NaN : Number(raw));
export const displayNumber = (value: number): number | string => (Number.isNaN(value) ? "" : value);
export const formatNumber = (value: number, digits = 0, suffix = ""): string =>
  Number.isFinite(value)
    ? `${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}${suffix}`
    : "—";
