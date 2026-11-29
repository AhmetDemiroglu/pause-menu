/** 75 -> "1:15" */
export const formatClock = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** 75.4 -> "1:15.4" (kirpma ekrani) */
export const formatPrecise = (seconds: number): string => {
  const value = Math.max(0, seconds);
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}.${Math.floor((value % 1) * 10)}`;
};
